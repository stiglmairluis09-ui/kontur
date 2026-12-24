/**
 * Turns raw records into facts (one day at a time) and facts into scores (with history).
 * All scores are Kontur's own calculations on measured data; none is a medical value.
 */
import type { Baseline, Day, DayFacts, DayRecords, Goals, MetricKey, Person, Sample, SleepFacts, SleepSession, StressBin, StressFacts, StressKind, Track, Workout, WorkoutFacts } from './types'
import { between, clamp, HOUR, lowerBound, mean, median, MIN, nearest, nums, pct, rollingBaseline, sum, timeMean } from './stats'
import { bests, climb, course, dropAfter, halvesOf, shapeOf, splitsOf } from './track'

/* ---------- Heart-rate load ---------- */

/** Share of heart-rate reserve in use, 0 at rest, 1 at maximum */
export const reserve = (hr: number, rhr: number, max: number) => clamp((hr - rhr) / (max - rhr), 0, 1.05)
/** Banister training impulse per minute */
export const impulse = (x: number) => (x < 0.18 ? 0 : x * 0.64 * Math.exp(1.92 * x))
export const zoneOf = (x: number) => (x < 0.3 ? 0 : x < 0.5 ? 1 : x < 0.65 ? 2 : x < 0.8 ? 3 : x < 0.9 ? 4 : 5)
/** Saturating 0–100 scale: 100 can be approached but never passed */
export const strainFromLoad = (load: number) => 100 * (1 - Math.exp(-load / 118))

/** Integrates over real sample spacing. Gaps over 10 minutes add nothing. */
function loadOf(hr: Sample[], rhr: number, max: number) {
  let load = 0; const zones = [0, 0, 0, 0, 0]
  for (let i = 0; i < hr.length; i++) {
    const next = hr[i + 1]?.t ?? hr[i].t + MIN
    const dt = (next - hr[i].t) / MIN
    if (dt > 10) continue
    const x = reserve(hr[i].v, rhr, max), z = zoneOf(x)
    load += impulse(x) * dt
    if (z) zones[z - 1] += dt
  }
  return { load, zones: zones.map(Math.round) }
}

/* ---------- Sleep ---------- */

export function mainSleep(sessions: SleepSession[]) {
  return sessions.reduce<SleepSession | null>((a, b) => (!a || b.end - b.start > a.end - a.start ? b : a), null)
}

export function sleepFacts(s: SleepSession, r: Pick<DayRecords, 'hr' | 'hrv' | 'rr'>): SleepFacts {
  const m = { awake: 0, rem: 0, light: 0, deep: 0, asleep: 0 }
  for (const g of s.stages) m[g.stage] += (g.end - g.start) / MIN
  const hasStages = m.rem + m.light + m.deep > 0
  const inBedMin = (s.end - s.start) / MIN
  const asleepMin = s.stages.length ? m.rem + m.light + m.deep + m.asleep : inBedMin
  const first = s.stages.find(g => g.stage !== 'awake')
  const hr = between(r.hr, s.start, s.end), mid = (s.start + s.end) / 2
  const low = hr.length ? hr.reduce((a, b) => (b.v < a.v ? b : a)) : null
  const awakenings = s.stages.filter((g, i) => g.stage === 'awake' && i > 0 && i < s.stages.length - 1).length
  return {
    start: s.start, end: s.end, inBedMin, asleepMin,
    deepMin: hasStages ? m.deep : null, remMin: hasStages ? m.rem : null, lightMin: hasStages ? m.light : null,
    awakeMin: s.stages.length ? m.awake : null,
    latencyMin: first && s.stages[0]?.stage === 'awake' ? (first.start - s.start) / MIN : null, // unknown when the recording begins asleep
    awakenings: s.stages.length ? awakenings : null,
    efficiency: inBedMin ? asleepMin / inBedMin : 0, hasStages,
    avgHr: mean(hr.map(x => x.v)), minHr: low?.v ?? null, minHrAt: low?.t ?? null,
    firstHalfHr: mean(between(hr, s.start, mid).map(x => x.v)), secondHalfHr: mean(between(hr, mid, s.end).map(x => x.v)),
    hrv: mean(between(r.hrv, s.start, s.end).map(x => x.v)), rr: mean(between(r.rr, s.start, s.end).map(x => x.v)),
    source: s.source,
  }
}

