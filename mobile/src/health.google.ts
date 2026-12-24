/**
 * Google Health as a source on iPhone, for Fitbit, Pixel Watch and whatever else is in the Google
 * Health app. It needs no right from Apple, so it also works in a sideloaded copy.
 *
 * Data comes over the internet. The calculated days are stored for good, complete readings for the
 * last 30 days, older nights are fetched when you open them. GPS routes are fetched once and kept.
 * The first import starts with what you want to see: a year of nightly values in one request, then the
 * last three days, then the rest backwards.
 */
import { addDays, CALC, dateKey, dayStartOf, emptyDay, HOUR, makeTrack, mean, nums, RECORD_TYPES, summarizeDay, usualStill, writeExport, type DayFacts, type DayRecords, type JournalDay, type RecordType, type SourceStatus, type Track } from '@core'
import * as db from './db'
import { addDaily, assembleGoogleDay, emptyGoogle, NAME, parseTcx, SCOPE_OF, SCOPES, type DailyMap, type GoogleRange, type Point } from './google'
import { cancel, Cancelled, NotAllowed, points, Refused, session, SignInExpired, tcx, windows } from './googleclient'

const YEAR = 365, FIRST = 3, WINDOW = 14, KEEP = 30, MAX_HR = 188
type Listener = (what: 'status' | 'changed') => void
const listeners = new Set<Listener>()
const emit = (w: 'status' | 'changed') => listeners.forEach(f => f(w))
export const onChange = (f: Listener) => { listeners.add(f); return () => { listeners.delete(f) } }
let running: Promise<void> | null = null, state: SourceStatus['sync'] = 'idle', lastError: string | null = null, progress: SourceStatus['progress'] = null
type Seen = Partial<Record<RecordType, number>>

export async function status(): Promise<SourceStatus> {
  const s = await session(), at = await db.getKv('lastSync'), seen = JSON.parse((await db.getKv('seen')) ?? '{}') as Seen
  return {
    kind: 'google-health', available: 'yes', sync: state, lastSync: at ? Number(at) : null, error: lastError, history: true, background: false, hrv: 'rmssd', progress,
    types: RECORD_TYPES.map(type => { const scope = SCOPE_OF[type], granted = !!s && !!scope && s.scopes.includes(scope); return { type, granted, lastAt: granted ? seen[type] ?? null : null, source: granted && seen[type] ? NAME : null } }),
  }
}

/* ---------- Reading ---------- */

/** A type that is refused for this account must not stop the others. If all are refused, the reason is shown. */
let answered = 0, refused = ''
const optional = async <T>(f: () => Promise<T[]>): Promise<T[]> => { try { const r = await f(); answered++; return r } catch (e) { if (!(e instanceof NotAllowed) || /not enabled/.test(e.message)) throw e; refused = e.message; return [] } }
const iso = (t: number) => new Date(t).toISOString()
async function read(scopes: string[], a: number, b: number): Promise<GoogleRange> {
  const r = emptyGoogle(), has = (s: string) => scopes.includes(s)
  if (has(SCOPES.sleep)) r.sleep = await optional(() => points('sleep', 'interval.end_time', iso(a), iso(b), 25))
  if (has(SCOPES.metrics)) [r.hr, r.hrv, r.weight, r.body] = await Promise.all([optional(() => windows('heart-rate', a, b, 60, 14)), optional(() => points('heart-rate-variability', 'sample_time.physical_time', iso(a), iso(b))), optional(() => points('weight', 'sample_time.physical_time', iso(a), iso(b))), optional(() => points('core-body-temperature', 'sample_time.physical_time', iso(a), iso(b)))])
  if (has(SCOPES.activity)) [r.steps, r.distance, r.active, r.total, r.exercise] = await Promise.all([optional(() => windows('steps', a, b, 300, 90)), optional(() => windows('distance', a, b, 300, 90)), optional(() => windows('active-energy-burned', a, b, 300, 90)), optional(() => windows('total-calories', a, b, 300, 14)), optional(() => points('exercise', 'interval.civil_start_time', dateKey(a), dateKey(addDays(b, 1)), 25))])
  return r
}
/** Daily values are small, so they are kept as one table and refreshed from `a` on. */
async function daily(scopes: string[], a: number, b: number): Promise<DailyMap> {
  const map = JSON.parse((await db.getKv('daily')) ?? '{}') as DailyMap
  if (!scopes.includes(SCOPES.metrics)) return map
  for (const k of Object.keys(map)) if (k >= dateKey(a) && k < dateKey(b)) delete map[k]
  const all = await Promise.all(['daily-resting-heart-rate', 'daily-heart-rate-variability', 'daily-respiratory-rate', 'daily-oxygen-saturation', 'daily-sleep-temperature-derivations'].map(t => optional(() => points(t, 'date', dateKey(a), dateKey(b)))))
  all.forEach(l => addDaily(map, l)); await db.setKv('daily', JSON.stringify(map))
  return map
}

