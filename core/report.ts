/**
 * Statistics over longer periods: the columns of a chart, the comparison with the period before,
 * weekly goals, the weekly report and the health monitor. Only averages and counts of what was measured.
 */
import { METRICS, rangeOf } from './analyze'
import { addDays, dayStartOf, mean, MIN, nums } from './stats'
import { strainFit } from './strain'
import type { Day, DayFacts, Goals, MetricKey, WorkoutFacts } from './types'

export const hasData = <T extends DayFacts>(d: T | null | undefined): d is T => !!d && (!!d.sleep || !!d.hrLast || d.steps !== null || d.hrv !== null || d.rhr !== null || d.workouts.length > 0)
/** The day to open with: today, or the latest day with data while nothing from today has arrived */
export function latestIndex(days: DayFacts[]) { for (let i = days.length - 1; i > Math.max(-1, days.length - 15); i--) if (hasData(days[i])) return i; return days.length - 1 }
/** After midnight and before you slept, the evening still belongs to the day before. That day stays open. */
export function openIndex(days: DayFacts[], now: number) {
  const i = latestIndex(days), d = days[i]
  return i > 0 && new Date(now).getHours() < 5 && d.dayStart === dayStartOf(now) && !d.sleep && hasData(days[i - 1]) ? i - 1 : i
}
/** Days in a row with data, up to a day. Today may still be empty. */
export function streakOf(days: Day[], i = days.length - 1) { let n = 0; if (!hasData(days[i])) i--; while (i >= 0 && hasData(days[i])) { n++; i-- } return n }

/** The list has one entry per calendar day without gaps. Rounding absorbs the hour of a clock change. */
const index = (days: Day[], t: number) => (days.length ? Math.round((t - days[0].dayStart) / 86_400_000) : -1)
export const dayAt = (days: Day[], t: number): Day | null => days[index(days, t)] ?? null
export const daysWithin = (days: Day[], from: number, to: number) => days.slice(Math.max(0, index(days, from)), Math.max(0, index(days, to) + 1))
export const mondayOf = (t: number) => addDays(t, -((new Date(t).getDay() + 6) % 7))
/** Monday to Sunday around a day */
export function weekOf(days: Day[], t: number): (Day | null)[] { const m = mondayOf(dayStartOf(t)); return Array.from({ length: 7 }, (_, i) => dayAt(days, addDays(m, i))) }

/* ---------- Columns ---------- */

export type Span = 'week' | 'month' | 'half' | 'year'
/** One column of a chart: a day, a week or a month */
export interface Slot { from: number; to: number; days: Day[] }
const LENGTH = { week: 7, month: 30, half: 182 } as const
const month = (t: number, k: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth() + k, 1).getTime() }

export function slotsOf(days: Day[], end: number, span: Span): Slot[] {
  const last = days[Math.min(Math.max(0, end), days.length - 1)].dayStart, cut = (from: number, to: number): Slot => ({ from, to, days: daysWithin(days, from, to) })
  if (span === 'year') return Array.from({ length: 12 }, (_, i) => cut(month(last, i - 11), addDays(month(last, i - 10), -1)))
  if (span === 'half') return Array.from({ length: 26 }, (_, i) => cut(addDays(last, (i - 26) * 7 + 1), addDays(last, (i - 25) * 7)))
  return Array.from({ length: LENGTH[span] }, (_, i) => { const t = addDays(last, i - LENGTH[span] + 1); return cut(t, t) })
}
/** The days of the equally long period before */
export function daysBefore(days: Day[], slots: Slot[], span: Span): Day[] {
  const from = slots[0].from
  return daysWithin(days, span === 'year' ? month(from, -12) : addDays(from, -LENGTH[span]), addDays(from, -1))
}
/** Where the period ends after turning one page. Null when there is nothing to turn to. */
export function pageOf(days: Day[], end: number, span: Span, dir: -1 | 1): number | null {
  const top = days.length - 1, last = days[Math.min(end, top)].dayStart
  if (dir === 1 ? end >= top : slotsOf(days, end, span)[0].from <= days[0].dayStart) return null
  const to = span === 'year' ? addDays(month(last, dir * 12 + 1), -1) : addDays(last, dir * LENGTH[span])
  return Math.min(top, Math.max(0, index(days, to)))
}
export const averageOf = (days: Day[], get: (d: Day) => number | null | undefined) => mean(nums(days.map(get)))
export interface Compare { now: number | null; before: number | null; n: number }
/** Average of the period and of the one before, which counts only when it holds enough days */
export function compare(days: Day[], slots: Slot[], span: Span, get: (d: Day) => number | null | undefined): Compare {
  const a = nums(slots.flatMap(s => s.days).map(get)), b = nums(daysBefore(days, slots, span).map(get)), enough = { week: 3, month: 10, half: 45, year: 90 }[span]
  return { now: mean(a), before: b.length >= enough ? mean(b) : null, n: a.length }
}

