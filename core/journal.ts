/**
 * The journal: what you did, set against how your body answered the next morning.
 *
 * Effects are differences in your own values, measured from your moving average so that long-term
 * progress does not count as an effect. They show what coincides. They do not prove a cause.
 */
import { METRICS } from './analyze'
import { mean, median, MIN, nums, sd } from './stats'
import type { Day, JournalDay, MetricKey } from './types'

export interface Tag { id: string; name: string; group: 'Evening' | 'Body and mind' | 'Your own' }
export const TAGS: Tag[] = [
  { id: 'alcohol', name: 'Alcohol', group: 'Evening' }, { id: 'late-meal', name: 'Late meal', group: 'Evening' }, { id: 'caffeine', name: 'Caffeine after 2 pm', group: 'Evening' }, { id: 'screen', name: 'Screen in bed', group: 'Evening' }, { id: 'reading', name: 'Read before sleep', group: 'Evening' },
  { id: 'stretching', name: 'Stretching', group: 'Body and mind' }, { id: 'sauna', name: 'Sauna', group: 'Body and mind' }, { id: 'meditation', name: 'Meditation', group: 'Body and mind' }, { id: 'sore', name: 'Sore muscles', group: 'Body and mind' }, { id: 'ill', name: 'Feeling ill', group: 'Body and mind' }, { id: 'argument', name: 'Something upset me', group: 'Body and mind' }, { id: 'away', name: 'Slept elsewhere', group: 'Body and mind' },
]
export const tagOf = (name: string): Tag => ({ id: `own:${name.trim().toLowerCase()}`, name: name.trim(), group: 'Your own' })
export const nameOf = (id: string) => TAGS.find(t => t.id === id)?.name ?? (id.startsWith('own:') ? id[4].toUpperCase() + id.slice(5) : id)
/** Your own tags, in the order you first used them */
export const ownTags = (j: JournalDay[]) => [...new Set(j.flatMap(d => d.tags).filter(t => t.startsWith('own:')))].map(id => ({ id, name: nameOf(id), group: 'Your own' as const }))

export interface Factor { id: string; name: string; auto: boolean; about: string; on: (boolean | null)[] }
/** Things Kontur can see by itself, so the journal has something to say before you wrote anything. Entry i describes day i, its effect shows on day i + 1. */
function automatic(days: Day[]): Factor[] {
  const beds = days.map(d => (d.sleep ? (d.sleep.start - d.dayStart) / MIN : null)), stress = days.map(d => d.stress?.avg ?? null)
  const usual = (xs: (number | null)[], i: number) => { const v = nums(xs.slice(Math.max(0, i - 42), i)); return v.length >= 7 ? v : null }
  return [
    { id: 'auto:late-bed', name: 'Late to bed', about: 'More than 45 minutes after your usual time', on: days.map((_, i) => { const n = beds[i + 1], u = usual(beds, i + 1); return n == null || !u ? null : n > median(u)! + 45 }) },
    { id: 'auto:late-training', name: 'Training in the evening', about: 'A session that ended less than four hours before you fell asleep', on: days.map((d, i) => { const n = days[i + 1]?.sleep; return n ? d.workouts.some(w => w.end > n.start - 4 * 60 * MIN && w.end - w.start > 15 * MIN) : null }) },
    { id: 'auto:hard-day', name: 'More strain than fits', about: 'Strain above the range for that day’s recovery', on: days.map(d => (d.strain === null || !d.target ? null : d.strain > d.target[1])) },
    { id: 'auto:rest-day', name: 'Rest day', about: 'No session and strain under 45', on: days.map(d => (d.strain === null ? null : !d.workouts.length && d.strain < 45)) },
    { id: 'auto:stress', name: 'Stressful day', about: 'Among the most stressful quarter of your last six weeks', on: stress.map((s, i) => { const u = usual(stress, i); return s === null || !u ? null : s > [...u].sort((a, b) => a - b)[Math.floor(u.length * 0.75)] }) },
    { id: 'auto:steps', name: 'Over 12,000 steps', about: 'Counted across the whole day', on: days.map(d => (d.steps === null ? null : d.steps > 12_000)) },
  ].map(f => ({ ...f, auto: true }))
}
export function factors(days: Day[], journal: JournalDay[]): Factor[] {
  const by = new Map(journal.map(j => [j.date, j])), ids = [...new Set(journal.flatMap(j => j.tags))]
  return [...ids.map(id => ({ id, name: nameOf(id), auto: false, about: 'From your journal', on: days.map(d => { const j = by.get(d.date); return j ? j.tags.includes(id) : null }) })), ...automatic(days)]
}

export interface Effect { factor: Factor; metric: MetricKey; diff: number; low: number; high: number; clear: boolean; n: number; without: number; withMean: number; withoutMean: number }
export const MIN_DAYS = 5
/** Student's t for the smaller group: few days need a larger difference to count */
const t90 = (df: number) => 1.645 + 1.6 / df + 1.4 / df ** 2, t995 = (df: number) => 2.807 + 5.83 / df + 19.4 / df ** 2
/** Average difference the morning after, with a 90% range. `clear` asks for more, p below 0.005, because many habits are compared at once. */
export function effectOf(days: Day[], f: Factor, metric: MetricKey, win = 180): Effect | null {
  const get = METRICS[metric].get, a: number[] = [], b: number[] = [], ra: number[] = [], rb: number[] = []
  for (let i = Math.max(0, days.length - win); i < days.length - 1; i++) {
    const on = f.on[i], v = get(days[i + 1]), m = days[i + 1].base[metric]?.mean
    if (on === null || on === undefined || v === null || m === undefined) continue
    ;(on ? a : b).push(v - m); (on ? ra : rb).push(v)
  }
  if (a.length < MIN_DAYS || b.length < MIN_DAYS) return null
  const diff = mean(a)! - mean(b)!, se = Math.sqrt(sd(a) ** 2 / a.length + sd(b) ** 2 / b.length) || 1e-9, df = Math.min(a.length, b.length) - 1, t = t90(df)
  return { factor: f, metric, diff, low: diff - t * se, high: diff + t * se, clear: Math.abs(diff) / se > t995(df), n: a.length, without: b.length, withMean: mean(ra)!, withoutMean: mean(rb)! }
}
export function effects(days: Day[], journal: JournalDay[], metric: MetricKey, win = 180) {
  const all = factors(days, journal), out: Effect[] = [], waiting: { factor: Factor; have: number }[] = []
  for (const f of all) { const e = effectOf(days, f, metric, win); if (e) out.push(e); else if (!f.auto) waiting.push({ factor: f, have: f.on.slice(-win).filter(Boolean).length }) }
  return { list: out.sort((a, b) => Number(b.clear) - Number(a.clear) || Math.abs(b.diff) / (b.high - b.low) - Math.abs(a.diff) / (a.high - a.low)), waiting }
}
