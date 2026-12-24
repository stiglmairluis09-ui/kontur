/**
 * Health Connect client and sync.
 *
 *  1. Ask for a change token first, so nothing written during the import is missed.
 *  2. Import history newest first, in two-week windows. The position is saved after each
 *     window, so an interrupted or rate-limited import continues where it stopped.
 *  3. From then on read only changes. When the token expired (30 days unused) or the set of
 *     allowed types changed, the time since the last sync is read again.
 *  4. GPS routes of other apps are private in Health Connect. Until you allow all of them, each one
 *     is asked for when you open the session, and then kept.
 */
import { addDays, CALC, dateKey, dayStartOf, emptyDay, HOUR, makeTrack, RECORD_TYPES, refOf, summarizeDay, writeExport, type DayFacts, type DayRecords, type JournalDay, type RecordType, type SourceStatus, type Track } from '@core'
import { FeatureStatus, getChanges, getFeatureStatus, getGrantedPermissions, getSdkStatus, HealthConnectFeature, initialize, openHealthConnectSettings, readRecord, readRecords, requestExerciseRoute, requestPermission, SdkAvailabilityStatus, type HealthConnectRecordResult } from 'react-native-health-connect'
import { PermissionsAndroid, Platform } from 'react-native'
import * as db from './db'
import * as imports from './imports'
import { appName, assembleDay, mapRecord, routePoints, type Rec } from './map'

const WINDOW_DAYS = 14, YEAR = 366, MONTH = 30
type Listener = (what: 'status' | 'changed') => void
const listeners = new Set<Listener>()
export const onChange = (f: Listener) => { listeners.add(f); return () => { listeners.delete(f) } }
const emit = (w: 'status' | 'changed') => listeners.forEach(f => f(w))

let running: Promise<void> | null = null, state: SourceStatus['sync'] = 'idle', lastError: string | null = null, ready = false

async function availability(): Promise<SourceStatus['available']> {
  if (Platform.OS !== 'android') return 'unsupported'
  const s = await getSdkStatus()
  if (s === SdkAvailabilityStatus.SDK_AVAILABLE) { if (!ready) ready = await initialize(); return ready ? 'yes' : 'unsupported' }
  // Before Android 14 Health Connect is an app from Google Play
  return s === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED ? 'needs-update' : Number(Platform.Version) < 28 ? 'unsupported' : 'not-installed'
}
/**
 * Whether more than the last 30 days may be read. The library does not report this right. From Android 14 on
 * the system knows it. Before that, Health Connect simply returns nothing older when it was declined.
 */
async function oldData() {
  if (Number(Platform.Version) < 34) return (await db.getKv('oldAsked')) === '1'
  return PermissionsAndroid.check('android.permission.health.READ_HEALTH_DATA_HISTORY' as Parameters<typeof PermissionsAndroid.check>[0]).catch(() => false)
}
async function granted() {
  const g = (await getGrantedPermissions()) as { accessType: string; recordType: string }[], has = (t: string) => g.some(p => p.accessType === 'read' && p.recordType === t)
  return { types: RECORD_TYPES.filter(t => has(t)), history: await oldData(), background: has('BackgroundAccessPermission') }
}
export async function status(): Promise<SourceStatus> {
  const available = await availability(), g = available === 'yes' ? await granted() : { types: [] as RecordType[], history: false, background: false }, last = await db.latest(), at = await db.getKv('lastSync')
  return {
    kind: 'health-connect', available, sync: state, lastSync: at ? Number(at) : null, error: lastError, history: g.history, background: g.background, hrv: 'rmssd',
    types: RECORD_TYPES.map(type => { const l = last.find(x => x.type === type), on = g.types.includes(type); return { type, granted: on, lastAt: on ? l?.at ?? null : null, source: on && l ? appName(l.source) : null } }),
  }
}

