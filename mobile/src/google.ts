/**
 * Google Health API v4 → Kontur records. Pure functions, tested in /tests.
 * Field names follow https://developers.google.com/health/reference/rest/v4
 *
 *  - Heart rate is read as one average per minute. The API stores a value every few seconds,
 *    a year of that would be millions of points.
 *  - HRV (RMSSD), breathing and oxygen come as one average per night from Google.
 *  - Skin temperature is Google's nightly value minus Google's own 30-day baseline.
 *  - A GPS route is only available as a TCX file, and only with the extra right to read locations.
 *  - Blood pressure is not part of the API.
 */
import type { RawPoint } from '../../core/track'
import type { DayRecords, Interval, RecordType, Sample, SleepSession, Stage, StageSpan } from '../../core/types'

const S = 'https://www.googleapis.com/auth/googlehealth.'
export const SCOPES = { sleep: `${S}sleep.readonly`, activity: `${S}activity_and_fitness.readonly`, metrics: `${S}health_metrics_and_measurements.readonly`, location: `${S}location.readonly` }
export const SCOPE_OF: Partial<Record<RecordType, string>> = {
  SleepSession: SCOPES.sleep, Steps: SCOPES.activity, Distance: SCOPES.activity, ActiveCaloriesBurned: SCOPES.activity, TotalCaloriesBurned: SCOPES.activity, ExerciseSession: SCOPES.activity,
  HeartRate: SCOPES.metrics, RestingHeartRate: SCOPES.metrics, HeartRateVariabilityRmssd: SCOPES.metrics, RespiratoryRate: SCOPES.metrics, OxygenSaturation: SCOPES.metrics, SkinTemperature: SCOPES.metrics, BodyTemperature: SCOPES.metrics, Weight: SCOPES.metrics,
}

/* The parts of the API's answers that are read. 64-bit integers arrive as text. */
type Int = string | number
interface GDate { year?: number; month?: number; day?: number }
interface Span { startTime?: string; endTime?: string }
interface At { physicalTime?: string }
export interface Rollup extends Span { heartRate?: { beatsPerMinuteAvg?: number }; steps?: { countSum?: Int }; distance?: { millimetersSum?: Int }; activeEnergyBurned?: { kcalSum?: number }; totalCalories?: { kcalSum?: number } }
export interface Point {
  dataPointName?: string
  sleep?: { interval?: Span; stages?: (Span & { type?: string })[]; metadata?: { processed?: boolean } }
  exercise?: { interval?: Span; exerciseType?: string; displayName?: string; activeDuration?: string; exerciseMetadata?: { hasGps?: boolean }; metricsSummary?: { caloriesKcal?: number; distanceMillimeters?: number; elevationGainMillimeters?: number } }
  heartRateVariability?: { sampleTime?: At; rootMeanSquareOfSuccessiveDifferencesMilliseconds?: number }
  weight?: { sampleTime?: At; weightGrams?: number }
  coreBodyTemperature?: { sampleTime?: At; temperatureCelsius?: number }
  dailyRestingHeartRate?: { date?: GDate; beatsPerMinute?: Int }
  dailyHeartRateVariability?: { date?: GDate; averageHeartRateVariabilityMilliseconds?: number }
  dailyRespiratoryRate?: { date?: GDate; breathsPerMinute?: number }
  dailyOxygenSaturation?: { date?: GDate; averagePercentage?: number }
  dailySleepTemperatureDerivations?: { date?: GDate; nightlyTemperatureCelsius?: number; baselineTemperatureCelsius?: number }
}

