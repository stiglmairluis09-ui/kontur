/**
 * Turns raw records into facts (one day at a time) and facts into scores (with history).
 * All scores are Kontur's own calculations on measured data; none is a medical value.
 */
import type { Baseline, Day, DayFacts, DayRecords, Goals, MetricKey, SleepFacts, SleepSession, Track, Workout, WorkoutFacts } from './types'
import { between, clamp, HOUR, lowerBound, mean, median, MIN, nums, pct, rollingBaseline, sum, timeMean } from './stats'
import { once } from './same'
import { loadOf, sleepForStrain, strainFit, strainFromLoad, targetOf } from './strain'
import { kindOf, stressOf } from './stress'
import { bests, climb, course, dropAfter, halvesOf, shapeOf, splitsOf } from './track'

/** Version of the formulas for load, zones and stress. A phone calculates days again that were stored with an older one. */
export const CALC = 2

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

/* ---------- One day ---------- */

/** What is usual for you before this day */
export interface Ref { rhr: number | null; hrv: number | null; /** Heart rate while awake and still */ still?: number | null; maxHr: number }
/** From the days before, oldest first. Days of an older version hold no usable value for `still`. */
export const refOf = (past: DayFacts[], maxHr: number): Ref => { const l = past.slice(-21); return { rhr: mean(nums(l.map(p => p.rhr))), hrv: mean(nums(l.map(p => p.hrv))), still: median(nums(l.map(p => p.stress?.still))), maxHr } }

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
  const L = day.length && rest ? loadOf(day, rest, ref.maxHr, r.workouts) : null
  const tot = (xs: { v: number }[]) => (xs.length ? sum(xs.map(x => x.v)) : null)
  const workouts = once(r.workouts, tracks).map(w => summarizeWorkout(w, r, rest, ref.maxHr, tracks[w.id]))
  const bp = r.bloodPressure[r.bloodPressure.length - 1]
  return {
    v: CALC, date: r.date, dayStart: r.dayStart, sleep, rhr, hrv: sleep?.hrv ?? n?.hrv ?? null, rr: sleep?.rr ?? n?.rr ?? null,
    spo2: n?.spo2 ?? mean((s && between(r.spo2, s.start, s.end).length ? between(r.spo2, s.start, s.end) : r.spo2).map(x => x.v)), bodyTemp: r.bodyTemp[r.bodyTemp.length - 1]?.v ?? null, skinTempDelta: mean(r.skinTempDelta.map(x => x.v)),
    steps: tot(r.steps), distanceKm: tot(r.distanceKm), activeKcal: tot(r.activeKcal), totalKcal: tot(r.totalKcal),
    activeMin: L ? sum(L.zones) : null,
    hrLast: r.hr[r.hr.length - 1] ?? null, avgHr: timeMean(day), maxHr: day.length ? day.reduce((m, x) => Math.max(m, x.v), 0) : null,
    load: L?.load ?? null, workoutLoad: L?.active ?? null, zones: L?.zones ?? null,
    workouts, stress: rest && r.hr.length ? stressOf(r, { rest: ref.rhr ?? rest, still: ref.still ?? null, hrv: ref.hrv, maxHr: ref.maxHr }, now) : null, weight: r.weight[r.weight.length - 1]?.v ?? null,
    bloodPressure: bp ? { systolic: bp.systolic, diastolic: bp.diastolic } : null,
  }
}

/** A day from an older version loses what was calculated differently then. It comes back once the day was calculated again. */
export const onlyCurrent = (f: DayFacts): DayFacts => (f.v === CALC ? f : { ...f, stale: true, load: null, workoutLoad: null, zones: null, stress: null, workouts: f.workouts.map(w => ({ ...w, load: null, zones: [0, 0, 0, 0, 0] })) })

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
  strain: { key: 'strain', name: 'Strain', unit: '%', digits: 0, good: 0, get: d => d.strain, needs: 'Heart rate', about: 'Minutes in your heart-rate zones, weighted by intensity, from training and from the rest of the day. A hard session on an ordinary day comes to about 100%. It can go further.' },
  stress: { key: 'stress', name: 'Stress', unit: '', digits: 0, good: -1, get: d => d.stress?.avg ?? null, needs: 'Heart rate', about: 'Your average while awake, estimated from heart rate and HRV against what is usual for you. What movement explains is taken off, and training is left out.' },
  nightStress: { key: 'nightStress', name: 'Stress while asleep', unit: '', digits: 0, good: -1, get: d => d.stress?.night ?? null, needs: 'Sleep and heart rate', about: 'Your average while asleep, estimated from heart rate and HRV against your usual nights. Late meals, alcohol, a hard evening session or a coming cold can raise it.' },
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
  activeMin: { key: 'activeMin', name: 'Active minutes', unit: 'min', digits: 0, good: 1, get: d => d.activeMin, needs: 'Heart rate', about: 'Minutes above half of your maximum heart rate, which is where the first zone begins.' },
  hr: { key: 'hr', name: 'Heart rate', unit: 'bpm', digits: 0, good: 0, get: d => d.avgHr, needs: 'Heart rate', about: 'Your latest reading, and the average across the waking day in the long view.' },
  load: { key: 'load', name: 'Training load', unit: '', digits: 0, good: 0, get: d => d.load, needs: 'Heart rate', about: 'The weighted minutes behind the strain score. One minute in the middle of zone 1 counts as one, a minute in zone 5 as more than eight.' },
  weight: { key: 'weight', name: 'Weight', unit: 'kg', digits: 1, good: 0, get: d => d.weight, needs: 'Weight', about: 'The latest entry of the day.' },
}