/** Opens the system permission screen. Declining is a valid answer: the app simply shows less. */
export async function askFor(types: RecordType[]) {
  if ((await availability()) !== 'yes') throw new Error('Health Connect is not ready on this phone.')
  const ok = async (f: number) => (await getFeatureStatus(f as Parameters<typeof getFeatureStatus>[0]).catch(() => FeatureStatus.UNAVAILABLE)) === FeatureStatus.AVAILABLE
  const skin = await ok(HealthConnectFeature.SKIN_TEMPERATURE), bg = await ok(HealthConnectFeature.READ_HEALTH_DATA_IN_BACKGROUND), old = await ok(HealthConnectFeature.READ_HEALTH_DATA_HISTORY)
  const list: Parameters<typeof requestPermission>[0] = types.filter(t => t !== 'SkinTemperature' || skin).map(recordType => ({ accessType: 'read' as const, recordType }))
  if (bg) list.push({ accessType: 'read', recordType: 'BackgroundAccessPermission' })
  if (old) list.push({ accessType: 'read', recordType: 'ReadHealthDataHistory' })
  await requestPermission(list)
  if (old) await db.setKv('oldAsked', '1')
  await db.setKv('paused', null); emit('status')
  const g = await granted()
  if (!g.types.length) throw new Error('No data type was allowed. If the permission screen did not open, allow access in Health Connect under App permissions.')
  void sync()
}
export const openSettings = () => openHealthConnectSettings()

/* ---------- Sync ---------- */

const busy = (e: unknown) => /rate|quota|limit/i.test(String((e as Error)?.message ?? e))
const pause = (ms: number) => new Promise(r => setTimeout(r, ms))
async function patient<T>(f: () => Promise<T>): Promise<T> { for (let i = 0; ; i++) try { return await f() } catch (e) { if (i >= 3 || !busy(e)) throw e; await pause(1500 * 2 ** i) } }

const touched = (r: Rec, days: Set<number>) => { for (const t of [r.start, r.end]) { const d = dayStartOf(t); days.add(d); if (new Date(t).getHours() >= 15) days.add(addDays(d, 1)) } }

async function store(type: RecordType, raw: unknown[], days: Set<number>) {
  const recs = raw.map(r => mapRecord(type, r)).filter((r): r is Rec => r !== null)
  await db.saveRecords(recs); recs.forEach(r => touched(r, days))
  if (type === 'ExerciseSession') for (const r of raw) await keepRoute(r as Session)
}
async function readWindow(type: RecordType, a: number, b: number, days: Set<number>) {
  let pageToken: string | undefined
  do {
    const p = await patient(() => readRecords(type, { timeRangeFilter: { operator: 'between', startTime: new Date(a).toISOString(), endTime: new Date(b).toISOString() }, pageSize: 1000, pageToken, ascendingOrder: true }))
    await store(type, p.records, days); pageToken = p.pageToken || undefined
  } while (pageToken)
}

/** Replaces everything after `since` with the current state, so deletions are picked up too. */
async function reread(type: RecordType, since: number, days: Set<number>) {
  const old = (await db.recordsBetween(since, Date.now() + HOUR)).filter(r => r.type === type && r.start >= since)
  old.forEach(r => touched(r, days)); await db.removeRecords(old.map(r => r.id)); await readWindow(type, since, Date.now() + HOUR, days)
}

async function applyChanges(types: RecordType[], days: Set<number>) {
  const slot = `token:${[...types].sort().join(',')}`; let token = await db.getKv(slot)
  if (!token) {
    token = (await patient(() => getChanges({ recordTypes: types }))).nextChangesToken
    const last = Number((await db.getKv('lastSync')) ?? 0)
    if (last) for (const t of types) if (await db.getKv(`from:${t}`)) await reread(t, addDays(last, -2), days)
    await db.setKv(slot, token); return
  }
  for (;;) {
    const c = await patient(() => getChanges({ changesToken: token! }))
    if (c.changesTokenExpired) { await db.setKv(slot, null); return applyChanges(types, days) }
    const all = c.upsertionChanges.map(u => u.record as HealthConnectRecordResult), gone = c.deletionChanges.map(d => d.recordId)
    // A changed record may have moved to another day, so its old position counts as touched as well
    for (const r of await db.findRecords([...gone, ...all.flatMap(r => r.metadata?.id ?? [])])) touched(r, days)
    await db.removeRecords(gone)
    for (const t of new Set(all.map(r => r.recordType as RecordType))) await store(t, all.filter(r => r.recordType === t), days)
    token = c.nextChangesToken; await db.setKv(slot, token)
    if (!c.hasMore) return
  }
}