/** Fetches the routes that are not stored yet, four at a time. A refusal costs one route, a lost connection ends the sync. */
const gps = (p: Point) => !!p.exercise?.exerciseMetadata?.hasGps && !!p.dataPointName
async function routes(todo: Point[], have: Record<string, Track | null>) {
  const one = async (p: Point) => {
    const s = p.exercise!.interval!, a = Date.parse(s.startTime!), b = Date.parse(s.endTime!)
    try { const k = makeTrack(parseTcx(await tcx(p.dataPointName!)), a, b); if (k || Date.now() - b > 48 * HOUR) await db.saveTrack(p.dataPointName!, k); have[p.dataPointName!] = k } catch (e) { if (!(e instanceof Refused)) throw e }
  }
  for (let i = 0; i < todo.length; i += 4) await Promise.all(todo.slice(i, i + 4).map(one))
}

/* ---------- Sync ---------- */

const maxHr = async () => Number((await db.getKv('maxHr')) ?? MAX_HR)
/** Calculates days from their readings and stores them, oldest first, because each is measured against the ones before it */
async function calculate(recs: DayRecords[], map: DailyMap, have: Record<string, Track | null>, now: number) {
  if (!recs.length) return
  const top = await maxHr(), around = await db.factsBetween(addDays(recs[0].dayStart, -45), addDays(recs[recs.length - 1].dayStart, 45)), out: DayFacts[] = []
  const still = new Map(around.flatMap((f): [number, number][] => (f.v === CALC && f.stress?.still ? [[f.dayStart, f.stress.still]] : [])))
  for (const rec of recs) {
    const before = Array.from({ length: 21 }, (_, i) => map[dateKey(addDays(rec.dayStart, -i - 1))])
    const f = summarizeDay(rec, { rhr: mean(nums(before.map(x => x?.rhr))), hrv: mean(nums(before.map(x => x?.hrv))), still: usualStill(rec.dayStart, still), maxHr: top }, now, have)
    if (f.stress?.still) still.set(f.dayStart, f.stress.still)
    // Leaves the app a moment to answer touches in between
    if (out.push(f) % 4 === 0) await new Promise(r => setTimeout(r))
  }
  await db.saveFacts(...out)
}
/** The last 30 days again, from the readings on this phone and without the internet. Tells where they begin. */
async function again(): Promise<number | null> {
  const recs = (await Promise.all((await db.rawDates()).map(db.loadRaw))).filter(r => r !== null)
  await calculate(recs, JSON.parse((await db.getKv('daily')) ?? '{}'), await db.tracksOf(recs.flatMap(r => r.workouts.map(w => w.id))), Date.now())
  return recs[0]?.dayStart ?? null
}
let preparing: Promise<void> | null = null
/**
 * After an update that changed the formulas, or a new maximum heart rate: what is on this phone is calculated
 * again at once. Older days are read from Google again by the next sync, newest first.
 */