/** One value per calendar day */
export interface Daily { rhr?: number; hrv?: number; rr?: number; spo2?: number; temp?: number }
export type DailyMap = Record<string, Daily>
const key = (d?: GDate) => (d?.year && d.month && d.day ? `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}` : null)
const num = (x: unknown) => { const n = typeof x === 'string' && x !== '' ? Number(x) : x; return typeof n === 'number' && Number.isFinite(n) ? n : null }
export function addDaily(map: DailyMap, points: Point[]) {
  for (const p of points) {
    const put = (d: GDate | undefined, k: keyof Daily, v: number | null) => { const id = key(d); if (id && v !== null) (map[id] ??= {})[k] = v }
    if (p.dailyRestingHeartRate) put(p.dailyRestingHeartRate.date, 'rhr', num(p.dailyRestingHeartRate.beatsPerMinute))
    if (p.dailyHeartRateVariability) put(p.dailyHeartRateVariability.date, 'hrv', num(p.dailyHeartRateVariability.averageHeartRateVariabilityMilliseconds))
    if (p.dailyRespiratoryRate) put(p.dailyRespiratoryRate.date, 'rr', num(p.dailyRespiratoryRate.breathsPerMinute))
    if (p.dailyOxygenSaturation) put(p.dailyOxygenSaturation.date, 'spo2', num(p.dailyOxygenSaturation.averagePercentage))
    const t = p.dailySleepTemperatureDerivations
    if (t) { const a = num(t.nightlyTemperatureCelsius), b = num(t.baselineTemperatureCelsius); if (a !== null && b !== null) put(t.date, 'temp', Math.round((a - b) * 100) / 100) }
  }
  return map
}

export interface GoogleRange { sleep: Point[]; exercise: Point[]; hrv: Point[]; weight: Point[]; body: Point[]; hr: Rollup[]; steps: Rollup[]; distance: Rollup[]; active: Rollup[]; total: Rollup[] }
export const emptyGoogle = (): GoogleRange => ({ sleep: [], exercise: [], hrv: [], weight: [], body: [], hr: [], steps: [], distance: [], active: [], total: [] })

const STAGE: Record<string, Stage | undefined> = { AWAKE: 'awake', LIGHT: 'light', DEEP: 'deep', REM: 'rem', ASLEEP: 'asleep', RESTLESS: 'awake' }
const WORKOUT: Record<string, string> = { RUNNING: 'Run', WALKING: 'Walk', BIKING: 'Ride', HIKING: 'Hike', SWIMMING: 'Swim', YOGA: 'Yoga', WEIGHTLIFTING: 'Strength', STRENGTH_TRAINING: 'Strength' }
const ms = (s?: string) => (s ? Date.parse(s) : NaN)
const pretty = (s: string) => { const t = s.toLowerCase().replace(/_/g, ' '); return t[0].toUpperCase() + t.slice(1) }

function session(p: Point): SleepSession | null {
  const s = p.sleep, a = ms(s?.interval?.startTime), b = ms(s?.interval?.endTime); if (!s || !(b > a)) return null
  const stages = (s.stages ?? []).flatMap((g): StageSpan[] => { const stage = STAGE[g.type ?? ''], x = ms(g.startTime), y = ms(g.endTime); return stage && y > x ? [{ start: x, end: y, stage }] : [] }).sort((x, y) => x.start - y.start)
  return { id: p.dataPointName ?? `sleep-${a}`, start: a, end: b, stages, source: NAME }
}
export const NAME = 'Google Health'
const samples = <T>(l: T[], at: (x: T) => string | undefined, v: (x: T) => number | null | undefined, a: number, b: number): Sample[] => l.flatMap(x => { const t = ms(at(x)), n = num(v(x)); return t >= a && t < b && n !== null ? [{ t, v: n }] : [] }).sort((x, y) => x.t - y.t)
const sums = (l: Rollup[], v: (x: Rollup) => unknown, a: number, b: number, k = 1): Interval[] => l.flatMap(x => { const s = ms(x.startTime), e = ms(x.endTime), n = num(v(x)); return s >= a && s < b && e > s && n !== null && n > 0 ? [{ start: s, end: e, v: n * k }] : [] }).sort((x, y) => x.start - y.start)

