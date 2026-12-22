/**
 * Health Connect records → Kontur records. Pure functions, no React Native imports, tested in /tests.
 * Timestamps are taken over exactly as recorded.
 */
import type { RecordResult } from 'react-native-health-connect'
import type { RawPoint } from '../../core/track'
import type { DayRecords, Interval, RecordType, Sample, Stage, StageSpan, Workout } from '../../core/types'

export interface Rec { id: string; type: RecordType; start: number; end: number; source: string; data: unknown }

// Values of SleepSessionRecord.STAGE_TYPE_* in Health Connect. Unknown stages are dropped, not guessed.
const STAGES: Record<number, Stage | undefined> = { 1: 'awake', 2: 'asleep', 3: 'awake', 4: 'light', 5: 'deep', 6: 'rem', 7: 'awake' }
const WORKOUTS: Record<number, string> = { 0: 'Workout', 4: 'Baseball', 5: 'Basketball', 8: 'Ride', 9: 'Indoor ride', 10: 'Boot camp', 11: 'Boxing', 13: 'Calisthenics', 16: 'Dancing', 25: 'Elliptical', 26: 'Class', 32: 'Golf', 33: 'Breathing', 34: 'Gymnastics', 36: 'HIIT', 37: 'Hike', 48: 'Pilates', 53: 'Rowing', 54: 'Indoor rowing', 56: 'Run', 57: 'Treadmill run', 61: 'Skiing', 64: 'Football', 68: 'Stairs', 70: 'Strength', 71: 'Stretching', 73: 'Open water swim', 74: 'Swim', 76: 'Tennis', 79: 'Walk', 81: 'Weights', 83: 'Yoga' }
// ExerciseSegment types that are not exercise: pause and rest
const STILL = [39, 44]
const ms = (iso: string) => Date.parse(iso)
/** What is kept of a session. Its GPS points are stored on their own, because lists do not need them. */
interface Session { type: string; route?: Workout['route']; stillSec?: number }
type Any<T extends RecordType> = RecordResult<T> & { metadata?: { id?: string; dataOrigin?: string } }

export function mapRecord(type: RecordType, raw: unknown): Rec | null {
  const meta = (raw as Any<'Steps'>).metadata, id = meta?.id, source = meta?.dataOrigin ?? 'unknown'
  if (!id) return null
  const at = (iso: string, data: unknown): Rec | null => { const t = ms(iso); return Number.isFinite(t) ? { id, type, start: t, end: t, source, data } : null }
  const span = (r: { startTime: string; endTime: string }, data: unknown): Rec | null => { const a = ms(r.startTime), b = ms(r.endTime); return Number.isFinite(a) && Number.isFinite(b) && b >= a ? { id, type, start: a, end: b, source, data } : null }
  switch (type) {
    case 'SleepSession': { const r = raw as Any<'SleepSession'>; return span(r, (r.stages ?? []).flatMap((s): StageSpan[] => { const stage = STAGES[s.stage]; return stage ? [{ start: ms(s.startTime), end: ms(s.endTime), stage }] : [] }).sort((a, b) => a.start - b.start)) }
    case 'HeartRate': { const r = raw as Any<'HeartRate'>; return span(r, r.samples.map(s => [ms(s.time), s.beatsPerMinute])) }
    case 'RestingHeartRate': { const r = raw as Any<'RestingHeartRate'>; return at(r.time, r.beatsPerMinute) }
    case 'HeartRateVariabilityRmssd': { const r = raw as Any<'HeartRateVariabilityRmssd'>; return at(r.time, r.heartRateVariabilityMillis) }
    case 'RespiratoryRate': { const r = raw as Any<'RespiratoryRate'>; return at(r.time, r.rate) }
    case 'OxygenSaturation': { const r = raw as Any<'OxygenSaturation'>; return at(r.time, r.percentage) }
    case 'BodyTemperature': { const r = raw as Any<'BodyTemperature'>; return at(r.time, r.temperature.inCelsius) }
    case 'SkinTemperature': { const r = raw as Any<'SkinTemperature'>; return span(r, r.deltas.map(d => [ms(d.time), d.delta.inCelsius])) }
    case 'Weight': { const r = raw as Any<'Weight'>; return at(r.time, r.weight.inKilograms) }
    case 'BloodPressure': { const r = raw as Any<'BloodPressure'>; return at(r.time, [r.systolic.inMillimetersOfMercury, r.diastolic.inMillimetersOfMercury]) }
    case 'Steps': { const r = raw as Any<'Steps'>; return span(r, r.count) }
    case 'Distance': { const r = raw as Any<'Distance'>; return span(r, r.distance.inKilometers) }
    case 'ActiveCaloriesBurned': { const r = raw as Any<'ActiveCaloriesBurned'>; return span(r, r.energy.inKilocalories) }
    case 'TotalCaloriesBurned': { const r = raw as Any<'TotalCaloriesBurned'>; return span(r, r.energy.inKilocalories) }
    case 'ExerciseSession': {
      const r = raw as Any<'ExerciseSession'>, g = r.exerciseRoute?.type, still = (r.segments ?? []).reduce((a, s) => a + (STILL.includes(s.segmentType) ? Math.max(0, ms(s.endTime) - ms(s.startTime)) : 0), 0) / 1000
      const s: Session = { type: WORKOUTS[r.exerciseType] ?? r.title ?? 'Workout' }; if (g === 'DATA') s.route = 'yes'; if (g === 'CONSENT_REQUIRED') s.route = 'ask'; if (still > 0) s.stillSec = Math.round(still)
      return span(r, s)
    }
    default: return null
  }
}
/** GPS points as Health Connect delivers them */
export const routePoints = (l: { time: string; latitude: number; longitude: number; altitude?: { inMeters: number }; horizontalAccuracy?: { inMeters: number } }[]): RawPoint[] => l.map(p => ({ t: ms(p.time), lat: p.latitude, lon: p.longitude, alt: p.altitude?.inMeters ?? null, acc: p.horizontalAccuracy?.inMeters ?? null }))