/* ---------- Stress estimate ---------- */

export const STRESS_BIN = 5 * MIN
export const kindOf = (s: number): StressKind => (s < 25 ? 'rest' : s < 50 ? 'low' : s < 72 ? 'moderate' : 'high')

/**
 * Neither Health Connect nor Apple Health has a stress record. This estimates it from heart rate above rest and
 * heart-rate variability below normal, only while you are awake and not moving. Minutes
 * with steps or exercise (and 25 minutes after) count as physical activation instead.
 */
export function stressBins(r: DayRecords, ref: { rhr: number; hrv: number | null; maxHr: number }, until: number): StressBin[] {
  const out: StressBin[] = []
  const end = Math.min(until, r.dayEnd)
  const stepsAt = new Map<number, number>()
  for (const s of r.steps) {
    const a = Math.floor(s.start / STRESS_BIN), b = Math.max(a, Math.ceil(s.end / STRESS_BIN) - 1)
    for (let k = a; k <= b; k++) stepsAt.set(k, (stepsAt.get(k) ?? 0) + s.v / (b - a + 1))
  }
  for (let t = r.dayStart; t < end; t += STRESS_BIN) {
    const mid = t + STRESS_BIN / 2
    // Some watches measure only every five to seven minutes at rest, so the closest reading may sit just outside
    const hr = mean(between(r.hr, t, t + STRESS_BIN).map(x => x.v)) ?? nearest(r.hr, mid, 7 * MIN)?.v ?? null
    const hrv = nearest(r.hrv, mid, 20 * MIN)?.v ?? null
    const asleep = r.sleep.some(s => mid >= s.start && mid < s.end)
    const moving = (stepsAt.get(Math.floor(t / STRESS_BIN)) ?? 0) > 90
    const training = r.workouts.some(w => mid >= w.start && mid < w.end + 25 * MIN)
    if (hr === null || asleep) { out.push({ t, score: null, kind: 'none', hr, hrv }); continue }
    if (moving || training) { out.push({ t, score: null, kind: 'active', hr, hrv }); continue }
    const a = clamp((reserve(hr, ref.rhr, ref.maxHr) - 0.05) / 0.27)
    const b = hrv !== null && ref.hrv ? clamp(0.42 - Math.log(hrv / (ref.hrv * 0.8)) * 0.8) : null
    const score = 100 * (b === null ? a : 0.6 * a + 0.4 * b)
    out.push({ t, score, kind: kindOf(score), hr, hrv })
  }
  // Median of three removes single-bin spikes without shifting anything in time
  return out.map((b, i) => {
    if (b.score === null) return b
    const s = median(nums([out[i - 1]?.score, b.score, out[i + 1]?.score]))!
    return { ...b, score: s, kind: kindOf(s) }
  })
}

export function stressFacts(bins: StressBin[]): StressFacts | null {
  const v = bins.filter(b => b.score !== null) as (StressBin & { score: number })[]
  if (v.length < 6) return null
  const lo = v.reduce((a, b) => (b.score < a.score ? b : a)), hi = v.reduce((a, b) => (b.score > a.score ? b : a))
  const per = STRESS_BIN / MIN
  const hourly: number[][] = Array.from({ length: 24 }, () => [])
  for (const b of v) hourly[new Date(b.t).getHours()].push(b.score)
  return {
    current: v[v.length - 1].score, avg: mean(v.map(b => b.score)),
    low: { t: lo.t, score: lo.score }, high: { t: hi.t, score: hi.score },
    restMin: v.filter(b => b.kind === 'rest').length * per, highMin: v.filter(b => b.kind === 'high').length * per,
    activeMin: bins.filter(b => b.kind === 'active').length * per,
    hourly: hourly.map(h => (h.length >= 3 ? mean(h) : null)),
  }
}