export function assembleGoogleDay(dayStart: number, dayEnd: number, date: string, r: GoogleRange, daily: DailyMap): DayRecords {
  const sleep = r.sleep.flatMap(p => session(p) ?? []).filter(s => s.end > dayStart && s.end <= dayEnd).sort((a, b) => a.start - b.start), from = Math.min(dayStart, ...sleep.map(s => s.start)), d = daily[date] ?? {}
  const main = sleep.reduce<SleepSession | null>((a, b) => (!a || b.end - b.start > a.end - a.start ? b : a), null)
  const o: DayRecords = {
    date, dayStart, dayEnd, sleep, sources: {},
    hr: samples(r.hr, x => x.startTime, x => (x.heartRate?.beatsPerMinuteAvg == null ? null : Math.round(x.heartRate.beatsPerMinuteAvg)), from, dayEnd),
    hrv: samples(r.hrv, x => x.heartRateVariability?.sampleTime?.physicalTime, x => x.heartRateVariability?.rootMeanSquareOfSuccessiveDifferencesMilliseconds, from, dayEnd),
    rr: [], spo2: [], rhr: d.rhr === undefined ? [] : [{ t: dayStart, v: d.rhr }],
    steps: sums(r.steps, x => x.steps?.countSum, dayStart, dayEnd), distanceKm: sums(r.distance, x => x.distance?.millimetersSum, dayStart, dayEnd, 1e-6),
    activeKcal: sums(r.active, x => x.activeEnergyBurned?.kcalSum, dayStart, dayEnd), totalKcal: sums(r.total, x => x.totalCalories?.kcalSum, dayStart, dayEnd),
    workouts: r.exercise.flatMap(p => { const e = p.exercise, a = ms(e?.interval?.startTime), b = ms(e?.interval?.endTime); if (!e || !(b > a) || a < dayStart || a >= dayEnd) return []; const mm = num(e.metricsSummary?.distanceMillimeters); const up = num(e.metricsSummary?.elevationGainMillimeters), sec = parseFloat(e.activeDuration ?? ''); return [{ id: p.dataPointName ?? `exercise-${a}`, type: WORKOUT[e.exerciseType ?? ''] ?? e.displayName ?? pretty(e.exerciseType || 'workout'), start: a, end: b, source: NAME, kcal: num(e.metricsSummary?.caloriesKcal), distanceKm: mm ? mm * 1e-6 : null, climbM: up === null ? null : up / 1000, activeSec: sec > 0 ? sec : null }] }).sort((a, b) => a.start - b.start),
    weight: samples(r.weight, x => x.weight?.sampleTime?.physicalTime, x => (x.weight?.weightGrams == null ? null : x.weight.weightGrams / 1000), dayStart, dayEnd),
    bodyTemp: samples(r.body, x => x.coreBodyTemperature?.sampleTime?.physicalTime, x => x.coreBodyTemperature?.temperatureCelsius, from, dayEnd),
    skinTempDelta: d.temp === undefined ? [] : [{ t: main?.end ?? dayStart, v: d.temp }], bloodPressure: [],
    nightly: { hrv: d.hrv ?? null, rr: d.rr ?? null, spo2: d.spo2 ?? null },
  }
  return o
}

/** The GPS points of a TCX file. Points without a position, for example under a bridge, are left out. */
export function parseTcx(xml: string): RawPoint[] {
  const out: RawPoint[] = [], value = (s: string, tag: string) => new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>\\s*([^<\\s]+)`).exec(s)?.[1]
  for (const [, p] of xml.matchAll(/<(?:\w+:)?Trackpoint\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Trackpoint>/g)) {
    const t = ms(value(p, 'Time')), lat = num(value(p, 'LatitudeDegrees')), lon = num(value(p, 'LongitudeDegrees'))
    if (Number.isFinite(t) && lat !== null && lon !== null) out.push({ t, lat, lon, alt: num(value(p, 'AltitudeMeters')) })
  }
  return out
}
