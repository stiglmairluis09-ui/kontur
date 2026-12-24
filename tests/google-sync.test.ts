/** Runs the real sign-in, client, sync and source switch against a fake Google and a fake Apple Health. */
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const keys = vi.hoisted(() => new Map<string, string>())
const g = vi.hoisted(() => ({ reqs: [] as { path: string; q: URLSearchParams; body: any }[], auth: null as URLSearchParams | null, scopes: [] as string[], user: 'u1', mail: 'me@example.com', noRefresh: false, built: '', good: 'a1', n: 1, dead: false, off: false, limit: 0, deny: '' as string, disabled: false, hang: false, answer: null as null | ((u: URL) => string), points: {} as Record<string, any[]>, roll: {} as Record<string, any[]>, revoked: [] as string[], entitled: true, tcx: {} as Record<string, string | number> }))
vi.mock('react-native', () => ({ Linking: { openURL: async () => {}, openSettings: async () => {} }, Platform: { OS: 'ios' } }))
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK: 0, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1, getItemAsync: async (k: string) => keys.get(k) ?? null, setItemAsync: async (k: string, v: string) => { keys.set(k, v) } }))
vi.mock('expo-crypto', () => ({ CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, CryptoEncoding: { BASE64: 'base64' }, getRandomBytesAsync: async (n: number) => crypto.getRandomValues(new Uint8Array(n)), digestStringAsync: async (_: string, s: string) => createHash('sha256').update(s).digest('base64') }))
vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: async (url: string, back: string) => { const u = new URL(url); g.auth = u.searchParams; const a = g.answer ? g.answer(u) : `${back}?state=${u.searchParams.get('state')}&code=4%2F0Ab&scope=x`; return a ? { type: 'success', url: a } : { type: 'cancel' } } }))
vi.mock('@kingstinct/react-native-healthkit', () => ({ AuthorizationRequestStatus: { unnecessary: 2 }, UpdateFrequency: { hourly: 2 }, isHealthDataAvailable: () => true, isObjectTypeAvailable: () => true, isProtectedDataAvailable: () => true, getRequestStatusForAuthorization: async () => 2, requestAuthorization: async () => { if (!g.entitled) throw new Error('Missing com.apple.developer.healthkit entitlement.') }, queryCategorySamples: async () => [], queryQuantitySamples: async () => [], queryWorkoutSamples: async () => [], queryStatisticsCollectionForQuantity: async () => [], subscribeToChanges: () => ({ remove: () => true }), configureBackgroundTypes: async () => true, clearBackgroundTypes: async () => true }))
vi.mock('../mobile/src/db', () => import('./stubs/memdb'))
vi.mock('../mobile/src/config', () => ({ get GOOGLE_CLIENT_ID() { return g.built } }))
const json = (o: unknown, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: h })
vi.stubGlobal('fetch', async (url: string, o: any = {}) => {
  if (g.off) throw new TypeError('Network request failed')
  const u = new URL(url)
  if (u.host === 'oauth2.googleapis.com') {
    const b = new URLSearchParams(o.body)
    if (u.pathname === '/revoke') { g.revoked.push(b.get('token')!); return json({}) }
    expect(b.has('client_secret')).toBe(false)
    if (b.get('grant_type') === 'authorization_code') { expect(createHash('sha256').update(b.get('code_verifier')!).digest('base64url')).toBe(g.auth!.get('code_challenge')); expect(b.get('code')).toBe('4/0Ab'); g.dead = false }
    if (g.dead) return json({ error: 'invalid_grant' }, 400)
    g.good = `a${++g.n}`; return json({ access_token: g.good, expires_in: 3599, scope: ['openid', 'https://www.googleapis.com/auth/userinfo.email', ...g.scopes].join(' '), ...(b.get('grant_type') === 'authorization_code' ? { ...(g.noRefresh ? {} : { refresh_token: `r${g.n}` }), id_token: `x.${Buffer.from(JSON.stringify({ email: g.mail })).toString('base64url')}.y` } : {}) })
  }
  expect(u.host).toBe('health.googleapis.com')
  if (g.hang) return new Promise((_, no) => o.signal.addEventListener('abort', () => no(new DOMException('Aborted', 'AbortError'))))
  const path = u.pathname.replace('/v4/users/me/', ''), body = o.body && JSON.parse(o.body), type = path.split('/')[1]; g.reqs.push({ path, q: u.searchParams, body })
  if (o.headers.Authorization !== `Bearer ${g.good}`) return json({ error: { message: 'expired' } }, 401)
  if (g.disabled) return json({ error: { message: 'Google Health API has not been used in project 1 before or it is disabled.' } }, 403)
  if (path === 'identity') return json({ healthUserId: g.user })
  if (g.deny && new RegExp(g.deny).test(type)) return json({ error: { message: 'not for this account' } }, 403)
  if (g.limit > 0) { g.limit--; return json({ error: { message: 'slow down' } }, 429, { 'retry-after': '0.001' }) }
  if (path.endsWith(':exportExerciseTcx')) { expect(u.searchParams.get('alt')).toBe('media'); const x = g.tcx[path.split('/')[3].split(':')[0]]; return typeof x === 'string' ? new Response(x) : json({ error: { message: 'no file' } }, x ?? 404) }
  const page = (all: any[], size: number, token: string | null | undefined) => { const i = Number(token ?? 0); return { items: all.slice(i, i + size), next: i + size < all.length ? String(i + size) : undefined } }
  if (path.endsWith(':rollUp')) {
    const a = Date.parse(body.range.startTime), b = Date.parse(body.range.endTime); expect(b - a).toBeLessThanOrEqual((['heart-rate', 'total-calories'].includes(type) ? 14 : 90) * 86_400_000)
    const p = page((g.roll[type] ?? []).filter(x => Date.parse(x.startTime) >= a && Date.parse(x.startTime) < b), 2, body.pageToken); return json({ rollupDataPoints: p.items, nextPageToken: p.next })
  }
  const f = /^([a-z_]+)\.([a-z_.]+) >= "([^"]+)" AND \1\.\2 < "([^"]+)"$/.exec(u.searchParams.get('filter')!)!; expect(f[1]).toBe(type.replace(/-/g, '_'))
  const p = page((g.points[type] ?? []).filter(x => { const v = x._t as string; return f[2] === 'date' || f[2].includes('civil') ? v.slice(0, 10) >= f[3] && v.slice(0, 10) < f[4] : Date.parse(v) >= Date.parse(f[3]) && Date.parse(v) < Date.parse(f[4]) }), 25, u.searchParams.get('pageToken')); return json({ dataPoints: p.items, ...(p.next ? { nextPageToken: p.next } : {}) })
})
import { addDays, CALC, dateKey, dayStartOf, makeTrack, onlyCurrent, type ImportedSession } from '../core/index'
import { cancel } from '../mobile/src/googleclient'
import { line, mem, wipe } from './stubs/memdb'
import { SCOPES } from '../mobile/src/google'
import * as health from '../mobile/src/health.ios'
import * as imports from '../mobile/src/imports'
import * as journal from '../mobile/src/journal'