async function history(types: RecordType[], allowOld: boolean, days: Set<number>) {
  let fresh = false
  const now = Date.now(), limit = addDays(now, -(allowOld ? YEAR : MONTH)), pos = new Map<RecordType, number>()
  for (const t of types) pos.set(t, Number((await db.getKv(`from:${t}`)) ?? now + HOUR))
  for (let end = Math.max(...pos.values()); end > limit; end = addDays(end, -WINDOW_DAYS)) {
    const a = Math.max(limit, addDays(end, -WINDOW_DAYS)); let any = false
    for (const t of types) { if (pos.get(t)! <= a) continue; await readWindow(t, a, Math.min(end + HOUR, pos.get(t)!), days); pos.set(t, a); await db.setKv(`from:${t}`, String(a)); any = true }
    if (any) { await compute(days); days.clear(); emit('changed'); fresh = true }
  }
  // Newer days were calculated before the ones they are compared with had arrived
  if (fresh) await recompute()
}

/** Recalculates the given days, oldest first, because each day is compared with the ones before it. */
async function compute(days: Set<number>) {
  const now = Date.now(), maxHr = Number((await db.getKv('maxHr')) ?? 188)
  for (const d of [...days].filter(t => t <= now).sort((a, b) => a - b)) await db.saveFacts(await summarize(d, maxHr, now))
}
async function summarize(d: number, maxHr: number, now: number) {
  const prev = await db.factsBefore(d, 21), { days: [r], routes } = await imports.join([await ownRecords(d)])
  return summarizeDay(r, refOf(prev, maxHr), now, { ...(await db.tracksOf(r.workouts.map(w => w.id))), ...routes })
}
async function ownRecords(d: number): Promise<DayRecords> { const end = addDays(d, 1); return assembleDay(d, end, dateKey(d), await db.recordsBetween(d - 16 * HOUR, end)) }
const dayRecords = async (d: number) => imports.joined(await ownRecords(d))
/** Sessions from files came or went. All readings are on this phone, so their days are calculated again at once. */
export async function imported() { await running; const days = await imports.open(); await compute(new Set(days)); await imports.finished(0); emit('changed') }

async function run() {
  await prepare(); if ((await db.getKv('calc')) === 'rest') { await recompute(); await db.setKv('calc', String(CALC)); emit('changed') }
  if ((await availability()) !== 'yes' || (await db.getKv('paused'))) return
  const g = await granted()
  // Withdrawn permissions take their data with them
  for (const t of RECORD_TYPES) if (!g.types.includes(t) && (await db.getKv(`from:${t}`))) { await db.removeType(t); await db.setKv(`from:${t}`, null); await recompute() }
  if (!g.types.length) return
  state = 'syncing'; lastError = null; emit('status')
  const days = new Set<number>([dayStartOf(Date.now())])
  await applyChanges(g.types, days); await history(g.types, g.history, days); await allRoutes(days); await compute(days)
  await db.keepTracks(new Set((await db.recordsOf('ExerciseSession')).map(r => r.id)))
  await db.setKv('lastSync', String(Date.now()))
}
/** Safe to call at any time. Parallel calls share one run. */
export function sync() {
  return (running ??= run().then(() => { state = 'idle' }, e => { state = 'error'; lastError = busy(e) ? 'Health Connect limits how much can be read at once. The import continues with the next sync.' : `Sync failed: ${e instanceof Error ? e.message : String(e)}` }).finally(() => { running = null; emit('changed') }))
}
/** After an update that changed the formulas: the last days at once, all others with the next sync */
export async function prepare() {
  const c = await db.getKv('calc'); if (c === String(CALC) || c === 'rest') return
  const f = await db.allFacts(); await compute(new Set(f.slice(-8).map(d => d.dayStart))); await db.setKv('calc', f.length > 8 ? 'rest' : String(CALC)); if (f.length) emit('changed')
}
async function recompute() { const f = await db.allFacts(); await compute(new Set(f.map(d => d.dayStart))) }