export interface Phase { start: number; end: number; kind: StressKind; score: number | null; label: string }
/** Groups the day into readable phases of at least 25 minutes. */
export function stressPhases(bins: StressBin[], workouts: { start: number; end: number; type: string }[]): Phase[] {
  const p: Phase[] = []
  for (const b of bins) {
    if (b.kind === 'none') continue
    const last = p[p.length - 1]
    if (last && last.kind === b.kind && b.t - last.end < STRESS_BIN) last.end = b.t + STRESS_BIN
    else p.push({ start: b.t, end: b.t + STRESS_BIN, kind: b.kind, score: null, label: '' })
  }
  const long = p.filter(x => x.end - x.start >= 25 * MIN), out: Phase[] = []
  for (const x of long) {
    const l = out[out.length - 1]
    if (l && l.kind === x.kind && x.start - l.end <= 30 * MIN) l.end = x.end
    else out.push({ ...x })
  }
  const names: Record<StressKind, string> = { rest: 'Recovery phase', low: 'Low stress', moderate: 'Moderate stress', high: 'High stress', active: 'Moving', none: '' }
  return out.map(x => {
    const w = workouts.find(w => w.start < x.end && w.end > x.start)
    return { ...x, start: w && x.kind === 'active' ? w.start : x.start, score: mean(nums(bins.filter(b => b.t >= x.start && b.t < x.end).map(b => b.score))), label: x.kind === 'active' && w ? w.type : names[x.kind] }
  })
}

/* ---------- One day ---------- */

export interface Ref { rhr: number | null; hrv: number | null; maxHr: number }

export const isFoot = (type: string) => /run|walk|hike/i.test(type), isRun = (type: string) => /run/i.test(type), isRide = (type: string) => /ride/i.test(type)
export function summarizeWorkout(w: Workout, r: Pick<DayRecords, 'hr' | 'steps'>, rest: number | null, maxHr: number, track?: Track | null): WorkoutFacts {
  const h = between(r.hr, w.start, w.end), l = h.length && rest ? loadOf(h, rest, maxHr) : null
  // Steps arrive in blocks of minutes, so the share of a block that overlaps the session counts
  const st = r.steps.reduce((a, s) => a + s.v * Math.max(0, Math.min(s.end, w.end) - Math.max(s.start, w.start)) / Math.max(1, s.end - s.start), 0)
  const c = track && course(track, w.distanceKm), ride = isRide(w.type)
  return {
    ...w, distanceKm: w.distanceKm ?? (c ? c.d[c.d.length - 1] / 1000 : null), climbM: w.climbM ?? (c ? climb(c.alt) : null), route: track ? 'yes' : track === null ? undefined : w.route,
    avgHr: timeMean(h, 5 * MIN), maxHr: h.length ? h.reduce((m, x) => Math.max(m, x.v), 0) : null, load: l?.load ?? null, zones: l?.zones ?? [0, 0, 0, 0, 0],
    steps: st > 0 && isFoot(w.type) ? Math.round(st) : null, drop: dropAfter(r.hr, w.end), movingSec: Math.round(c ? c.moving[c.moving.length - 1] : w.activeSec ?? (w.end - w.start) / 1000),
    splits: track && c ? splitsOf(track, c, r.hr, ride ? 5000 : 1000) : [], best: track && c ? bests(track, c, ride ? [10, 20, 40] : isRun(w.type) ? [1, 5, 10, 21.0975] : []) : {},
    halves: track && c ? halvesOf(track, c, r.hr) : null, shape: track ? shapeOf(track) : null,
  }
}

