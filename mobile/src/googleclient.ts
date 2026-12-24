/**
 * Sign-in and requests for the Google Health API, straight from the phone to Google.
 *
 * Uses an OAuth client of type "iOS": such clients have no secret. PKCE protects the exchange, the
 * system browser handles the password, and the tokens stay in the iOS Keychain.
 */
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import * as WebBrowser from 'expo-web-browser'
import { GOOGLE_CLIENT_ID } from './config'
import { SCOPES, type Point, type Rollup } from './google'

const KEY = 'kontur.google', API = 'https://health.googleapis.com/v4/users/me', DAY = 86_400_000
/** `refresh` is empty when the sign-in ended. The client ID stays, so that nobody has to enter it again. */
interface Tokens { clientId: string; refresh: string; access: string; until: number; scopes: string[]; user: string | null; email?: string | null }
let mem: Tokens | null | undefined, ctl = new AbortController()
export class Cancelled extends Error {}
/** Ends every request in flight, for example when you sign out during the first import */
export function cancel() { ctl.abort(); ctl = new AbortController() }

export class SignInExpired extends Error { constructor() { super('Google ended the sign-in. Choose your account again.') } }
/** Google understood the question and said no */
export class Refused extends Error {}
export class NotAllowed extends Refused {}

export async function session() { if (mem === undefined) { const v = await SecureStore.getItemAsync(KEY); mem = v ? (JSON.parse(v) as Tokens) : null } return mem }
async function keep(t: Tokens) { mem = t; await SecureStore.setItemAsync(KEY, JSON.stringify(t), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }) }

const url64 = (b64: string) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const random = async () => Array.from(await Crypto.getRandomBytesAsync(32), b => b.toString(16).padStart(2, '0')).join('')
const form = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
const post = (url: string, o: Record<string, string>) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(o) })

/** The client of this build, or the one that was entered once */
export const clientId = async () => GOOGLE_CLIENT_ID || (await session())?.clientId || ''
/** Address of the account, from the ID token that comes with the sign-in. It is only shown, never used as proof. */
function addressOf(jwt: unknown): string | null {
  try { const p = String(jwt).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), j = JSON.parse(atob(p.padEnd(Math.ceil(p.length / 4) * 4, '='))); return typeof j.email === 'string' ? j.email : null } catch { return null }
}
/** Google leaves out the lasting sign-in when it has asked for consent before. Then the next try asks again. */
let consent = false

/**
 * Opens Google's account picker in the system browser. Consent is only asked for once per account.
 * Returns whether the stored days still fit: same Google account, same kinds of data.
 */
export async function signIn(own?: string): Promise<{ sameUser: boolean; sameData: boolean }> {
  const old = await session(), id = (own || (await clientId())).trim(), m = /^([\w-]+)\.apps\.googleusercontent\.com$/.exec(id), all = Object.values(SCOPES) as string[]
  if (!id) throw new Error('This copy of Kontur was built without Google access.')
  if (!m) throw new Error('This is not a client ID. It ends with .apps.googleusercontent.com.')
  const redirect = `com.googleusercontent.apps.${m[1]}:/oauth2redirect`, verifier = await random(), state = await random(), again = !consent && old?.clientId === id && all.every(s => old.scopes.includes(s))
  const challenge = url64(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 }))
  const r = await WebBrowser.openAuthSessionAsync(`https://accounts.google.com/o/oauth2/v2/auth?${form({ client_id: id, redirect_uri: redirect, response_type: 'code', scope: ['openid', 'email', ...all].join(' '), state, code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: again ? 'select_account' : 'select_account consent', ...(again && old?.email ? { login_hint: old.email } : {}) })}`, redirect)
  if (r.type !== 'success') throw new Error('The sign-in was cancelled.')
  const q = new Map((r.url.split('?')[1] ?? '').split('#')[0].split('&').map(p => { const [k, v = ''] = p.split('='); return [k, decodeURIComponent(v.replace(/\+/g, ' '))] as const }))
  if (q.get('state') !== state) throw new Error('The answer did not belong to this sign-in. Try again.')
  if (q.get('error')) throw new Error(q.get('error') === 'access_denied' ? 'Google did not allow access. Either you declined, or this account is not a test user of the Google project behind Kontur.' : `Google reported: ${q.get('error')}`)
  const t = await post('https://oauth2.googleapis.com/token', { client_id: id, code: q.get('code') ?? '', code_verifier: verifier, redirect_uri: redirect, grant_type: 'authorization_code' }), j = await t.json().catch(() => ({}))
  if (!t.ok || !j.access_token) throw new Error(`Google did not complete the sign-in${j.error_description ? `: ${j.error_description}` : ''}.`)
  if (!j.refresh_token) { consent = true; throw new Error('Google did not grant lasting access. Please choose your account once more.') }
  const scopes = String(j.scope ?? '').split(' ').filter(s => all.includes(s))
  if (!scopes.length) { consent = true; throw new Error('No health data was allowed. Tick the boxes for Google Health when you sign in.') }
  consent = false; cancel(); await keep({ clientId: id, refresh: j.refresh_token, access: j.access_token, until: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60_000, scopes, user: null, email: addressOf(j.id_token) })
  const user = await call<{ healthUserId?: string }>('identity').then(x => x.healthUserId ?? null, () => null); await keep({ ...mem!, user })
  const sameUser = !!user && user === old?.user
  return { sameUser, sameData: sameUser && scopes.slice().sort().join() === old!.scopes.slice().sort().join() }
}
export async function signOut() { cancel(); const s = await session(); if (!s?.refresh) return; await post('https://oauth2.googleapis.com/revoke', { token: s.refresh }).catch(() => {}); await keep({ ...s, refresh: '', access: '', until: 0 }) }