export function prepare(): Promise<void> {
  return (preparing ??= (async () => {
    if ((await db.getKv('calc')) === String(CALC)) return
    const first = await again(), from = await db.getKv('from')
    if (from && first) await db.setKv('from', String(Math.max(Number(from), first))); else await db.setKv('from', null)
    await db.setKv('calc', String(CALC)); if (first) emit('changed')
  })().finally(() => { preparing = null }))
}
/** Reads some days and stores them. They are on screen before their routes are fetched, which takes longer. */
async function compute(scopes: string[], nights: DailyMap | Promise<DailyMap>, a: number, b: number) {
  const now = Date.now(), [map, r] = await Promise.all([nights, read(scopes, a - 16 * HOUR, Math.min(b, Math.floor(now / 60_000) * 60_000))]); if (!answered && refused) throw new Error(refused)
  const seen = JSON.parse((await db.getKv('seen')) ?? '{}') as Seen, recent = addDays(now, -KEEP), out = r.exercise.filter(p => gps(p) && Date.parse(p.exercise!.interval!.startTime!) >= a && Date.parse(p.exercise!.interval!.startTime!) < b), have = await db.tracksOf(out.map(p => p.dataPointName!)), todo = scopes.includes(SCOPES.location) ? out.filter(p => !(p.dataPointName! in have)) : []
  const save = async (only?: Set<string>) => {
    const recs: DayRecords[] = []
    for (let d = a; d < b && d <= now; d = addDays(d, 1)) {
      const rec = assembleGoogleDay(d, addDays(d, 1), dateKey(d), r, map); if (only && !rec.workouts.some(w => only.has(w.id))) continue
      recs.push(rec); if (!only) { if (d >= recent) await db.saveRaw(rec.date, rec); note(seen, rec) }
    }
    await calculate(recs, map, have, now)
  }
  await save(); await db.setKv('seen', JSON.stringify(seen))
  if (todo.length) { emit('changed'); await routes(todo, have); await save(new Set(todo.map(p => p.dataPointName!))) }
}
/** Nightly values of a whole year come in one answer and already give recovery. Days that are stored with more stay as they are. */
async function outline(map: DailyMap, a: number, now: number) {
  const have = new Set((await db.allFacts()).map(f => f.date)), top = await maxHr(), none = emptyGoogle(), facts: DayFacts[] = []
  for (let d = a; d <= now; d = addDays(d, 1)) { const k = dateKey(d); if (map[k] && !have.has(k)) facts.push(summarizeDay(assembleGoogleDay(d, addDays(d, 1), k, none, map), { rhr: null, hrv: null, maxHr: top }, now)) }
  await db.saveFacts(...facts)
}
function note(seen: Seen, r: DayRecords) {
  const put = (t: RecordType, at: number | undefined) => { if (at !== undefined && at > (seen[t] ?? 0)) seen[t] = at }, end = <T,>(l: T[]) => l[l.length - 1], n = r.nightly, wake = end(r.sleep)?.end ?? r.dayStart
  put('SleepSession', end(r.sleep)?.end); put('HeartRate', end(r.hr)?.t); put('RestingHeartRate', end(r.rhr)?.t); put('HeartRateVariabilityRmssd', end(r.hrv)?.t ?? (n?.hrv != null ? wake : undefined)); put('RespiratoryRate', n?.rr != null ? wake : undefined); put('OxygenSaturation', n?.spo2 != null ? wake : undefined)
  put('Steps', end(r.steps)?.end); put('Distance', end(r.distanceKm)?.end); put('ActiveCaloriesBurned', end(r.activeKcal)?.end); put('TotalCaloriesBurned', end(r.totalKcal)?.end); put('ExerciseSession', end(r.workouts)?.end); put('SkinTemperature', end(r.skinTempDelta)?.t); put('BodyTemperature', end(r.bodyTemp)?.t); put('Weight', end(r.weight)?.t)
}
async function run() {
  await prepare(); if (await db.getKv('paused')) return
  const s = await session(); if (!s) return
  if (!s.refresh) throw new SignInExpired()
  state = 'syncing'; lastError = null; answered = 0; refused = ''; emit('status')
  const now = Date.now(), today = dayStartOf(now), end = addDays(today, 1), limit = addDays(today, -YEAR), from = await db.getKv('from')
  if (from) {
    // Trackers deliver late when they were not near the phone
    const age = async (k: string) => (today - Number((await db.getKv(k)) ?? 0)) / 86_400_000, back = (await age('week')) >= 7 ? 28 : (await age('day')) >= 1 ? 7 : 1, a = Math.max(addDays(today, -back), Math.min(Number(from), today))
    await compute(s.scopes, daily(s.scopes, a, end), a, end)
    if (back >= 7) { await db.setKv('day', String(today)); await db.keepTracks(new Set((await db.allFacts()).flatMap(f => f.workouts.map(w => w.id)))) }
    if (back === 28) await db.setKv('week', String(today))
    emit('changed')
  }
  if (!from || Number(from) > limit) {
    const map = await daily(s.scopes, addDays(limit, -21), end), done = (b: number) => Math.round((end - b) / 86_400_000)
    if (!from) { await outline(map, limit, now); emit('changed') }
    // The last three days first, then two weeks at a time
    for (let b = from ? Number(from) : end, n = from ? WINDOW : FIRST; b > limit; n = WINDOW) {
      const a = Math.max(limit, addDays(b, -n)); progress = { done: done(b), total: YEAR }
      await compute(s.scopes, map, a, b); await db.setKv('from', String(a)); b = a; progress = { done: done(b), total: YEAR }; emit('changed')
    }
    if (!from) { await db.setKv('day', String(today)); await db.setKv('week', String(today)) }
    // The newest days came first, before Kontur knew what is usual for you
    await again()
  }
  await db.pruneRaw(dateKey(addDays(today, -KEEP))); await db.setKv('lastSync', String(Date.now()))
}
const lost = (e: unknown) => /network request failed|network connection was lost|failed to fetch|offline/i.test(e instanceof Error ? e.message : String(e))
/** A request that was cut off while the app was asleep deserves a second try before anyone hears of it */
const twice = () => run().catch(async e => { if (!lost(e)) throw e; await new Promise(r => setTimeout(r, 700)); return run() })
/** Safe to call at any time. Parallel calls share one run. Without internet the stored days stay usable. */
export function sync(): Promise<void> {
  return (running ??= twice().then(() => { state = 'idle' }, e => { if (e instanceof Cancelled) { state = 'idle'; return } const m = e instanceof Error ? e.message : String(e), off = lost(e); state = 'error'; lastError = e instanceof SignInExpired ? m : off ? 'No internet connection. You see the days that are already stored.' : `Sync failed: ${m}` }).finally(() => { running = null; progress = null; emit('changed') }))
}
/** Ends a running sync and waits until it has stopped */
export async function halt() { cancel(); await running }