export function summarizeDay(r: DayRecords, ref: Ref, now: number, tracks: Record<string, Track | null | undefined> = {}): DayFacts {
  const s = mainSleep(r.sleep), own = s ? sleepFacts(s, r) : null, n = r.nightly
  const sleep = own && n ? { ...own, hrv: n.hrv ?? own.hrv, rr: n.rr ?? own.rr } : own
  const rhr = r.rhr.length ? r.rhr[r.rhr.length - 1].v : null
  const rest = rhr ?? ref.rhr
  const day = between(r.hr, Math.max(r.dayStart, s && s.end > r.dayStart ? s.end : r.dayStart), r.dayEnd)
  const L = day.length && rest ? loadOf(day, rest, ref.maxHr) : null
  const tot = (xs: { v: number }[]) => (xs.length ? sum(xs.map(x => x.v)) : null)
  const workouts = r.workouts.map(w => summarizeWorkout(w, r, rest, ref.maxHr, tracks[w.id]))
  const bins = rest && r.hr.length ? stressBins(r, { rhr: rest, hrv: ref.hrv, maxHr: ref.maxHr }, now) : []
  const bp = r.bloodPressure[r.bloodPressure.length - 1]
  return {
    date: r.date, dayStart: r.dayStart, sleep, rhr, hrv: sleep?.hrv ?? n?.hrv ?? null, rr: sleep?.rr ?? n?.rr ?? null,
    spo2: n?.spo2 ?? mean((s && between(r.spo2, s.start, s.end).length ? between(r.spo2, s.start, s.end) : r.spo2).map(x => x.v)), bodyTemp: r.bodyTemp[r.bodyTemp.length - 1]?.v ?? null, skinTempDelta: mean(r.skinTempDelta.map(x => x.v)),
    steps: tot(r.steps), distanceKm: tot(r.distanceKm), activeKcal: tot(r.activeKcal), totalKcal: tot(r.totalKcal),
    activeMin: L ? sum(L.zones) : null,
    hrLast: r.hr[r.hr.length - 1] ?? null, avgHr: timeMean(day), maxHr: day.length ? day.reduce((m, x) => Math.max(m, x.v), 0) : null,
    load: L?.load ?? null, workoutLoad: L ? sum(nums(workouts.map(w => w.load))) : null, zones: L?.zones ?? null,
    workouts, stress: stressFacts(bins), weight: r.weight[r.weight.length - 1]?.v ?? null,
    bloodPressure: bp ? { systolic: bp.systolic, diastolic: bp.diastolic } : null,
  }
}

/* ---------- Metrics catalogue ---------- */

