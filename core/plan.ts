/**
 * Looks ahead instead of back: when to go to bed tonight, and which training still fits today.
 * Everything comes from your own recent days. Predictions say what usually happens, not what will.
 */
import { addDays, clamp, dayStartOf, HOUR, median, MIN, nums } from './stats'
import { effort, loadFor, sleepForStrain, strainFromLoad } from './strain'
import type { Day, Goals } from './types'

/* ---------- Tonight ---------- */

const freeDay = (t: number) => { const d = new Date(t).getDay(); return d === 0 || d === 6 }

export interface NightPlan {
  /** The morning this night leads to */
  morning: number
  wake: number; bed: number; needMin: number; awakeMin: number
  parts: { label: string; min: number }[]
  usualWake: number; usualBed: number | null
}
/** Your usual time to wake up, kept apart for workdays and weekends */
export function usualWake(days: Day[], free: boolean) {
  const v = (f: (d: Day) => boolean) => nums(days.slice(-42).filter(f).map(d => (d.sleep ? (d.sleep.end - d.dayStart) / MIN : null))), own = v(d => freeDay(d.dayStart) === free)
  return Math.round((median(own.length >= 3 ? own : v(() => true)) ?? 420) / 5) * 5
}
export function planNight(days: Day[], goals: Goals, now: number, wakeMin: number | null): NightPlan | null {
  const d = days[days.length - 1]; if (!d) return null
  // After midnight and before you slept, tonight is still ahead
  const early = new Date(now).getHours() < 5 && (!d.sleep || d.sleep.end > now), morning = early ? dayStartOf(now) : addDays(now, 1), before = early ? days[days.length - 2] ?? d : d
  const debt = Math.min(30, before.sleepDebtMin * 0.12), extra = before.load != null ? sleepForStrain(strainFromLoad(before.load)) : 0
  const recent = days.slice(-21), awake = Math.round(median(nums(recent.map(q => (q.sleep ? q.sleep.inBedMin - q.sleep.asleepMin : null)))) ?? 25)
  const needMin = goals.sleepMin + Math.round(debt) + Math.round(extra), uw = usualWake(days, freeDay(morning)), wake = morning + (wakeMin ?? uw) * MIN
  const ub = nums(days.slice(-42).filter(q => freeDay(q.dayStart) === freeDay(morning)).map(q => (q.sleep ? (q.sleep.start - q.dayStart) / MIN : null)))
  return {
    morning, wake, needMin, awakeMin: awake, bed: wake - (needMin + awake) * MIN, usualWake: uw, usualBed: ub.length >= 3 ? median(ub) : null,
    parts: [{ label: 'Your sleep goal', min: goals.sleepMin }, { label: 'For today’s strain', min: Math.round(extra) }, { label: 'To catch up on missed sleep', min: Math.round(debt) }, { label: 'Time you usually lie awake', min: awake }],
  }
}
/** What going to bed at another time would mean, if this night is like your usual ones */
export function expectNight(days: Day[], plan: NightPlan, bed: number, wake: number) {
  const inBed = (wake - bed) / MIN, asleep = Math.max(0, inBed - plan.awakeMin * clamp(inBed / 480, 0.6, 1.2)), rec = days.slice(-30).filter(d => d.sleep?.hasStages)
  const mix = median(nums(rec.map(d => (d.sleep!.deepMin! + d.sleep!.remMin!) / d.sleep!.asleepMin))), eff = inBed > 0 ? asleep / inBed : 0
  const parts: [number, number][] = [[clamp(asleep / plan.needMin) ** 2, 0.5], [clamp((eff - 0.7) / 0.27), 0.24]]
  if (mix !== null) parts.push([clamp(mix / 0.52), 0.18])
  return { asleepMin: asleep, share: asleep / plan.needMin, score: Math.round((100 * parts.reduce((a, p) => a + p[0] * p[1], 0)) / parts.reduce((a, p) => a + p[1], 0)) }
}

/* ---------- Training ---------- */