/**
 * Phone and watch often both write steps or calories for the same minutes. Adding them up would
 * count twice, so each measurement uses the one source that covers the day best.
 */
function best(recs: Rec[], size: (r: Rec) => number): Rec[] {
  const by = new Map<string, number>()
  for (const r of recs) by.set(r.source, (by.get(r.source) ?? 0) + size(r))
  let top = '', n = -1
  for (const [s, v] of by) if (v > n) { top = s; n = v }
  return recs.filter(r => r.source === top)
}
const inDay = (a: number, b: number) => (r: Rec) => r.start >= a && r.start < b

export function assembleDay(dayStart: number, dayEnd: number, date: string, recs: Rec[]): DayRecords {
  const of = (t: RecordType) => recs.filter(r => r.type === t).sort((a, b) => a.start - b.start), sources: DayRecords['sources'] = {}
  const use = (t: RecordType, l: Rec[], size: (r: Rec) => number = () => 1) => { const b = best(l, size); if (b.length) sources[t] = b[0].source; return b }
  // The night belongs to the day you wake up on
  const sleep = use('SleepSession', of('SleepSession').filter(r => r.end > dayStart && r.end <= dayEnd), r => r.end - r.start)
  const from = Math.min(dayStart, ...sleep.map(s => s.start))
  const flat = (t: RecordType): Sample[] => use(t, of(t).filter(r => r.end >= from && r.start < dayEnd), r => new Set((r.data as [number, number][]).map(([x]) => Math.floor(x / 300_000))).size).flatMap(r => (r.data as [number, number][]).map(([a, v]) => ({ t: a, v }))).filter(s => s.t >= from && s.t < dayEnd && Number.isFinite(s.v)).sort((a, b) => a.t - b.t)
  const point = (t: RecordType, a = from): Sample[] => use(t, of(t).filter(inDay(a, dayEnd))).map(r => ({ t: r.start, v: r.data as number }))
  const total = (t: RecordType): Interval[] => use(t, of(t).filter(inDay(dayStart, dayEnd)), r => r.data as number).map(r => ({ start: r.start, end: r.end, v: r.data as number }))
  const activeKcal = total('ActiveCaloriesBurned'), distanceKm = total('Distance')
  const within = (l: Interval[], a: number, b: number) => { const q = l.filter(x => x.start >= a && x.end <= b + 60_000); return q.length ? q.reduce((s, x) => s + x.v, 0) : null }
  return {
    date, dayStart, dayEnd, sources, activeKcal, distanceKm, hr: flat('HeartRate'), skinTempDelta: flat('SkinTemperature'),
    sleep: sleep.map(r => ({ id: r.id, start: r.start, end: r.end, stages: r.data as StageSpan[], source: r.source })),
    hrv: point('HeartRateVariabilityRmssd'), rr: point('RespiratoryRate'), spo2: point('OxygenSaturation'), rhr: point('RestingHeartRate', dayStart), bodyTemp: point('BodyTemperature'), weight: point('Weight', dayStart),
    steps: total('Steps'), totalKcal: total('TotalCaloriesBurned'),
    workouts: use('ExerciseSession', of('ExerciseSession').filter(inDay(dayStart, dayEnd)), r => r.end - r.start).map((r): Workout => { const s = r.data as Session; return { id: r.id, type: s.type, start: r.start, end: r.end, source: r.source, kcal: within(activeKcal, r.start, r.end), distanceKm: within(distanceKm, r.start, r.end), route: s.route, activeSec: s.stillSec ? (r.end - r.start) / 1000 - s.stillSec : null } }),
    bloodPressure: use('BloodPressure', of('BloodPressure').filter(inDay(dayStart, dayEnd))).map(r => { const [systolic, diastolic] = r.data as [number, number]; return { t: r.start, systolic, diastolic } }),
  }
}

const APPS: Record<string, string> = { 'com.google.android.apps.fitness': 'Google Fit', 'com.sec.android.app.shealth': 'Samsung Health', 'com.fitbit.FitbitMobile': 'Fitbit', 'com.garmin.android.apps.connectmobile': 'Garmin Connect', 'com.ouraring.oura': 'Oura', 'com.whoop.android': 'WHOOP', 'com.withings.wiscale2': 'Withings', 'com.strava': 'Strava', android: 'This phone' }
export const appName = (pkg: string) => APPS[pkg] ?? pkg