export interface MetricDef {
  key: MetricKey; name: string; unit: string; digits: number
  /** +1 higher is better, -1 lower is better, 0 neither */
  good: 1 | -1 | 0
  get: (d: Day) => number | null
  needs: string
  about: string
}
export const METRICS: Record<MetricKey, MetricDef> = {
  sleepScore: { key: 'sleepScore', name: 'Sleep score', unit: '', digits: 0, good: 1, get: d => d.sleepScore, needs: 'Sleep', about: 'How well last night covered your sleep need, how unbroken it was and how much deep and REM sleep it held.' },
  recovery: { key: 'recovery', name: 'Recovery', unit: '', digits: 0, good: 1, get: d => d.recovery, needs: 'Heart rate variability or Resting heart rate', about: 'How your overnight signals compare with your own normal range.' },
  strain: { key: 'strain', name: 'Strain', unit: '', digits: 0, good: 0, get: d => d.strain, needs: 'Heart rate', about: 'Time spent at raised heart rate, weighted by how high it was.' },
  stress: { key: 'stress', name: 'Stress estimate', unit: '', digits: 0, good: -1, get: d => d.stress?.avg ?? null, needs: 'Heart rate', about: 'Estimated from raised heart rate and lowered variability while you were not moving.' },
  sleepMin: { key: 'sleepMin', name: 'Sleep duration', unit: 'min', digits: 0, good: 1, get: d => d.sleep?.asleepMin ?? null, needs: 'Sleep', about: 'Time actually asleep, without the minutes awake in bed.' },
  deepMin: { key: 'deepMin', name: 'Deep sleep', unit: 'min', digits: 0, good: 1, get: d => d.sleep?.deepMin ?? null, needs: 'Sleep with stages', about: 'Deep sleep usually gathers in the first half of the night.' },
  remMin: { key: 'remMin', name: 'REM sleep', unit: 'min', digits: 0, good: 1, get: d => d.sleep?.remMin ?? null, needs: 'Sleep with stages', about: 'REM sleep usually gathers in the second half of the night.' },
  efficiency: { key: 'efficiency', name: 'Sleep continuity', unit: '%', digits: 0, good: 1, get: d => (d.sleep ? d.sleep.efficiency * 100 : null), needs: 'Sleep', about: 'The share of your time in bed that you were asleep.' },
  hrv: { key: 'hrv', name: 'Heart rate variability', unit: 'ms', digits: 0, good: 1, get: d => d.hrv, needs: 'Heart rate variability', about: 'The variation between heartbeats overnight. It differs widely between people, so only your own range matters.' },
  rhr: { key: 'rhr', name: 'Resting heart rate', unit: 'bpm', digits: 0, good: -1, get: d => d.rhr, needs: 'Resting heart rate', about: 'Your heart rate at complete rest. It tends to rise with load, short sleep, alcohol or illness.' },
  rr: { key: 'rr', name: 'Respiratory rate', unit: '/min', digits: 1, good: 0, get: d => d.rr, needs: 'Respiratory rate', about: 'Breaths per minute during sleep. It is usually very steady from night to night.' },
  spo2: { key: 'spo2', name: 'Blood oxygen', unit: '%', digits: 0, good: 0, get: d => d.spo2, needs: 'Oxygen saturation', about: 'Average oxygen saturation during the night, or of the day when nothing was measured at night. Wrist readings can be off by a few points.' },
  temp: { key: 'temp', name: 'Skin temperature', unit: '°C', digits: 1, good: 0, get: d => d.skinTempDelta, needs: 'Skin temperature', about: 'Nightly deviation from your usual skin temperature.' },
  steps: { key: 'steps', name: 'Steps', unit: '', digits: 0, good: 1, get: d => d.steps, needs: 'Steps', about: 'All steps from the sources you connected.' },
  activeKcal: { key: 'activeKcal', name: 'Active calories', unit: 'kcal', digits: 0, good: 0, get: d => d.activeKcal, needs: 'Active calories', about: 'Energy burned through movement, without your resting burn.' },
  totalKcal: { key: 'totalKcal', name: 'Total calories', unit: 'kcal', digits: 0, good: 0, get: d => d.totalKcal, needs: 'Total calories', about: 'Resting burn and movement together.' },
  activeMin: { key: 'activeMin', name: 'Active minutes', unit: 'min', digits: 0, good: 1, get: d => d.activeMin, needs: 'Heart rate', about: 'Minutes above 30% of your heart-rate reserve.' },
  hr: { key: 'hr', name: 'Heart rate', unit: 'bpm', digits: 0, good: 0, get: d => d.avgHr, needs: 'Heart rate', about: 'Your latest reading, and the average across the waking day in the long view.' },
  load: { key: 'load', name: 'Training load', unit: '', digits: 0, good: 0, get: d => d.load, needs: 'Heart rate', about: 'The training impulse behind the strain score, before it is scaled to 100.' },
  weight: { key: 'weight', name: 'Weight', unit: 'kg', digits: 1, good: 0, get: d => d.weight, needs: 'Weight', about: 'The latest entry of the day.' },
}

/** Smallest spread that counts, so that very steady values do not leave their range by a rounding step */
const LEAST: Partial<Record<MetricKey, (mean: number) => number>> = { hrv: m => m * 0.05, rhr: () => 1, rr: () => 0.25, spo2: () => 0.6, temp: () => 0.2 }
/** Your usual range: two spreads around your moving average. About 19 of 20 ordinary days lie inside. */
export function rangeOf(k: MetricKey, b: Baseline | null | undefined): [number, number] | null {
  if (!b) return null
  const w = 2 * Math.max(b.sd, LEAST[k]?.(b.mean) ?? 0), lo = b.mean - w, hi = b.mean + w
  return [k === 'temp' ? lo : Math.max(0, lo), METRICS[k].unit === '%' || k === 'recovery' || k === 'sleepScore' || k === 'strain' || k === 'stress' ? Math.min(100, hi) : hi]
}

