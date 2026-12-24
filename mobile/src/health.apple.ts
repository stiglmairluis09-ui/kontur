/**
 * Apple Health client and sync. One of the two sources on iPhone, chosen in health.ios.ts.
 *
 * Apple Health keeps the full history on the phone and answers quickly, so nothing is copied:
 * raw readings are fetched when a screen needs them, and only the calculated days are stored.
 *
 *  - Every sync reads today and yesterday again, once a day the last two weeks, once a week the
 *    last 90 days. That catches watches that deliver late, corrections and deletions.
 *  - The first import reads one year in 30-day windows, newest first, and continues where it stopped.
 *  - GPS routes are read once per session and kept as a few hundred points.
 *  - Apple Health is locked together with the phone. A sync that hits the lock ends quietly.
 */
import { addDays, CALC, dateKey, dayStartOf, emptyDay, HOUR, makeTrack, RECORD_TYPES, refOf, summarizeDay, writeExport, type DayFacts, type DayRecords, type JournalDay, type RecordType, type SourceStatus } from '@core'
import { AuthorizationRequestStatus, clearBackgroundTypes, configureBackgroundTypes, getRequestStatusForAuthorization, isHealthDataAvailable, isObjectTypeAvailable, isProtectedDataAvailable, queryCategorySamples, queryQuantitySamples, queryStatisticsCollectionForQuantity, queryWorkoutSamples, requestAuthorization, subscribeToChanges, UpdateFrequency, type ObjectTypeIdentifier } from '@kingstinct/react-native-healthkit'
import { Linking } from 'react-native'
import { appleRoute, assembleAppleDay, emptyRange, type AppleRange, type AppleWorkout, type Pt, type Seg } from './apple'
import * as db from './db'
import * as imports from './imports'

const YEAR = 365, WINDOW = 30, REF = 21, MAX_HR = 188, ROUTE = 'HKWorkoutRouteTypeIdentifier'
const IDS = {
  SleepSession: ['HKCategoryTypeIdentifierSleepAnalysis'], HeartRate: ['HKQuantityTypeIdentifierHeartRate'], RestingHeartRate: ['HKQuantityTypeIdentifierRestingHeartRate'],
  HeartRateVariabilityRmssd: ['HKQuantityTypeIdentifierHeartRateVariabilitySDNN'], RespiratoryRate: ['HKQuantityTypeIdentifierRespiratoryRate'], Steps: ['HKQuantityTypeIdentifierStepCount'],
  Distance: ['HKQuantityTypeIdentifierDistanceWalkingRunning', 'HKQuantityTypeIdentifierDistanceCycling'], ActiveCaloriesBurned: ['HKQuantityTypeIdentifierActiveEnergyBurned'],
  TotalCaloriesBurned: ['HKQuantityTypeIdentifierBasalEnergyBurned', 'HKQuantityTypeIdentifierActiveEnergyBurned'], ExerciseSession: ['HKWorkoutTypeIdentifier', ROUTE], OxygenSaturation: ['HKQuantityTypeIdentifierOxygenSaturation'],
  BodyTemperature: ['HKQuantityTypeIdentifierBodyTemperature'], SkinTemperature: ['HKQuantityTypeIdentifierAppleSleepingWristTemperature'],
  BloodPressure: ['HKQuantityTypeIdentifierBloodPressureSystolic', 'HKQuantityTypeIdentifierBloodPressureDiastolic'], Weight: ['HKQuantityTypeIdentifierBodyMass'],
} as const satisfies Record<RecordType, readonly ObjectTypeIdentifier[]>
type Id = (typeof IDS)[RecordType][number]
type QuantityId = Extract<Id, `HKQuantity${string}`>

type Listener = (what: 'status' | 'changed') => void
const listeners = new Set<Listener>()
const emit = (w: 'status' | 'changed') => listeners.forEach(f => f(w))
export const onChange = (f: Listener) => { listeners.add(f); return () => { listeners.delete(f) } }
let running: Promise<void> | null = null, state: SourceStatus['sync'] = 'idle', lastError: string | null = null, stop: (() => void) | null = null, timer: ReturnType<typeof setTimeout> | undefined

/* ---------- Permissions ---------- */

const identifiers = (types: readonly RecordType[]): Id[] => [...new Set(types.flatMap(t => IDS[t] as readonly Id[]))].filter(i => isObjectTypeAvailable(i))
/**
 * Types the system sheet has already been shown for. Reading any other type would raise an error.
 * Apple deliberately does not reveal what was allowed on that sheet.
 */