const ID = '123-abc.apps.googleusercontent.com', today = dayStartOf(Date.now()), iso = (t: number) => new Date(t).toISOString(), M = 60_000
const steps = (ago: number, v: number) => ({ startTime: iso(addDays(today, -ago)), endTime: iso(addDays(today, -ago) + 5 * M), steps: { countSum: String(v) } }), got = (ago: number) => mem.facts.get(dateKey(addDays(today, -ago)))
const rhr = (ago: number, v: number) => { const d = new Date(addDays(today, -ago)); return { _t: dateKey(+d), dailyRestingHeartRate: { date: { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() }, beatsPerMinute: String(v) } } }
const login = async () => { await health.googleSignIn(` ${ID} `); await health.sync() }
beforeEach(async () => {
  if (mem.kv.get('backend') === 'google') await health.googleSignOut(); await health.sync()
  await wipe(); Object.assign(g, { reqs: [], scopes: Object.values(SCOPES), user: 'u1', mail: 'me@example.com', noRefresh: false, built: '', dead: false, off: false, limit: 0, deny: '', disabled: false, hang: false, answer: null, points: {}, roll: {}, revoked: [], entitled: true, tcx: {} })
})

describe('Google Health on iPhone', () => {
  it('needs nothing but the account when the app was built with a client', async () => {
    await expect(health.googleSignIn()).rejects.toThrow(/without Google access/); expect((await health.status()).google).toEqual({ ready: false, signedIn: false, account: null, routes: false })
    g.built = '9-zz.apps.googleusercontent.com'; expect((await health.status()).google!.ready).toBe(true); g.roll.steps = [steps(0, 10)]; await health.googleSignIn(); await health.sync(); expect(g.auth!.get('client_id')).toBe(g.built); expect(g.auth!.get('redirect_uri')).toBe('com.googleusercontent.apps.9-zz:/oauth2redirect'); expect(got(0).steps).toBe(10)
  })
  it('signs in without a secret and imports a year', async () => {
    g.roll.steps = Array.from({ length: 365 }, (_, i) => steps(i, 1000 + i)); g.points['daily-resting-heart-rate'] = Array.from({ length: 300 }, (_, i) => rhr(i, 50 + (i % 5))); await login()
    expect(g.auth!.get('redirect_uri')).toBe('com.googleusercontent.apps.123-abc:/oauth2redirect'); expect(g.auth!.get('client_id')).toBe(ID)
    expect([got(0).steps, got(100).steps, got(364).steps]).toEqual([1000, 1100, 1364]); expect(got(299).rhr).toBe(54)
    const s = await health.status(); expect(s).toMatchObject({ kind: 'google-health', hrv: 'rmssd', error: null, sync: 'idle', progress: null, google: { ready: true, signedIn: true, account: 'me@example.com' } }); expect(s.types.find(t => t.type === 'Steps')).toMatchObject({ granted: true, source: 'Google Health' }); expect(s.types.find(t => t.type === 'BloodPressure')!.granted).toBe(false)
    expect(JSON.stringify([...mem.kv])).not.toMatch(/"r\d+"|"a\d+"/)
  })
  it('shows the accounts first and asks for consent only once', async () => {
    g.roll.steps = [steps(0, 10)]; const id = '77-new.apps.googleusercontent.com'; await health.googleSignIn(id); await health.sync(); expect(g.auth!.get('prompt')).toBe('select_account consent'); expect(g.auth!.get('scope')).toMatch(/^openid email /); expect(g.auth!.get('login_hint')).toBeNull()
    // The app remembers its client, so nothing has to be entered again
    await health.googleSignIn(); await health.sync(); expect(g.auth!.get('client_id')).toBe(id); expect(g.auth!.get('prompt')).toBe('select_account'); expect(g.auth!.get('login_hint')).toBe('me@example.com'); expect(got(0).steps).toBe(10)
    g.noRefresh = true; await expect(health.googleSignIn()).rejects.toThrow(/once more/); g.noRefresh = false; await health.googleSignIn(); expect(g.auth!.get('prompt')).toBe('select_account consent'); await health.sync(); expect((await health.status()).error).toBeNull()
  })
  it('has something to show before the history is complete', async () => {
    const seen: { days: number; steps: number | null; rhr: number | null; progress: any }[] = []
    g.roll.steps = Array.from({ length: 365 }, (_, i) => steps(i, 1000 + i)); g.points['daily-resting-heart-rate'] = Array.from({ length: 300 }, (_, i) => rhr(i, 50))
    const off = health.onChange(async w => { if (w === 'changed') { const f = await health.facts(), l = f[f.length - 1]; seen.push({ days: f.filter(d => d.steps !== null).length, steps: l?.steps ?? null, rhr: l?.rhr ?? null, progress: (await health.status()).progress }) } })
    await login(); await new Promise(r => setTimeout(r, 5)); off(); const own = seen.filter(q => q.rhr !== null)
    // Nightly values of the year, then three days, then two weeks at a time
    expect(own[0]).toMatchObject({ days: 0, rhr: 50 }); expect(own[1]).toMatchObject({ days: 3, steps: 1000 }); expect(own.find(q => q.days > 3)!.days).toBe(17); expect(own[1].progress).toEqual({ done: 3, total: 365 }); expect(own[own.length - 1]).toMatchObject({ days: 365, progress: null })
  })
  it('gives the first screen what is stored, without asking Google', async () => {
    g.roll.steps = [steps(0, 10), steps(60, 600)]; await login(); g.reqs = []; g.hang = true
    expect((await health.facts()).length).toBe(61); expect((await health.stored(dateKey(today)))!.steps[0].v).toBe(10); expect(await health.stored(dateKey(addDays(today, -60)))).toBeNull(); expect(g.reqs).toEqual([])
  })
  it('reads only the last days afterwards and corrects them', async () => {
    g.roll.steps = [steps(0, 10), steps(1, 20)]; await login(); g.reqs = []; g.roll.steps = [steps(0, 15)]; await health.sync(); expect([got(0).steps, got(1).steps]).toEqual([15, null]); expect(g.reqs.length).toBeLessThan(25)
  })
  it('shows stored days offline and older nights online', async () => {
    g.roll.steps = [steps(3, 30), steps(60, 600)]; await login(); g.reqs = []; expect((await health.records(dateKey(addDays(today, -3)))).steps[0].v).toBe(30); expect(g.reqs).toEqual([])
    expect((await health.records(dateKey(addDays(today, -60)))).steps[0].v).toBe(600)
    g.off = true; await health.sync(); expect((await health.status()).error).toMatch(/No internet/); expect((await health.facts()).length).toBe(61); await expect(health.records(dateKey(addDays(today, -60)))).rejects.toThrow()
  })
  it('tries once more when the connection broke off', async () => {
    g.roll.steps = [steps(0, 10)]; await login(); g.roll.steps = [steps(0, 12)]; g.off = true; setTimeout(() => { g.off = false }, 300); await health.sync(); expect((await health.status()).error).toBeNull(); expect(got(0).steps).toBe(12)
  })
  it('renews the access once for all requests and waits when Google asks to', async () => {
    g.roll.steps = [steps(0, 10)]; await login(); const n = g.n; g.good = 'expired-now'; g.limit = 3; g.roll.steps = [steps(0, 11)]; await health.sync(); expect(got(0).steps).toBe(11); expect(g.n - n).toBeLessThanOrEqual(2); expect((await health.status()).error).toBeNull()
  })
  it('asks to sign in again when Google ended the session, and continues without a new import', async () => {
    g.roll.steps = [steps(200, 10)]; await login(); g.good = 'x'; g.dead = true; await health.sync()
    expect(await health.status()).toMatchObject({ sync: 'error', error: expect.stringMatching(/Choose your account again/), google: { ready: true, signedIn: false, account: null } }); expect(got(200).steps).toBe(10)
    g.reqs = []; await login(); expect((await health.status()).error).toBeNull(); expect(got(200).steps).toBe(10); expect(g.reqs.length).toBeLessThan(40)
  })
  it('starts empty for another Google account', async () => {
    g.roll.steps = [steps(5, 10)]; await login(); g.user = 'u2'; g.roll.steps = [steps(2, 7)]; await login(); expect(got(5).steps).toBeNull(); expect((await health.facts()).length).toBe(3)
  })
  it('accepts partial consent and refused types', async () => {
    g.scopes = [SCOPES.activity]; g.deny = '^distance$'; g.roll.steps = [steps(0, 10)]; await login(); const s = await health.status()
    expect(s.error).toBeNull(); expect(got(0).steps).toBe(10); expect(s.types.find(t => t.type === 'SleepSession')!.granted).toBe(false); expect(g.reqs.some(r => /sleep|heart/.test(r.path))).toBe(false)
  })
  it('names the reason when nothing can be read', async () => {
    g.disabled = true; await login(); expect((await health.status()).error).toMatch(/not enabled in your Google Cloud project/)
    g.disabled = false; g.deny = '.'; await health.sync(); expect((await health.status()).error).toMatch(/not for this account/)
  })
  it('keeps the current source when the sign-in fails', async () => {
    await expect(health.googleSignIn('abc')).rejects.toThrow(/not a client ID/); g.answer = () => ''; await expect(health.googleSignIn(ID)).rejects.toThrow(/cancelled/)
    g.answer = u => `${u.searchParams.get('redirect_uri')}?state=other&code=1`; await expect(health.googleSignIn(ID)).rejects.toThrow(/did not belong/)
    g.answer = u => `${u.searchParams.get('redirect_uri')}?state=${u.searchParams.get('state')}&error=access_denied`; await expect(health.googleSignIn(ID)).rejects.toThrow(/test user/); expect((await health.status()).kind).toBe('apple-health')
  })
  it('stops at once when you sign out during the import', async () => {
    g.hang = true; const p = health.googleSignIn(ID); await new Promise(r => setTimeout(r, 20)); cancel(); await p; await new Promise(r => setTimeout(r, 20)); await health.googleSignOut()
    expect(g.revoked.length).toBe(1); expect(await health.status()).toMatchObject({ kind: 'apple-health', google: { ready: true, signedIn: false } }); expect(mem.facts.size).toBe(0)
  })
  it('explains a sideloaded copy and leaves Google Health connected', async () => {
    g.roll.steps = [steps(0, 10)]; await login(); g.entitled = false; await expect(health.askFor(['Steps'])).rejects.toThrow(/sideloading/); expect((await health.status()).kind).toBe('google-health'); expect(got(0).steps).toBe(10)
    g.entitled = true; await health.askFor(['Steps']); expect((await health.status()).kind).toBe('apple-health'); expect(g.revoked.length).toBe(1)
  })
  it('calculates stored days again after an update that changed the formulas', async () => {
    // Two hours at 120 bpm on each of these days, one average a minute
    const pulse = (ago: number, bpm = 120) => Array.from({ length: 24 }, (_, i) => { const t = addDays(today, -ago) + i * 5 * M; return { startTime: iso(t), endTime: iso(t + M), heartRate: { beatsPerMinuteAvg: bpm } } })
    g.roll['heart-rate'] = [40, 5, 4, 3, 2, 1].flatMap(a => pulse(a)); g.points['daily-resting-heart-rate'] = Array.from({ length: 60 }, (_, i) => rhr(i, 55)); await login()
    const want = got(3).load, far = got(40).load; expect(want).toBeGreaterThan(100); expect(far).toBeCloseTo(want, 6)
    for (const f of mem.facts.values()) { delete f.v; if (f.load !== null) f.load = 9; f.stress = { restMin: 5 } } mem.kv.delete('calc'); g.reqs = []; g.off = true
    // At once and without the internet for the last 30 days
    await health.prepare(); expect(g.reqs).toEqual([]); expect(got(3)).toMatchObject({ v: CALC, load: want }); expect(got(3).stress.ref.rest).toBe(55); expect(got(40).v).toBeUndefined(); expect(onlyCurrent(got(40)).load).toBeNull()
    // The rest with the next sync, and never twice
    g.off = false; await health.sync(); expect((await health.status()).error).toBeNull(); expect(got(40)).toMatchObject({ v: CALC, load: far }); g.reqs = []; await health.prepare(); await health.sync(); expect(g.reqs.length).toBeLessThan(40)
  })
  it('applies a new maximum heart rate at once', async () => {
    g.roll['heart-rate'] = [40, 2].flatMap(a => Array.from({ length: 24 }, (_, i) => { const t = addDays(today, -a) + i * 5 * M; return { startTime: iso(t), endTime: iso(t + M), heartRate: { beatsPerMinuteAvg: 130 } } })); g.points['daily-resting-heart-rate'] = [rhr(40, 55), rhr(2, 55)]; await login(); const was = got(2).load, z = got(2).zones
    const off = health.onChange(w => { if (w === 'changed') seen.push(got(2).load, got(40).load) }), seen: number[] = []; await health.setMaxHr(210); await health.sync(); off(); expect(seen[0]).toBeLessThan(was); expect(seen[1]).toBeCloseTo(was, 6); expect(got(40).load).toBeCloseTo(got(2).load, 6); expect(z.indexOf(Math.max(...z))).toBe(1); expect(got(2).zones[2]).toBe(0); expect(got(2).stress.ref.maxHr).toBe(210)
  })
  it('exports and deletes', async () => {
    g.roll.steps = [steps(0, 10), steps(40, 70)]; await login(); const j = JSON.parse(await health.exportAll([])); expect(j).toMatchObject({ format: 'kontur-export', hrv: 'rmssd' }); expect(j.days[0].steps[0].v).toBe(70)
    await health.wipe(); await health.sync(); expect(mem.facts.size).toBe(0); expect((await health.status()).kind).toBe('google-health'); await health.resume(); await health.sync(); expect(got(0).steps).toBe(10)
  })
})

