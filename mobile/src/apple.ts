/**
 * Apple Health → Kontur records. Pure functions, no React Native imports, tested in /tests.
 *
 * Where Apple Health differs from Health Connect:
 *  - Sleep comes as loose segments per stage. They are joined into nights here.
 *  - HRV is SDNN, not RMSSD. The value is kept as it is and labelled accordingly.
 *  - Wrist temperature is absolute. The deviation is taken from your own previous nights.
 *  - Total calories are resting plus active energy.
 *  - Oxygen saturation is a fraction (0.97).
 */
import { median } from '../../core/stats'
import type { RawPoint } from '../../core/track'
import type { DayRecords, Interval, Sample, SleepSession, Stage, StageSpan } from '../../core/types'

export interface Pt { t: number; v: number; source: string }
export interface Seg { start: number; end: number; value: number; source: string }
/** `sec` leaves out pauses. `up` is measured with the air pressure sensor, which is far steadier than GPS heights. */
export interface AppleWorkout { id: string; type: number; start: number; end: number; kcal: number | null; km: number | null; source: string; sec?: number | null; up?: number | null; indoor?: boolean }
/** Everything read for a stretch of time. Steps, distance and energy are five-minute sums that Apple Health has already freed of double counting. */
export interface AppleRange {
  sleep: Seg[]; hr: Pt[]; hrv: Pt[]; rr: Pt[]; spo2: Pt[]; rhr: Pt[]; bodyTemp: Pt[]; weight: Pt[]; systolic: Pt[]; diastolic: Pt[]
  steps: Interval[]; walk: Interval[]; cycle: Interval[]; active: Interval[]; basal: Interval[]
  workouts: AppleWorkout[]
}
export const emptyRange = (): AppleRange => ({ sleep: [], hr: [], hrv: [], rr: [], spo2: [], rhr: [], bodyTemp: [], weight: [], systolic: [], diastolic: [], steps: [], walk: [], cycle: [], active: [], basal: [], workouts: [] })

const MIN = 60_000
// HKCategoryValueSleepAnalysis
const IN_BED = 0
const STAGES: Record<number, Stage | undefined> = { 1: 'asleep', 2: 'awake', 3: 'light', 4: 'deep', 5: 'rem' }
// HKWorkoutActivityType
const WORKOUTS: Record<number, string> = { 4: 'Badminton', 6: 'Basketball', 8: 'Boxing', 9: 'Climbing', 11: 'Cross training', 13: 'Ride', 14: 'Dancing', 16: 'Elliptical', 20: 'Strength', 21: 'Golf', 22: 'Gymnastics', 23: 'Handball', 24: 'Hike', 28: 'Martial arts', 30: 'Cardio', 35: 'Rowing', 37: 'Run', 39: 'Skating', 41: 'Football', 43: 'Squash', 44: 'Stairs', 46: 'Swim', 47: 'Table tennis', 48: 'Tennis', 50: 'Strength', 51: 'Volleyball', 52: 'Walk', 57: 'Yoga', 59: 'Core', 60: 'Cross-country skiing', 61: 'Skiing', 62: 'Stretching', 63: 'HIIT', 64: 'Jump rope', 66: 'Pilates', 67: 'Snowboarding', 73: 'Cardio', 80: 'Cooldown', 82: 'Triathlon' }

const INDOOR: Record<string, string | undefined> = { Run: 'Treadmill run', Ride: 'Indoor ride', Walk: 'Indoor walk', Rowing: 'Indoor rowing' }
export const workoutName = (w: Pick<AppleWorkout, 'type' | 'indoor'>) => { const n = WORKOUTS[w.type] ?? 'Workout'; return (w.indoor && INDOOR[n]) || n }
/** Heights without a valid accuracy are not heights */
export const appleRoute = (l: readonly { date: Date; latitude: number; longitude: number; altitude: number; horizontalAccuracy: number; verticalAccuracy: number }[]): RawPoint[] => l.map(p => ({ t: p.date.getTime(), lat: p.latitude, lon: p.longitude, alt: p.verticalAccuracy > 0 ? p.altitude : null, acc: p.horizontalAccuracy }))

const group = <T extends { source: string }>(l: T[]) => { const m = new Map<string, T[]>(); for (const x of l) { const g = m.get(x.source); g ? g.push(x) : m.set(x.source, [x]) } return m }

/** Joins the segments of one app into nights. More than an hour without a segment starts a new session. */
export function nights(all: Seg[]): SleepSession[] {
  const out: SleepSession[] = []
  for (const [source, l] of group(all)) {
    const beds = l.filter(s => s.value === IN_BED).sort((a, b) => a.start - b.start)
    let cur: StageSpan[] = []
    const close = () => {
      if (!cur.some(s => s.stage !== 'awake')) { cur = []; return }
      // Time in bed before the first and after the last segment counts only if the same app recorded it
      const a = cur[0].start, b = cur[cur.length - 1].end, bed = beds.find(q => q.start < b && q.end > a)
      if (bed && bed.start < a) cur.unshift({ start: bed.start, end: a, stage: 'awake' })
      if (bed && bed.end > b) cur.push({ start: b, end: bed.end, stage: 'awake' })
      const stages: StageSpan[] = []
      for (const s of cur) { const p = stages[stages.length - 1]; if (p && p.stage === s.stage && s.start === p.end) p.end = s.end; else stages.push({ ...s }) }
      out.push({ id: `${source}-${stages[0].start}`, start: stages[0].start, end: stages[stages.length - 1].end, stages, source }); cur = []
    }
    for (const s of l.filter(s => STAGES[s.value] && s.end > s.start).sort((a, b) => a.start - b.start || b.end - a.end)) {
      const last = cur[cur.length - 1]
      if (last && s.start - last.end > 60 * MIN) close()
      const prev = cur[cur.length - 1], start = prev ? Math.max(prev.end, s.start) : s.start
      if (s.end > start) cur.push({ start, end: s.end, stage: STAGES[s.value]! })
    }
    close()
  }
  return out.sort((a, b) => a.start - b.start)
}
const staged = (s: SleepSession) => s.stages.some(g => g.stage === 'deep' || g.stage === 'rem' || g.stage === 'light')