/* ---------- History: baselines and scores ---------- */

const z = (x: number | null, b: Baseline | null | undefined, floor: number) => (x === null || !b ? null : clamp((x - b.mean) / Math.max(b.sd, floor), -3, 3))

export function scoreDays(facts: DayFacts[], goals: Goals): Day[] {
  const col = (f: (d: DayFacts) => number | null) => rollingBaseline(facts.map(f))
  const bHrv = col(d => (d.hrv ? Math.log(d.hrv) : null)), bRhr = col(d => d.rhr), bRr = col(d => d.rr)
  let debt = 0
  const days: Day[] = facts.map((f, i) => {
    const prev = i ? facts[i - 1] : null
    const prevStrain = prev?.load != null ? strainFromLoad(prev.load) : 50
    const need = Math.round(goals.sleepMin + Math.min(30, debt * 0.12) + clamp((prevStrain - 55) * 0.5, 0, 18))
    const s = f.sleep
    let sleepScore: number | null = null, sleepParts: Day['sleepParts'] = []
    if (s) {
      sleepParts = [{ label: 'Duration', value: clamp(s.asleepMin / need) ** 2, weight: 0.5 }, { label: 'Continuity', value: clamp((s.efficiency - 0.7) / 0.27), weight: 0.24 }]
      if (s.hasStages) sleepParts.push({ label: 'Deep and REM', value: clamp((s.deepMin! + s.remMin!) / s.asleepMin / 0.52), weight: 0.18 })
      if (s.latencyMin !== null) sleepParts.push({ label: 'Falling asleep', value: clamp(1 - (s.latencyMin - 12) / 48), weight: 0.08 })
      const w = sum(sleepParts.map(p => p.weight))
      sleepScore = Math.round((100 * sum(sleepParts.map(p => p.value * p.weight))) / w)
      debt = clamp(debt * 0.72 + (need - s.asleepMin), 0, 600)
    }
    const parts: Day['recoveryParts'] = []
    const add = (key: Day['recoveryParts'][number]['key'], v: number | null, weight: number) => { if (v !== null) parts.push({ key, z: v, weight }) }
    add('hrv', z(f.hrv ? Math.log(f.hrv) : null, bHrv[i], 0.05), 0.42)
    const zr = z(f.rhr, bRhr[i], 1); add('rhr', zr === null ? null : -zr, 0.24)
    const zb = z(f.rr, bRr[i], 0.3); add('rr', zb === null ? null : -Math.abs(zb) + 0.6, 0.08)
    if (f.skinTempDelta !== null) add('temp', -Math.max(0, Math.abs(f.skinTempDelta) - 0.4) * 2.4, 0.06)
    const own = parts.some(p => p.key === 'hrv' || p.key === 'rhr')
    if (sleepScore !== null) add('sleep', clamp((sleepScore - 76) / 11, -3, 2), 0.2)
    const w = sum(parts.map(p => p.weight))
    const recovery = own ? Math.round(100 / (1 + Math.exp(-(0.6 + (1.02 * sum(parts.map(p => p.z * p.weight))) / w)))) : null
    const strain = f.load === null ? null : Math.round(strainFromLoad(f.load))
    const mid = recovery === null ? null : 30 + recovery * 0.44
    return { ...f, sleepScore, sleepParts, sleepNeedMin: need, sleepDebtMin: Math.round(debt), recovery, recoveryParts: parts, strain, target: mid === null ? null : [Math.round(mid - 9), Math.round(mid + 9)], base: {} }
  })
  for (const m of Object.values(METRICS)) {
    const b = rollingBaseline(days.map(m.get))
    days.forEach((d, i) => { if (b[i]) d.base[m.key] = b[i]! })
  }
  return days
}