async function asked(): Promise<RecordType[]> {
  if (!isHealthDataAvailable()) return []
  const want: RecordType[] = JSON.parse((await db.getKv('asked')) ?? '[]')
  if (!want.length) return []
  const s = await getRequestStatusForAuthorization({ toRead: identifiers(want) })
  return s === AuthorizationRequestStatus.unnecessary ? want : []
}
/** Shows the system sheet. Changes nothing in Kontur when it fails. */
export async function authorize(all: RecordType[]) {
  if (!isHealthDataAvailable()) throw new Error('Apple Health is not available on this device.')
  try { await requestAuthorization({ toRead: identifiers(all) }) } catch (e) {
    // Sideloading tools sign the app again without this right
    if (/entitlement/i.test(String((e as Error)?.message ?? e))) throw new Error('This copy of Kontur was installed without access to Apple Health, which is usual after sideloading. Choose Google Health instead, or install Kontur through Xcode.')
    throw e
  }
}
export async function askFor(types: RecordType[]) {
  const all = [...new Set([...(JSON.parse((await db.getKv('asked')) ?? '[]') as RecordType[]), ...types])]
  await authorize(all)
  await db.setKv('asked', JSON.stringify(all)); await db.setKv('paused', null)
  // New types change every stored day
  await db.setKv('from', null); emit('status')
  void sync(); void background()
}
export const openHealthApp = () => { void Linking.openURL('x-apple-health://').catch(() => Linking.openSettings()) }

export async function status(): Promise<SourceStatus> {
  const on = await asked(), at = await db.getKv('lastSync'), seen = JSON.parse((await db.getKv('seen')) ?? '{}') as Partial<Record<RecordType, { at: number; source: string }>>
  return {
    kind: 'apple-health', available: isHealthDataAvailable() ? 'yes' : 'unsupported', sync: state, lastSync: at ? Number(at) : null, error: lastError, history: true, background: (await db.getKv('background')) === '1', hrv: 'sdnn', grantsHidden: true,
    types: RECORD_TYPES.map(type => { const granted = on.includes(type), l = granted ? seen[type] : undefined; return { type, granted, lastAt: l?.at ?? null, source: l?.source ?? null } }),
  }
}

/* ---------- Reading ---------- */