describe('Google Health routes', () => {
  const run = (id: string, ago: number, gps = true) => { const s = addDays(today, -ago) + 7 * 3_600_000; (g.points.exercise ??= []).push({ _t: dateKey(s), dataPointName: `users/42/dataTypes/exercise/dataPoints/${id}`, exercise: { interval: { startTime: iso(s), endTime: iso(s + 30 * M) }, exerciseType: 'RUNNING', activeDuration: '1740.500s', exerciseMetadata: { hasGps: gps }, metricsSummary: { distanceMillimeters: 5_000_000, elevationGainMillimeters: 41_000 } } }); return `<?xml version="1.0"?><TrainingCenterDatabase><Activities><Activity Sport="Running"><Lap><Track>${line(s, 30, 5).map(p => `<Trackpoint><Time>${iso(p.t)}</Time><Position><LatitudeDegrees>${p.lat}</LatitudeDegrees><LongitudeDegrees>${p.lon}</LongitudeDegrees></Position><AltitudeMeters>${p.alt}</AltitudeMeters><HeartRateBpm><Value>150</Value></HeartRateBpm></Trackpoint>`).join('')}</Track></Lap></Activity></Activities></TrainingCenterDatabase>` }
  const session = (ago: number) => got(ago)?.workouts[0], files = () => g.reqs.filter(r => r.path.endsWith(':exportExerciseTcx')).length
  it('fetches each route once, also the old ones', async () => {
    g.tcx.a = run('a', 1); g.tcx.b = run('b', 200); await login(); expect(session(1)).toMatchObject({ route: 'yes', climbM: 41 }); expect(session(1).splits.length).toBe(5); expect(session(200).route).toBe('yes'); expect(files()).toBe(2)
    expect((await health.track('', 'users/42/dataTypes/exercise/dataPoints/b', false))!.t.length).toBeGreaterThan(200); await health.sync(); expect(files()).toBe(2)
  })
  it('shows a session before its route has arrived', async () => {
    const seen: (string | undefined)[] = [], off = health.onChange(async w => { if (w === 'changed') { const q = got(1)?.workouts[0]; if (q) seen.push(q.route) } })
    g.tcx.a = run('a', 1); await login(); await new Promise(r => setTimeout(r, 5)); off(); expect(seen[0]).toBeUndefined(); expect(seen[seen.length - 1]).toBe('yes')
  })
  it('asks for the right to read locations and lives without it', async () => {
    g.scopes = [SCOPES.activity]; g.tcx.a = run('a', 1); await login(); expect(g.auth!.get('scope')).toContain('googlehealth.location.readonly'); expect(files()).toBe(0); expect(session(1)).toMatchObject({ type: 'Run', distanceKm: 5, movingSec: 1741 }); expect(session(1).route).toBeUndefined(); expect((await health.status()).error).toBeNull()
  })
  it('skips one broken file and sessions without GPS', async () => {
    g.tcx.a = run('a', 1); run('b', 2); run('c', 3, false); await login(); expect(session(1).route).toBe('yes'); expect(session(2).route).toBeUndefined(); expect(files()).toBe(2); expect((await health.status()).error).toBeNull()
  })
  it('makes up for routes that earlier versions did not ask for, once', async () => {
    const [a, b, c] = [run('a', 1), run('b', 60), run('c', 200)]; run('d', 130); await login(); expect([1, 60, 200].map(d => session(d).route)).toEqual([undefined, undefined, undefined])
    Object.assign(g.tcx, { a, b, c }); mem.kv.delete('missed'); g.reqs = []; await health.sync(); expect(files()).toBe(4); expect([1, 60, 200].map(d => session(d).route)).toEqual(['yes', 'yes', 'yes']); expect(session(130).route).toBeUndefined(); expect(session(200).splits.length).toBe(5); expect(await imports.open()).toEqual([])
    expect((await health.status())).toMatchObject({ error: null, progress: null }); g.reqs = []; await health.sync(); expect(files()).toBe(0)
  })
  it('makes one run of two when the watch and Strava recorded it', async () => {
    g.tcx.s = run('s', 1); const s = addDays(today, -1) + 7 * 3_600_000; g.points.exercise[0].exercise.exerciseMetadata = undefined
    g.points.exercise.unshift({ _t: dateKey(s), dataPointName: 'users/42/dataTypes/exercise/dataPoints/w', exercise: { interval: { startTime: iso(s - M), endTime: iso(s + 31 * M) }, exerciseType: 'RUNNING', metricsSummary: { caloriesKcal: 410 } } })
    await login(); expect(got(1).workouts.length).toBe(1); expect(session(1)).toMatchObject({ id: 'users/42/dataTypes/exercise/dataPoints/s', route: 'yes', kcal: 410, distanceKm: 5 })
  })
  it('gives up early when Google has none, and goes on after a lost connection', async () => {
    const all = Array.from({ length: 30 }, (_, i) => 10 + i * 10), text = all.map(d => run(`x${d}`, d)); await login(); mem.kv.delete('missed'); g.reqs = []; await health.sync(); expect(files()).toBe(12); g.reqs = []; await health.sync(); expect(files()).toBe(0)
    all.forEach((d, i) => { g.tcx[`x${d}`] = text[i] }); let cut = false; Object.defineProperty(g.tcx, 'x100', { configurable: true, enumerable: true, get: () => { if (!cut) { cut = true; g.off = true } return text[9] } })
    mem.kv.delete('missed'); await health.sync(); expect(cut).toBe(true); expect((await health.status()).error).toMatch(/No internet/); g.off = false; await health.sync(); expect((await health.status()).error).toBeNull(); expect(all.filter(d => session(d).route !== 'yes')).toEqual([]); expect(await imports.open()).toEqual([])
  })
})