export type Fit = 'below' | 'within' | 'above' | 'unknown'
export const strainFit = (d: Day): Fit => (d.strain === null || !d.target ? 'unknown' : d.strain < d.target[0] ? 'below' : d.strain > d.target[1] ? 'above' : 'within')

export const word = {
  sleep: (s: number | null) => (s === null ? 'No sleep data' : s >= 88 ? 'Excellent' : s >= 76 ? 'Good' : s >= 60 ? 'Fair' : 'Poor'),
  recovery: (s: number | null) => (s === null ? 'No overnight data' : s >= 70 ? 'Well recovered' : s >= 45 ? 'Partly recovered' : 'Under-recovered'),
  strain: (s: number | null) => (s === null ? 'No heart data' : s >= 80 ? 'Very high' : s >= 60 ? 'High' : s >= 35 ? 'Moderate' : 'Light'),
  stress: (s: number | null) => (s === null ? 'No estimate' : s < 25 ? 'Rested' : s < 50 ? 'Low' : s < 72 ? 'Moderate' : 'High'),
}

/** One line that connects sleep, recovery and strain. */
export function dayMessage(d: Day | undefined): { title: string; text: string } {
  if (!d || (d.recovery === null && d.sleepScore === null && d.strain === null)) return { title: 'Nothing to read yet', text: 'Connect a source to see how your body is doing.' }
  const fit = strainFit(d), left = d.target && d.strain !== null ? Math.max(0, d.target[0] - d.strain) : 0
  if (d.recovery === null) return { title: 'Recovery is missing today', text: 'Without overnight heart rate or variability, only sleep and strain can be shown.' }
  const r = d.recovery
  if (r >= 70) {
    if (fit === 'above') return { title: 'A strong day, now ease off', text: `You recovered well and used it. Strain is past today’s range of ${d.target![0]} to ${d.target![1]}.` }
    if (fit === 'within') return { title: 'Your body handled today well', text: `Strain sits inside the range that fits your recovery, ${d.target![0]} to ${d.target![1]}.` }
    return { title: 'Your body is ready to perform', text: left > 0 ? `You recovered well. There are about ${left} points of strain left before you reach today’s range.` : 'You recovered well.' }
  }
  if (r >= 45) return fit === 'above'
    ? { title: 'You are ahead of your recovery', text: `Recovery is partial and strain is past today’s range of ${d.target![0]} to ${d.target![1]}.` }
    : { title: 'Steady is enough today', text: `Recovery is partial. A strain between ${d.target![0]} and ${d.target![1]} fits today.` }
  const why = d.sleepScore !== null && d.sleepScore < 65 ? 'Sleep was short of your need' : 'Overnight signals are outside your normal range'
  return { title: 'Take it easy today', text: `${why}. Keep strain below ${d.target![1]} if you can.` }
}

/** The same for a day that is over */
export function dayReview(d: Day): { title: string; text: string } {
  const fit = strainFit(d), [a, b] = d.target ?? [0, 0]
  if (fit === 'within') return { title: 'Strain fitted your recovery', text: `${d.strain} was inside the range of ${a} to ${b} that suited this day.` }
  if (fit === 'above') return { title: 'More than your recovery suggested', text: `Strain reached ${d.strain}, past the range of ${a} to ${b} that suited this day.` }
  if (fit === 'below') return { title: 'An easy day', text: `Strain stayed at ${d.strain}, below the range of ${a} to ${b} that suited this day.` }
  if (d.recovery === null && d.sleepScore === null && d.strain === null) return { title: 'Nothing was recorded', text: 'No sleep and no heart rate reached Kontur for this day.' }
  return d.recovery === null ? { title: 'Recovery is missing for this day', text: 'It needs heart rate variability or resting heart rate from the night.' } : { title: 'Strain is missing for this day', text: 'It needs heart rate from the waking day.' }
}

export { pct }
export const nearHour = (t: number) => Math.round(t / HOUR) * HOUR
export { lowerBound }