/** One source per measurement and day: the one whose readings cover the most five-minute slots. */
function best(l: Pt[]): Pt[] {
  let top: Pt[] = [], n = 0
  for (const g of group(l).values()) { const c = new Set(g.map(p => Math.floor(p.t / (5 * MIN)))).size; if (c > n) { top = g; n = c } }
  return top.sort((a, b) => a.t - b.t)
}
const cut = <T extends { t: number }>(l: T[], a: number, b: number) => l.filter(p => p.t >= a && p.t < b)
const sumIn = (l: Interval[], a: number, b: number) => l.filter(x => x.start >= a && x.start < b)
const plain = (l: Pt[]): Sample[] => l.map(({ t, v }) => ({ t, v }))

/** Deviation of a night from the median of the 30 nights before it. Needs at least five of them. */
export function wristDelta(night: { start: number; end: number }, wrist: Seg[]): Sample[] {
  const own = wrist.find(w => w.start < night.end && w.end > night.start); if (!own) return []
  const before = wrist.filter(w => w.source === own.source && w.end <= own.start && w.end > own.start - 45 * 86_400_000).sort((a, b) => b.end - a.end).slice(0, 30)
  return before.length < 5 ? [] : [{ t: own.end, v: Math.round((own.value - median(before.map(w => w.value))!) * 100) / 100 }]
}

export function assembleAppleDay(dayStart: number, dayEnd: number, date: string, r: AppleRange, wrist: Seg[]): DayRecords {
  const sources: DayRecords['sources'] = {}
  const ended = nights(r.sleep.filter(s => s.end > dayStart - 16 * 60 * MIN && s.start < dayEnd)).filter(s => s.end > dayStart && s.end <= dayEnd)
  // Prefer a source with stages, then the one with the most sleep
  let sleep: SleepSession[] = [], score = -1
  for (const g of group(ended).values()) { const m = g.reduce((a, s) => a + s.end - s.start, 0) + (g.some(staged) ? 1e12 : 0); if (m > score) { sleep = g; score = m } }
  const from = Math.min(dayStart, ...sleep.map(s => s.start)), main = sleep.reduce<SleepSession | null>((a, b) => (!a || b.end - b.start > a.end - a.start ? b : a), null)
  const take = (type: keyof typeof sources, l: Pt[], a = from) => { const b = best(cut(l, a, dayEnd)); if (b.length) sources[type] = b[0].source; return b }
  const active = sumIn(r.active, dayStart, dayEnd), basal = sumIn(r.basal, dayStart, dayEnd), distance = [...sumIn(r.walk, dayStart, dayEnd), ...sumIn(r.cycle, dayStart, dayEnd)].sort((a, b) => a.start - b.start)
  const sys = take('BloodPressure', r.systolic, dayStart), workouts = r.workouts.filter(w => w.start >= dayStart && w.start < dayEnd)
  const temp = main ? wristDelta(main, wrist) : []
  if (sleep.length) sources.SleepSession = sleep[0].source
  if (workouts.length) sources.ExerciseSession = workouts[0].source
  return {
    date, dayStart, dayEnd, sleep, sources,
    hr: plain(take('HeartRate', r.hr)), hrv: plain(take('HeartRateVariabilityRmssd', r.hrv)), rr: plain(take('RespiratoryRate', r.rr)),
    spo2: take('OxygenSaturation', r.spo2).map(p => ({ t: p.t, v: p.v <= 1.5 ? p.v * 100 : p.v })),
    rhr: plain(take('RestingHeartRate', r.rhr, dayStart)), bodyTemp: plain(take('BodyTemperature', r.bodyTemp)), weight: plain(take('Weight', r.weight, dayStart)),
    skinTempDelta: temp, steps: sumIn(r.steps, dayStart, dayEnd), distanceKm: distance, activeKcal: active,
    // Active energy alone is not a total, so without resting energy there is no value
    totalKcal: basal.length ? [...basal, ...active].sort((a, b) => a.start - b.start) : [],
    workouts: workouts.sort((a, b) => a.start - b.start).map(w => ({ id: w.id, type: workoutName(w), start: w.start, end: w.end, source: w.source, climbM: w.up ?? null, activeSec: w.sec ?? null, kcal: w.kcal ?? (sumIn(active, w.start, w.end).reduce((a, x) => a + x.v, 0) || null), distanceKm: w.km })),
    bloodPressure: sys.flatMap(s => { const d = r.diastolic.find(q => q.t === s.t && q.source === s.source); return d ? [{ t: s.t, systolic: s.v, diastolic: d.v }] : [] }),
  }
}
