/** On iPhone there are two sources. One is active at a time, because their HRV values cannot be mixed. */
import type { JournalDay, RecordType } from '@core'
import * as db from './db'
import { SCOPES } from './google'
import * as client from './googleclient'
import * as apple from './health.apple'
import * as google from './health.google'

type Which = 'apple' | 'google'
let which: Which | null = null
async function now() { which ??= (await db.getKv('backend')) === 'google' ? 'google' : 'apple'; return which === 'google' ? google : apple }
/** Starts the new source empty. Stored days of the other one would distort your normal range. */
async function change(to: Which) {
  if ((await now()) === (to === 'google' ? google : apple)) return
  const maxHr = await db.getKv('maxHr'); await (await now()).wipe()
  await db.wipe(); await db.setKv('backend', to); await db.setKv('maxHr', maxHr); which = to
}

export function onChange(f: (w: 'status' | 'changed') => void) { const a = apple.onChange(w => { if (which !== 'google') f(w) }), g = google.onChange(w => { if (which === 'google') f(w) }); return () => { a(); g() } }
export async function status() { const s = await (await now()).status(), g = await client.session(); return { ...s, google: { ready: !!(await client.clientId()), signedIn: !!g?.refresh, account: g?.refresh ? g.email ?? null : null, routes: !!g?.scopes?.includes(SCOPES.location) } } }
/** The system sheet of Apple Health. Google Health is connected with googleSignIn. */
export async function askFor(types: RecordType[]) {
  if ((await now()) === google) { await apple.authorize(types); await change('apple'); await client.signOut() }
  await apple.askFor(types)
}
export async function googleSignIn(clientId?: string) {
  const same = await client.signIn(clientId); await change('google'); await google.halt()
  if (!same.sameUser) { const maxHr = await db.getKv('maxHr'); await google.wipe(); await db.setKv('maxHr', maxHr) }
  // Newly allowed data changes every stored day. Signing in again after Google ended the session does not.
  if (!same.sameData) await db.setKv('from', null)
  google.reset(); await google.resume(); google.announce(); void google.sync()
}
export async function googleSignOut() { await client.signOut(); await change('apple'); await apple.resume(); apple.announce() }
export const openSettings = () => apple.openHealthApp()
export const prepare = async () => (await now()).prepare()
export const sync = async () => (await now()).sync()
export const resume = async () => (await now()).resume()
export const facts = async () => (await now()).facts()
export const records = async (date: string) => (await now()).records(date)
/** Only what is on this phone, so that the first screen never waits for the internet */
export const stored = async (date: string) => (await now()).stored(date)
export const track = async (date: string, id: string, _ask: boolean) => (await now()).track(date, id)
export const imported = async () => (await now()).imported()
export const setMaxHr = async (v: number) => (await now()).setMaxHr(v)
export const exportAll = async (journal: JournalDay[]) => (await now()).exportAll(journal)
export const wipe = async () => (await now()).wipe()
export const background = async () => { if ((await now()) === apple) await apple.background() }