export interface Option { id: string; name: string; from: 'you' | 'zones'; perMin: number; easy: number; hard: number; usualMin: number; bpm: [number, number] | null; n: number }
/** The sports you actually do, with the load they usually bring you per minute. Without any, three plain intensities. */
export function trainingOptions(days: Day[], maxHr: number, now: number): Option[] {
  const by = new Map<string, { rate: number; min: number; hr: number | null }[]>()
  for (const d of days.slice(-120)) for (const w of d.workouts) { const min = (w.end - w.start) / MIN; if (w.load && w.load > 1 && min >= 10 && w.end < now) by.set(w.type, [...(by.get(w.type) ?? []), { rate: w.load / min, min, hr: w.avgHr }]) }
  const q = (v: number[], p: number) => { const s = [...v].sort((a, b) => a - b); return s[Math.round((s.length - 1) * p)] }
  const own = [...by.entries()].filter(([, l]) => l.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 5).map(([name, l]): Option => { const r = l.map(x => x.rate), h = nums(l.map(x => x.hr)); return { id: name, name, from: 'you', perMin: median(r)!, easy: q(r, 0.15), hard: q(r, 0.85), usualMin: Math.round(median(l.map(x => x.min))! / 5) * 5, bpm: h.length >= 3 ? [Math.round(q(h, 0.2)), Math.round(q(h, 0.8))] : null, n: l.length } })
  if (own.length) return own
  // Zones two, three and four
  const rest = median(nums(days.slice(-14).map(d => d.rhr))) ?? 60, at = (p: number) => Math.round(p * maxHr)
  return ([['Easy', 0.6, 0.7], ['Steady', 0.7, 0.8], ['Hard', 0.8, 0.9]] as const).map(([name, a, b]) => ({ id: name, name, from: 'zones', perMin: effort(at((a + b) / 2), rest, maxHr), easy: effort(at(a), rest, maxHr), hard: effort(at(b), rest, maxHr), usualMin: 40, bpm: [at(a), at(b)] as [number, number], n: 0 }))
}
export interface Session { strain: number; fit: 'below' | 'within' | 'above' | null; reach: [number, number] | null }
/** Where a session of this length would take today's strain, and how many minutes stay inside the range that fits */
export function plannedStrain(d: Day, perMin: number, min: number): Session {
  const load = (d.load ?? 0) + perMin * min, strain = Math.round(strainFromLoad(load)), t = d.target
  if (!t) return { strain, fit: null, reach: null }
  const a = (loadFor(t[0]) - (d.load ?? 0)) / perMin, b = (loadFor(t[1]) - (d.load ?? 0)) / perMin
  return { strain, fit: strain < t[0] ? 'below' : strain > t[1] ? 'above' : 'within', reach: b < 5 ? null : [Math.max(0, Math.ceil(a / 5) * 5), Math.floor(b / 5) * 5] }
}
/** From this load a minute on, a session is hard enough to keep you awake */
export const TAXING = 1.3
/** Hard training close to bedtime tends to push sleep back, so the plan leaves three hours. */
export const lastStart = (plan: NightPlan, min: number) => plan.bed - 3 * HOUR - min * MIN

/* ---------- One sentence for the start screen ---------- */

export function nextStep(d: Day | undefined, plan: NightPlan | null, opts: Option[], now: number): { kind: 'train' | 'light' | 'enough' | 'sleep'; option: Option | null; minutes: [number, number] | null } | null {
  if (!d || !plan) return null
  const left = (plan.bed - now) / HOUR, o = opts[0], s = o && d.target && d.strain !== null ? plannedStrain(d, o.perMin, 0) : null
  if (left < 5) return { kind: 'sleep', option: null, minutes: null }
  if (s?.fit === 'above') return { kind: 'enough', option: null, minutes: null }
  if (d.recovery !== null && d.recovery < 45) return { kind: 'light', option: null, minutes: null }
  if (s && s.fit === 'below' && s.reach && now < lastStart(plan, s.reach[0] || 20)) return { kind: 'train', option: o, minutes: [Math.max(10, s.reach[0]), Math.max(15, s.reach[1])] }
  return { kind: 'sleep', option: null, minutes: null }
}