async function points(id: QuantityId, unit: string, on: Set<Id>, a: number, b: number): Promise<Pt[]> {
  if (!on.has(id)) return []
  const l = await queryQuantitySamples(id, { limit: 0, ascending: true, unit: unit as never, filter: { date: { startDate: new Date(a), endDate: new Date(b) } } })
  return l.map(s => ({ t: s.startDate.getTime(), v: s.quantity, source: s.sourceRevision.source.name }))
}
/** Five-minute sums. Apple Health merges phone and watch itself here, by the order you set in the Health app. */
async function sums(id: QuantityId, unit: string, on: Set<Id>, a: number, b: number) {
  if (!on.has(id)) return []
  const l = await queryStatisticsCollectionForQuantity(id, ['cumulativeSum'], new Date(dayStartOf(a)), { minute: 5 }, { unit: unit as never, filter: { date: { startDate: new Date(a), endDate: new Date(b) } } })
  return l.flatMap(s => (s.sumQuantity && s.sumQuantity.quantity > 0 && s.startDate && s.endDate ? [{ start: s.startDate.getTime(), end: s.endDate.getTime(), v: s.sumQuantity.quantity }] : []))
}
/** `routes`: from when on GPS routes are looked up as well */
async function read(on: Set<Id>, a: number, b: number, routes = Infinity): Promise<AppleRange> {
  const r = emptyRange(), date = { startDate: new Date(a), endDate: new Date(b) }
  const load = async () => {
    r.sleep = on.has('HKCategoryTypeIdentifierSleepAnalysis') ? (await queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', { limit: 0, ascending: true, filter: { date } })).map(s => ({ start: s.startDate.getTime(), end: s.endDate.getTime(), value: Number(s.value), source: s.sourceRevision.source.name })) : []
    const stored = await db.trackIds()
    if (on.has('HKWorkoutTypeIdentifier')) for (const p of await queryWorkoutSamples({ limit: 0, ascending: true, filter: { date } })) {
      const w = p.toJSON(), up = w.metadata?.HKElevationAscended as { unit: string; quantity: number } | undefined
      const o: AppleWorkout = { id: w.uuid, type: w.workoutActivityType, start: w.startDate.getTime(), end: w.endDate.getTime(), source: w.sourceRevision.source.name, kcal: w.totalEnergyBurned ? inUnit(w.totalEnergyBurned, { kcal: 1, Cal: 1, kJ: 1 / 4.184, cal: 0.001 }) : null, km: w.totalDistance ? inUnit(w.totalDistance, { meters: 0.001, m: 0.001, km: 1, mi: 1.609344, yd: 0.0009144 }) : null, sec: w.duration ? inUnit(w.duration, { s: 1, min: 60 }) : null, up: up?.unit ? inUnit(up, { m: 1, cm: 0.01, km: 1000, ft: 0.3048 }) : null, indoor: w.metadata?.HKIndoorWorkout === true }
      r.workouts.push(o)
      try { if (on.has(ROUTE) && o.start >= routes && !o.indoor) await keepRoute(p, o, stored) } finally { p.dispose() }
    }
  }
  const q = (id: QuantityId, unit: string) => points(id, unit, on, a, b), s = (id: QuantityId, unit: string) => sums(id, unit, on, a, b)
  ;[r.hr, r.hrv, r.rr, r.spo2, r.rhr, r.bodyTemp, r.weight, r.systolic, r.diastolic] = await Promise.all([q('HKQuantityTypeIdentifierHeartRate', 'count/min'), q('HKQuantityTypeIdentifierHeartRateVariabilitySDNN', 'ms'), q('HKQuantityTypeIdentifierRespiratoryRate', 'count/min'), q('HKQuantityTypeIdentifierOxygenSaturation', '%'), q('HKQuantityTypeIdentifierRestingHeartRate', 'count/min'), q('HKQuantityTypeIdentifierBodyTemperature', 'degC'), q('HKQuantityTypeIdentifierBodyMass', 'kg'), q('HKQuantityTypeIdentifierBloodPressureSystolic', 'mmHg'), q('HKQuantityTypeIdentifierBloodPressureDiastolic', 'mmHg')])
  ;[r.steps, r.walk, r.cycle, r.active, r.basal] = await Promise.all([s('HKQuantityTypeIdentifierStepCount', 'count'), s('HKQuantityTypeIdentifierDistanceWalkingRunning', 'km'), s('HKQuantityTypeIdentifierDistanceCycling', 'km'), s('HKQuantityTypeIdentifierActiveEnergyBurned', 'kcal'), s('HKQuantityTypeIdentifierBasalEnergyBurned', 'kcal')])
  await load()
  return r
}
/** Watches save the route a moment after the session, so "no route" counts only two days later. */
async function keepRoute(p: Awaited<ReturnType<typeof queryWorkoutSamples>>[number], w: AppleWorkout, seen: Set<string>) {
  if (seen.has(w.id)) return
  const l = await p.getWorkoutRoutes().catch(e => { if (locked(e)) throw e; return null }); if (!l) return
  const k = makeTrack(appleRoute(l.flatMap(r => [...r.locations])), w.start, w.end)
  if (k || Date.now() - w.end > 48 * HOUR) await db.saveTrack(w.id, k)
}
/** The library names units as text. An unknown unit gives no value instead of a wrong one. */
export const inUnit = (q: { unit: string; quantity: number }, f: Record<string, number>) => (f[q.unit] === undefined ? null : q.quantity * f[q.unit])
/** Wrist temperature is one value a night, so the year fits into one query. */
async function wristYear(on: Set<Id>): Promise<Seg[]> {
  const id = 'HKQuantityTypeIdentifierAppleSleepingWristTemperature'; if (!on.has(id)) return []
  const l = await queryQuantitySamples(id, { limit: 0, ascending: true, unit: 'degC', filter: { date: { startDate: new Date(addDays(Date.now(), -YEAR - 60)), endDate: new Date(Date.now() + HOUR) } } })
  return l.map(s => ({ start: s.startDate.getTime(), end: s.endDate.getTime(), value: s.quantity, source: s.sourceRevision.source.name }))
}

/* ---------- Sync ---------- */

/**
 * Calculates and stores the days from `a` to before `b`. It reads three weeks more in front, because
 * every day is compared with the ones before it.
 */
async function compute(on: Set<Id>, wrist: Seg[], a: number, b: number) {
  const rev = imports.revision(), now = Date.now(), maxHr = Number((await db.getKv('maxHr')) ?? MAX_HR), lead = addDays(a, -REF), r = await read(on, lead - 16 * HOUR, Math.min(b, now + HOUR), a), tracks = await db.tracksOf(r.workouts.filter(w => w.start >= a).map(w => w.id))
  const done: DayFacts[] = [], seen = JSON.parse((await db.getKv('seen')) ?? '{}') as Partial<Record<RecordType, { at: number; source: string }>>
  const recs: DayRecords[] = []; for (let d = lead; d < b && d <= now; d = addDays(d, 1)) recs.push(assembleAppleDay(d, addDays(d, 1), dateKey(d), r, wrist))
  const { days, routes } = await imports.join(recs)
  for (const [i, rec] of days.entries()) {
    const f = summarizeDay(rec, refOf(done, maxHr), now, { ...tracks, ...routes })
    done.push(f); if (rec.dayStart >= a) { await db.saveFacts(f); note(seen, recs[i]) }
  }
  await db.setKv('seen', JSON.stringify(seen)); if (rev === imports.revision()) await imports.finished(a, b)
}
function note(seen: Partial<Record<RecordType, { at: number; source: string }>>, r: DayRecords) {
  const put = (t: RecordType, at: number | undefined) => { if (at !== undefined && at > (seen[t]?.at ?? 0)) seen[t] = { at, source: r.sources[t] ?? 'Apple Health' } }
  const end = <T,>(l: T[]) => l[l.length - 1]
  put('SleepSession', end(r.sleep)?.end); put('HeartRate', end(r.hr)?.t); put('RestingHeartRate', end(r.rhr)?.t); put('HeartRateVariabilityRmssd', end(r.hrv)?.t); put('RespiratoryRate', end(r.rr)?.t); put('Steps', end(r.steps)?.end); put('Distance', end(r.distanceKm)?.end); put('ActiveCaloriesBurned', end(r.activeKcal)?.end); put('TotalCaloriesBurned', end(r.totalKcal)?.end)
  put('ExerciseSession', end(r.workouts)?.end); put('OxygenSaturation', end(r.spo2)?.t); put('BodyTemperature', end(r.bodyTemp)?.t); put('SkinTemperature', end(r.skinTempDelta)?.t); put('BloodPressure', end(r.bloodPressure)?.t); put('Weight', end(r.weight)?.t)
}

/** After an update that changed the formulas, all days are read and calculated again, newest first */
export async function prepare() { if ((await db.getKv('calc')) === String(CALC)) return; await db.setKv('from', null); await db.setKv('calc', String(CALC)) }

async function run() {
  await prepare(); if (await db.getKv('paused')) return
  const types = await asked(); if (!types.length || !isProtectedDataAvailable()) return
  state = 'syncing'; lastError = null; emit('status')
  const on = new Set(identifiers(types)), today = dayStartOf(Date.now()), end = addDays(today, 1), wrist = await wristYear(on), limit = addDays(today, -YEAR), from = await db.getKv('from')
  if (from) {
    const age = async (k: string) => (today - Number((await db.getKv(k)) ?? 0)) / 86_400_000
    const back = (await age('week')) >= 7 ? 90 : (await age('day')) >= 1 ? 14 : 1
    await compute(on, wrist, Math.max(addDays(today, -back), Math.min(Number(from), today)), end)
    if (back >= 14) { await db.setKv('day', String(today)); await db.keepTracks(new Set((await db.allFacts()).flatMap(f => f.workouts.flatMap(w => [w.id, w.also ?? w.id])))) }
    if (back === 90) await db.setKv('week', String(today))
    emit('changed')
  }
  for (let b = from ? Number(from) : end; b > limit; ) {
    const a = Math.max(limit, addDays(b, -WINDOW)); await compute(on, wrist, a, b); await db.setKv('from', String(a)); b = a; emit('changed')
  }
  if (!from) { await db.setKv('day', String(today)); await db.setKv('week', String(today)) }
  for (let l = (await imports.open()).filter(d => d >= limit && d < end); l.length; ) { const b = addDays(l[0], 1), a = Math.max(limit, addDays(b, -WINDOW)); await compute(on, wrist, a, b); l = l.filter(d => d < a); emit('changed') }
  await db.setKv('lastSync', String(Date.now())); watch(on)
}
const locked = (e: unknown) => /protected|inaccessible|locked/i.test(String((e as Error)?.message ?? e))
/** Safe to call at any time. Parallel calls share one run. */
export function sync(): Promise<void> {
  return (running ??= run().then(() => { state = 'idle' }, e => { if (locked(e)) { state = 'idle'; return } state = 'error'; lastError = `Sync failed: ${e instanceof Error ? e.message : String(e)}` }).finally(() => { running = null; emit('changed') }))
}
/** While the app is open, new readings start a sync a few seconds after they arrive. */
function watch(on: Set<Id>) {
  if (stop) return
  const ids = (['HKCategoryTypeIdentifierSleepAnalysis', 'HKQuantityTypeIdentifierHeartRate', 'HKQuantityTypeIdentifierStepCount', 'HKWorkoutTypeIdentifier', ROUTE] as const).filter(i => on.has(i))
  const subs = ids.map(i => subscribeToChanges(i, () => { clearTimeout(timer); timer = setTimeout(() => void sync(), 8000) }))
  stop = () => { subs.forEach(s => s.remove()); clearTimeout(timer); stop = null }
}
/** iOS wakes the app when these change, at most once an hour. */
export async function background() {
  const types = await asked(), ids = identifiers(types).filter(i => i === 'HKCategoryTypeIdentifierSleepAnalysis' || i === 'HKQuantityTypeIdentifierRestingHeartRate' || i === 'HKWorkoutTypeIdentifier')
  if (!ids.length) return
  const ok = await configureBackgroundTypes(ids, UpdateFrequency.hourly).catch(() => false); await db.setKv('background', ok ? '1' : null); emit('status')
}

/* ---------- Read access for the UI ---------- */

export async function facts(): Promise<DayFacts[]> {
  const list = await db.allFacts(), first = list.find(f => f.sleep || f.hrLast || f.steps !== null || f.rhr !== null || f.hrv !== null || f.weight !== null || f.workouts.length); if (!first) return []
  const now = Date.now(), by = new Map(list.map(f => [f.dayStart, f])), out: DayFacts[] = []
  for (let t = first.dayStart; t <= now; t = addDays(t, 1)) out.push(by.get(t) ?? summarizeDay(emptyDay(t), { rhr: null, hrv: null, maxHr: MAX_HR }, now))
  return out
}
/** Readings stay in Apple Health. Asking for them takes a moment, so the first screen does without. */
export const stored = async (_: string): Promise<DayRecords | null> => null
export async function records(date: string): Promise<DayRecords> {
  const [y, m, d] = date.split('-').map(Number), a = new Date(y, m - 1, d).getTime(), b = addDays(a, 1), on = new Set(identifiers(await asked()))
  return imports.joined(on.size ? assembleAppleDay(a, b, date, await read(on, a - 16 * HOUR, b), await wristYear(on)) : emptyDay(a))
}
export async function track(_: string, id: string) { return (await imports.trackOf(id)) ?? (await db.tracksOf([id]))[id] ?? null }
/** Sessions from files came or went. They are there at once, the sync that follows adds what the watch measured. */
export async function imported() { await running; await imports.patch(await imports.open(), Number((await db.getKv('maxHr')) ?? MAX_HR)); emit('changed'); void sync() }
export async function setMaxHr(v: number) { await db.setKv('maxHr', String(Math.round(v))); await running; await db.setKv('from', null); void sync() }
export async function resume() { await db.setKv('paused', null) }
export async function wipe() {
  stop?.(); await running; const types = await db.getKv('asked')
  await clearBackgroundTypes().catch(() => false); await db.wipe(); await db.setKv('asked', types); await db.setKv('paused', '1'); state = 'idle'; lastError = null; emit('changed')
}
export async function exportAll(journal: JournalDay[]) {
  const list = await facts(), on = new Set(identifiers(await asked())), wrist = await wristYear(on), days: DayRecords[] = []
  for (let i = 0; i < list.length; i += WINDOW) {
    const part = list.slice(i, i + WINDOW), r = await read(on, part[0].dayStart - 16 * HOUR, addDays(part[part.length - 1].dayStart, 1))
    for (const f of part) days.push(assembleAppleDay(f.dayStart, addDays(f.dayStart, 1), f.date, r, wrist))
  }
  const own = await db.routesIn(days), all = await imports.join(days)
  return writeExport({ maxHr: Number((await db.getKv('maxHr')) ?? MAX_HR), hrv: 'sdnn', days: all.days, tracks: { ...own, ...imports.present(all.routes) }, journal })
}
export const announce = () => emit('changed')