let refreshing: Promise<string> | null = null
/** Parallel requests share one renewal. */
async function token(force = false) {
  const s = await session(); if (!s?.refresh) throw new SignInExpired()
  if (!force && s.access && Date.now() < s.until) return s.access
  return (refreshing ??= renew(s).finally(() => { refreshing = null }))
}
async function renew(s: Tokens) {
  const r = await post('https://oauth2.googleapis.com/token', { client_id: s.clientId, refresh_token: s.refresh, grant_type: 'refresh_token' }), j = await r.json().catch(() => ({}))
  if (mem?.refresh !== s.refresh) throw new Cancelled() // signed out or in again meanwhile
  if (!r.ok) { if (j.error === 'invalid_grant') { await keep({ ...s, refresh: '', access: '', until: 0 }); throw new SignInExpired() } throw new Error(`Google sign-in service answered ${r.status}`) }
  await keep({ ...s, access: j.access_token, until: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60_000, refresh: j.refresh_token ?? s.refresh })
  return j.access_token as string
}
const pause = (ms: number, s: AbortSignal) => new Promise<void>((ok, no) => { const t = setTimeout(ok, ms); s.addEventListener('abort', () => { clearTimeout(t); no(new Cancelled()) }) })
async function call<T>(path: string, body?: object, text = false): Promise<T> {
  const { signal } = ctl
  for (let i = 0, fresh = false, renewed = false; ; i++) {
    const bearer = await token(fresh); if (signal.aborted) throw new Cancelled()
    const r = await fetch(`${API}/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${bearer}`, Accept: text ? '*/*' : 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal }).catch(e => { throw signal.aborted ? new Cancelled() : e })
    if (r.ok) return (await (text ? r.text() : r.json())) as T
    if (r.status === 401 && !renewed) { fresh = renewed = true; continue }
    if ((r.status === 429 || r.status >= 500) && i < 5) { await pause(Math.min(60_000, (Number(r.headers.get('retry-after')) || 2 ** i) * 1000), signal); fresh = false; continue }
    const e = await r.json().catch(() => null), msg = e?.error?.message ?? `status ${r.status}`
    if (r.status === 403) throw new NotAllowed(/disabled|not been used/i.test(msg) ? 'The Google Health API is not enabled in your Google Cloud project.' : msg)
    throw new Refused(`Google Health answered: ${msg}`)
  }
}
/** Merged points of all your devices for one type. `field` is the time field of the filter. */
export async function points(type: string, field: string, from: string, to: string, size = 10_000): Promise<Point[]> {
  const out: Point[] = [], f = `${type.replace(/-/g, '_')}.${field}`; let page = ''
  do { const r = await call<{ dataPoints?: Point[]; nextPageToken?: string }>(`dataTypes/${type}/dataPoints:reconcile?${form({ filter: `${f} >= "${from}" AND ${f} < "${to}"`, pageSize: String(size), ...(page ? { pageToken: page } : {}) })}`); out.push(...(r.dataPoints ?? [])); page = r.nextPageToken ?? '' } while (page)
  return out
}
/** Averages or sums per time window. Google limits one request to 14 days for some types and 90 for the rest. */
export async function windows(type: string, a: number, b: number, seconds: number, maxDays: number): Promise<Rollup[]> {
  const out: Rollup[] = []
  for (let s = a; s < b; s += maxDays * DAY) {
    const range = { startTime: new Date(s).toISOString(), endTime: new Date(Math.min(b, s + maxDays * DAY)).toISOString() }; let page: string | undefined
    do { const r: { rollupDataPoints?: Rollup[]; nextPageToken?: string } = await call(`dataTypes/${type}/dataPoints:rollUp`, { range, windowSize: `${seconds}s`, pageSize: 10_000, ...(page ? { pageToken: page } : {}) }); out.push(...(r.rollupDataPoints ?? [])); page = r.nextPageToken || undefined } while (page)
  }
  return out
}
/** One session as a TCX file. `name` is the data point name that comes with the session. */
export const tcx = (name: string) => call<string>(`dataTypes/exercise/dataPoints/${encodeURIComponent(name.slice(name.lastIndexOf('/') + 1))}:exportExerciseTcx?alt=media`, undefined, true)