/* ---------- GPS routes ---------- */

type Session = Awaited<ReturnType<typeof readRecord<'ExerciseSession'>>> & { metadata?: { id?: string } }
async function keepRoute(r: Session) { const id = r.metadata?.id; if (id && r.exerciseRoute?.type === 'DATA') await db.saveTrack(id, makeTrack(routePoints(r.exerciseRoute.route), Date.parse(r.startTime), Date.parse(r.endTime))) }
/** Reads the routes that still wait for consent. Stops at the first one that stays closed: then you have not allowed all of them. */
async function allRoutes(days: Set<number>) {
  const open = (await db.recordsOf('ExerciseSession')).filter(r => (r.data as { route?: string }).route === 'ask'), have = await db.trackIds()
  for (const s of open) {
    if (have.has(s.id)) continue
    const r = (await patient(() => readRecord('ExerciseSession', s.id)).catch(() => null)) as Session | null
    if (r?.exerciseRoute?.type === 'CONSENT_REQUIRED') return
    if (r?.exerciseRoute?.type === 'DATA') { await keepRoute(r); days.add(dayStartOf(s.start)) }
  }
}
/** `ask` opens the dialog of Health Connect, which offers this route or all routes. */
export async function track(_: string, id: string, ask: boolean): Promise<Track | null> {
  const own = (await imports.trackOf(id)) ?? (await db.tracksOf([id]))[id]; if (own || !ask) return own ?? null
  const [s] = await db.findRecords([id]); if (!s) return null
  const l = await requestExerciseRoute(id).catch(e => { throw /denied/i.test(String(e?.message ?? e)) ? new Error('You did not allow this route.') : e })
  const k = makeTrack(routePoints(l), s.start, s.end); await db.saveTrack(id, k)
  const days = new Set([dayStartOf(s.start)]); await compute(days); emit('changed')
  void (async () => { days.clear(); await running; await allRoutes(days); if (days.size) { await compute(days); emit('changed') } })().catch(() => {})
  if (!k) throw new Error('This session has too few GPS points for a route.')
  return k
}

/* ---------- Read access for the UI ---------- */

export async function facts(): Promise<DayFacts[]> {
  const list = await db.allFacts(), out: DayFacts[] = []
  if (!list.length || (!(await db.firstRecordAt()) && !list.some(f => f.workouts.length))) return []
  const now = Date.now(), by = new Map(list.map(f => [f.dayStart, f])), blank = (t: number) => summarizeDay(emptyDay(t), { rhr: null, hrv: null, maxHr: 188 }, now)
  for (let t = list[0].dayStart; t <= now; t = addDays(t, 1)) out.push(by.get(t) ?? blank(t))
  return out
}
export const stored = (date: string) => records(date)
export async function records(date: string) { const [y, m, d] = date.split('-').map(Number); return dayRecords(new Date(y, m - 1, d).getTime()) }
export async function setMaxHr(v: number) { await db.setKv('maxHr', String(Math.round(v))); await recompute(); emit('changed') }
export async function wipe() { await running; await db.wipe(); await db.setKv('paused', '1'); state = 'idle'; lastError = null; emit('changed') }
export async function exportAll(journal: JournalDay[]) {
  const f = await facts(), days: DayRecords[] = []
  for (const d of f) days.push(await dayRecords(d.dayStart))
  return writeExport({ maxHr: Number((await db.getKv('maxHr')) ?? 188), hrv: 'rmssd', days, tracks: { ...(await db.routesIn(days)), ...imports.present((await imports.join(days)).routes) }, journal })
}
export async function resume() { await db.setKv('paused', null) }