/* ---------- Read access for the UI ---------- */

export async function facts(): Promise<DayFacts[]> {
  const list = await db.allFacts(), first = list.find(f => f.sleep || f.hrLast || f.steps !== null || f.rhr !== null || f.hrv !== null || f.weight !== null); if (!first) return []
  const now = Date.now(), by = new Map(list.map(f => [f.dayStart, f])), out: DayFacts[] = []
  for (let t = first.dayStart; t <= now; t = addDays(t, 1)) out.push(by.get(t) ?? summarizeDay(emptyDay(t), { rhr: null, hrv: null, maxHr: MAX_HR }, now))
  return out
}
/** Readings that are already on this phone */
export const stored = (date: string) => db.loadRaw(date)
export async function records(date: string): Promise<DayRecords> {
  const kept = await db.loadRaw(date); if (kept) return kept
  const s = await session(), [y, m, d] = date.split('-').map(Number), a = new Date(y, m - 1, d).getTime(), b = addDays(a, 1)
  return s?.refresh ? assembleGoogleDay(a, b, date, await read(s.scopes, a - 16 * HOUR, Math.min(b, Math.floor(Date.now() / 60_000) * 60_000)), JSON.parse((await db.getKv('daily')) ?? '{}')) : emptyDay(a)
}
export async function track(_: string, id: string) { return (await db.tracksOf([id]))[id] ?? null }
export async function setMaxHr(v: number) { await db.setKv('maxHr', String(Math.round(v))); await halt(); await db.setKv('calc', null); void sync() }
export async function resume() { await db.setKv('paused', null) }
export async function wipe() { await halt(); await db.wipe(); await db.setKv('backend', 'google'); await db.setKv('paused', '1'); state = 'idle'; lastError = null; emit('changed') }
export async function exportAll(journal: JournalDay[]) {
  const list = await facts(), s = await session(), map = JSON.parse((await db.getKv('daily')) ?? '{}') as DailyMap, days: DayRecords[] = []
  if (!s?.refresh) throw new SignInExpired()
  for (let i = 0; i < list.length; i += WINDOW) { const p = list.slice(i, i + WINDOW), z = addDays(p[p.length - 1].dayStart, 1), r = await read(s.scopes, p[0].dayStart - 16 * HOUR, Math.min(z, Math.floor(Date.now() / 60_000) * 60_000)); for (const f of p) days.push(assembleGoogleDay(f.dayStart, addDays(f.dayStart, 1), f.date, r, map)) }
  return writeExport({ maxHr: Number((await db.getKv('maxHr')) ?? MAX_HR), hrv: 'rmssd', days, tracks: await db.routesIn(days), journal })
}
export const reset = () => { state = 'idle'; lastError = null }
export const announce = () => emit('changed')