/** Smallest spread that counts, so that very steady values do not leave their range by a rounding step */
const LEAST: Partial<Record<MetricKey, (mean: number) => number>> = { hrv: m => m * 0.05, rhr: () => 1, rr: () => 0.25, spo2: () => 0.6, temp: () => 0.2 }
/** Your usual range: two spreads around your moving average. About 19 of 20 ordinary days lie inside. */
export function rangeOf(k: MetricKey, b: Baseline | null | undefined): [number, number] | null {
  if (!b) return null
  const w = 2 * Math.max(b.sd, LEAST[k]?.(b.mean) ?? 0), lo = b.mean - w, hi = b.mean + w
  return [k === 'temp' ? lo : Math.max(0, lo), (METRICS[k].unit === '%' && k !== 'strain') || k === 'recovery' || k === 'sleepScore' || k === 'stress' || k === 'nightStress' ? Math.min(100, hi) : hi]
}

/* ---------- History: baselines and scores ---------- */

const z = (x: number | null, b: Baseline | null | undefined, floor: number) => (x === null || !b ? null : clamp((x - b.mean) / Math.max(b.sd, floor), -3, 3))

export function scoreDays(facts: DayFacts[], goals: Goals): Day[] {
  const col = (f: (d: DayFacts) => number | null) => rollingBaseline(facts.map(f))
  const bHrv = col(d => (d.hrv ? Math.log(d.hrv) : null)), bRhr = col(d => d.rhr), bRr = col(d => d.rr)
  const strains = facts.map(f => (f.load === null ? null : Math.round(strainFromLoad(f.load))))
  let debt = 0
  const days: Day[] = facts.map((f, i) => {
    const prev = i ? facts[i - 1] : null
    const need = Math.round(goals.sleepMin + Math.min(30, debt * 0.12) + (prev?.load != null ? sleepForStrain(strainFromLoad(prev.load)) : 0))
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
    return { ...f, sleepScore, sleepParts, sleepNeedMin: need, sleepDebtMin: Math.round(debt), recovery, recoveryParts: parts, strain: strains[i], target: targetOf(strains.slice(Math.max(0, i - 14), i), recovery), base: {} }
  })
  for (const m of Object.values(METRICS)) {
    const b = rollingBaseline(days.map(m.get))
    days.forEach((d, i) => { if (b[i]) d.base[m.key] = b[i]! })
  }
  return days
}

export const word = {
  sleep: (s: number | null) => (s === null ? 'No sleep data' : s >= 88 ? 'Excellent' : s >= 76 ? 'Good' : s >= 60 ? 'Fair' : 'Poor'),
  recovery: (s: number | null) => (s === null ? 'No overnight data' : s >= 70 ? 'Well recovered' : s >= 45 ? 'Partly recovered' : 'Under-recovered'),
  strain: (s: number | null) => (s === null ? 'No heart data' : s >= 100 ? 'Very high' : s >= 66 ? 'High' : s >= 33 ? 'Moderate' : 'Light'),
  stress: (s: number | null) => (s === null ? 'No estimate' : { low: 'Low', medium: 'Medium', high: 'High' }[kindOf(s)]),
}

export const rangeText = ([a, b]: [number, number]) => `${a}% to ${b}%`
/** One line that connects sleep, recovery and strain. */
export function dayMessage(d: Day | undefined): { title: string; text: string } {
  if (!d || (d.recovery === null && d.sleepScore === null && d.strain === null)) return { title: 'Nothing to read yet', text: 'Connect a source to see how your body is doing.' }
  if (d.recovery === null) return { title: 'Recovery is missing today', text: 'Without overnight heart rate or variability, only sleep and strain can be shown.' }
  const fit = strainFit(d), r = d.recovery, t = rangeText(d.target!), now = d.strain !== null ? `, you are at ${d.strain}%` : ''
  if (r >= 70) {
    if (fit === 'above') return { title: 'A strong day, now ease off', text: `You recovered well and used it. Strain is past your target of ${t}.` }
    if (fit === 'within') return { title: 'Your body handled today well', text: `Strain is ${d.strain}%, inside your target of ${t}.` }
    return { title: 'Your body is ready to perform', text: `You recovered well. Your target strain is ${t}${now}.` }
  }
  if (r >= 45) return fit === 'above'
    ? { title: 'You are ahead of your recovery', text: `Recovery is partial and strain is past your target of ${t}.` }
    : { title: 'Steady is enough today', text: `Recovery is partial. Your target strain is ${t}${now}.` }
  const why = d.sleepScore !== null && d.sleepScore < 65 ? 'Sleep was short of your need' : 'Overnight signals are outside your normal range'
  return { title: 'Take it easy today', text: `${why}. Keep strain below ${d.target![1]}% if you can.` }
}

/** The same for a day that is over */
export function dayReview(d: Day): { title: string; text: string } {
  const fit = strainFit(d), t = d.target ? rangeText(d.target) : ''
  if (fit === 'within') return { title: 'Strain fitted your recovery', text: `${d.strain}% was inside the target of ${t} for this day.` }
  if (fit === 'above') return { title: 'More than your recovery suggested', text: `Strain reached ${d.strain}%, past the target of ${t} for this day.` }
  if (fit === 'below') return { title: 'An easy day', text: `Strain stayed at ${d.strain}%, below the target of ${t} for this day.` }
  if (d.recovery === null && d.sleepScore === null && d.strain === null) return { title: 'Nothing was recorded', text: 'No sleep and no heart rate reached Kontur for this day.' }
  return d.recovery === null ? { title: 'Recovery is missing for this day', text: 'It needs heart rate variability or resting heart rate from the night.' } : { title: 'Strain is missing for this day', text: 'It needs heart rate from the waking day.' }
}

export { pct }
export const nearHour = (t: number) => Math.round(t / HOUR) * HOUR
export { lowerBound }