/* ---------- Weekly goals ---------- */

export interface GoalRow { id: 'sleepMin' | 'steps' | 'activeMin'; share: (number | null)[]; hit: number }
export function weekGoals(week: (Day | null)[], goals: Goals): GoalRow[] {
  const row = (id: GoalRow['id']): GoalRow => { const share = week.map(d => { const v = d && METRICS[id].get(d); return v === null || v === undefined ? null : Math.min(1, v / goals[id]) }); return { id, share, hit: share.filter(s => s === 1).length } }
  return [row('sleepMin'), row('steps'), row('activeMin')]
}

/* ---------- Weekly report ---------- */

export interface Report {
  from: number; week: (Day | null)[]; n: number
  avg: Record<'sleepScore' | 'recovery' | 'strain', { now: number | null; before: number | null }>
  /** Minutes slept and needed over all nights of the week */
  sleep: { got: number; need: number; nights: number } | null
  fit: { within: number; above: number; below: number; n: number }
  sessions: { n: number; min: number; km: number }
  top: { w: WorkoutFacts; date: string; i: number } | null
  best: Day | null; low: Day | null
  title: string; text: string
}
export function weekReport(days: Day[], t: number): Report {
  const from = mondayOf(dayStartOf(t)), week = weekOf(days, t), all = week.filter(hasData), prev = weekOf(days, addDays(from, -7)).filter(hasData)
  const pair = (k: 'sleepScore' | 'recovery' | 'strain') => { const b = nums(prev.map(METRICS[k].get)); return { now: averageOf(all, METRICS[k].get), before: b.length >= 3 ? mean(b) : null } }
  const nights = all.filter(d => d.sleep), got = nights.reduce((a, d) => a + d.sleep!.asleepMin, 0), need = nights.reduce((a, d) => a + d.sleepNeedMin, 0)
  const fits = all.map(strainFit), count = (f: string) => fits.filter(q => q === f).length, fit = { within: count('within'), above: count('above'), below: count('below'), n: fits.filter(f => f !== 'unknown').length }
  const list = all.flatMap(d => d.workouts.map((w, i) => ({ w, i, date: d.date }))), rec = all.filter(d => d.recovery !== null).sort((a, b) => b.recovery! - a.recovery!)
  const avg = { sleepScore: pair('sleepScore'), recovery: pair('recovery'), strain: pair('strain') }, n = all.length, short = nights.length ? (need - got) / nights.length : 0
  const title = Math.max(nights.length, fit.n) < 3 ? 'Too few days for a summary yet'
    : fit.above >= 3 && (avg.recovery.now ?? 100) < 60 ? 'You did more than you recovered from'
    : short > 50 ? 'Sleep held you back'
    : fit.within >= Math.max(3, fit.n / 2) ? 'Strain and recovery were in balance'
    : fit.above >= 3 ? 'A demanding week that you handled well'
    : fit.below > fit.n / 2 ? 'There was room for more'
    : 'A mixed week'
  const text = [fit.n ? `Strain was within your target on ${fit.within} of ${fit.n} days.` : '', nights.length ? (short >= 10 ? `You slept about ${Math.round(short / 5) * 5} minutes a night less than you needed.` : 'You slept as much as you needed.') : ''].filter(Boolean).join(' ')
  return {
    from, week, n, avg, sleep: nights.length ? { got, need, nights: nights.length } : null, fit, title, text,
    sessions: { n: list.length, min: list.reduce((a, q) => a + (q.w.end - q.w.start) / MIN, 0), km: list.reduce((a, q) => a + (q.w.distanceKm ?? 0), 0) },
    top: list.filter(q => q.w.load !== null).sort((a, b) => b.w.load! - a.w.load!)[0] ?? null, best: rec[0] ?? null, low: rec.length > 1 ? rec[rec.length - 1] : null,
  }
}

/* ---------- Health monitor ---------- */

export const MONITOR: MetricKey[] = ['hrv', 'rhr', 'rr', 'spo2', 'temp']
export interface Vital { k: MetricKey; v: number | null; range: [number, number] | null; state: 'in' | 'above' | 'below' | 'learning' | 'missing' }
/** Outside the range can also be good news, like a high HRV */
export const vitalTone = (v: Vital): 'good' | 'watch' | null => (v.state !== 'above' && v.state !== 'below' ? null : METRICS[v.k].good && (v.state === 'above') === METRICS[v.k].good > 0 ? 'good' : 'watch')
/** Five overnight signals against your own usual range */
export function vitalsOf(d: Day): Vital[] {
  return MONITOR.map(k => {
    const v = METRICS[k].get(d), range = rangeOf(k, d.base[k]), f = (x: number) => Number(x.toFixed(METRICS[k].digits))
    return { k, v, range, state: v === null ? 'missing' : !range ? 'learning' : f(v) > f(range[1]) ? 'above' : f(v) < f(range[0]) ? 'below' : 'in' }
  })
}