describe('sessions from files with Google Health', () => {
  const H = 3_600_000, at = (ago: number) => addDays(today, -ago) + 7 * H, km = 6
  const file = (ago: number, o: Partial<ImportedSession> = {}): ImportedSession => { const s = at(ago); return { id: `own-${s / 1000}`, type: 'Run', name: `Run ${ago}`, start: s, end: s + 30 * M, distanceKm: km, climbM: 30, activeSec: 1750, kcal: null, source: 'Strava', hr: [], track: makeTrack(line(s, 30, km), s, s + 30 * M), ...o } }
  /** The watch: a pulse all day, faster during the run, and a session without a route */
  const watch = (...ago: number[]) => {
    g.roll['heart-rate'] = ago.flatMap(a => Array.from({ length: 14 * 60 }, (_, i) => { const t = addDays(today, -a) + 6 * H + i * M; return { startTime: iso(t), endTime: iso(t + M), heartRate: { beatsPerMinuteAvg: t >= at(a) && t < at(a) + 30 * M ? 160 : 70 } } })); g.points['daily-resting-heart-rate'] = ago.map(a => rhr(a, 50))
    g.points.exercise = ago.map(a => ({ _t: dateKey(at(a)), dataPointName: `users/42/dataTypes/exercise/dataPoints/e${a}`, exercise: { interval: { startTime: iso(at(a) - M), endTime: iso(at(a) + 31 * M) }, exerciseType: 'RUNNING', metricsSummary: { caloriesKcal: 400 } } }))
  }
  const first = (ago: number) => got(ago)?.workouts[0], reads = () => new Set(g.reqs.filter(r => r.path.endsWith(':rollUp') && /heart-rate/.test(r.path)).map(r => r.body.range.startTime)).size
  const bring = async (...l: ImportedSession[]) => { const r = await imports.add(l); await health.imported(); return r }
  beforeEach(async () => { await journal.wipe(); await imports.finished(0) })

  it('joins a recent run at once and without the internet', async () => {
    watch(2); await login(); const before = got(2).load; expect(first(2)).toMatchObject({ distanceKm: null }); expect(first(2).route).toBeUndefined(); g.reqs = []; g.off = true
    expect(await bring(file(2))).toEqual({ added: 1, known: 0 }); expect(first(2)).toMatchObject({ id: `own-${at(2) / 1000}`, also: 'users/42/dataTypes/exercise/dataPoints/e2', name: 'Run 2', route: 'yes', distanceKm: km, kcal: 400, source: 'Strava' }); expect(first(2).avgHr).toBeCloseTo(160, 0); expect(first(2).splits.length).toBe(6); expect(got(2).load).toBeCloseTo(before, 0); expect(await imports.open()).toEqual([])
    const d = dateKey(addDays(today, -2)); expect((await health.stored(d))!.workouts[0].name).toBe('Run 2'); expect((await health.records(d)).workouts.length).toBe(1); expect((await health.track(d, first(2).id, false))!.t.length).toBeGreaterThan(300); expect((await imports.summary())).toEqual({ count: 1, routes: 1, first: at(2), last: at(2) })
    await health.sync(); g.off = false; await health.sync(); expect(first(2).name).toBe('Run 2'); expect((await health.status()).error).toBeNull()
  })
  it('shows an old run at once and reads its day again with the next sync', async () => {
    watch(100, 45); await login(); const load = got(100).load; mem.facts.get(dateKey(addDays(today, -100))).load = 1; g.reqs = []; g.off = true
    await bring(file(100), file(300)); expect(first(100)).toMatchObject({ name: 'Run 100', route: 'yes', distanceKm: km }); expect(first(100).avgHr).toBeCloseTo(154, 0); expect(got(100).load).toBe(1); expect(first(300)).toMatchObject({ name: 'Run 300', load: null }); await health.sync(); expect((await imports.open()).length).toBe(2)
    g.off = false; g.reqs = []; await health.sync(); expect((await health.status())).toMatchObject({ error: null, progress: null }); expect(got(100).load).toBeCloseTo(load, 0); expect(first(100)).toMatchObject({ name: 'Run 100', route: 'yes' }); expect(first(100).avgHr).toBeCloseTo(160, 0); expect(await imports.open()).toEqual([])
    // Only the weeks around the two runs, and never again
    expect(reads()).toBeLessThan(8); g.reqs = []; await health.sync(); expect(reads()).toBeLessThan(3); expect((await health.facts())[0].date).toBe(dateKey(addDays(today, -300)))
  })
  it('knows a run it already has, and completes it', async () => {
    watch(2); await login(); await bring(file(2, { track: null, name: null })); expect(first(2).route).toBeUndefined(); expect(first(2).id).toMatch(/e2$/)
    expect(await bring(file(2, { start: at(2) + 20_000, id: 'own-1' }))).toEqual({ added: 0, known: 1 }); expect((await imports.summary()).count).toBe(1); expect(first(2)).toMatchObject({ route: 'yes', name: 'Run 2' }); expect(got(2).workouts.length).toBe(1)
  })
  it('gives the days back when the sessions are removed', async () => {
    watch(2, 100); await login(); await bring(file(2), file(100), file(4)); expect(first(4)).toMatchObject({ name: 'Run 4', route: 'yes' })
    await imports.forget(); await health.imported(); expect(first(2)).toMatchObject({ id: expect.stringMatching(/e2$/), distanceKm: null }); expect(first(4)).toBeUndefined(); await health.sync(); expect(first(100)).toMatchObject({ id: expect.stringMatching(/e100$/), distanceKm: null }); expect(first(100).name ?? null).toBeNull(); expect((await imports.summary()).count).toBe(0)
  })
  it('keeps the sessions when the source changes, and joins them with the new days', async () => {
    watch(2, 60); await login(); await bring(file(2), file(60)); await health.googleSignOut(); expect(mem.facts.size).toBe(0); await login(); expect([first(2).name, first(60).name]).toEqual(['Run 2', 'Run 60']); expect(await imports.open()).toEqual([])
    const j = JSON.parse(await health.exportAll([])); expect(Object.keys(j.tracks)).toContain(`own-${at(60) / 1000}`); expect(j.days.flatMap((d: any) => d.workouts).map((w: any) => w.name)).toEqual(['Run 60', 'Run 2'])
    await journal.wipe(); expect((await imports.summary()).count).toBe(0)
  })
  it('does not lose a run that arrives while a sync is running', async () => {
    watch(2, 100); await login(); await imports.add([file(100)]); const s = health.sync(); await imports.add([file(2)]); await s; await health.sync(); expect([first(2).name, first(100).name]).toEqual(['Run 2', 'Run 100']); expect(await imports.open()).toEqual([])
    // The hardest moment: the day is calculated already, and only its route is still on the way
    g.points.exercise = [{ _t: dateKey(at(1)), dataPointName: 'users/42/dataTypes/exercise/dataPoints/late', exercise: { interval: { startTime: iso(at(1)), endTime: iso(at(1) + 30 * M) }, exerciseType: 'RUNNING', exerciseMetadata: { hasGps: true } } }]
    let more: Promise<unknown> | null = null; Object.defineProperty(g.tcx, 'late', { configurable: true, enumerable: true, get: () => { more ??= imports.add([file(1)]); return 404 } }); await health.sync(); await more; expect(more).not.toBeNull(); expect(first(1).name).toBe('Run 1'); expect(await imports.open()).toEqual([])
  })
  it('asks for a route when Google does not say whether there is one', async () => {
    const s = at(1); g.points.exercise = [{ _t: dateKey(s), dataPointName: 'users/42/dataTypes/exercise/dataPoints/q', exercise: { interval: { startTime: iso(s), endTime: iso(s + 30 * M) }, exerciseType: 'RUNNING', metricsSummary: { distanceMillimeters: 5_000_000 } } }]; await login(); const asked = () => g.reqs.filter(r => r.path.endsWith(':exportExerciseTcx')).length
    expect(asked()).toBe(1); await health.sync(); await health.sync(); expect(asked()).toBe(1); expect((await health.status()).google!.routes).toBe(true)
  })
})
