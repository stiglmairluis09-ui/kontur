/**
 * Finds what is worth saying about the days. Every sentence is produced from measured values.
 * It runs on the device, sends nothing anywhere and reports links as "tends to coincide",
 * never as a cause or a diagnosis.
 */
import { METRICS } from './analyze'
import { clamp, mean, nums, pct, sd, slope, spearman } from './stats'
import type { Day, MetricKey } from './types'

export type Tone = 'good' | 'watch' | 'info'
export type Area = 'sleep' | 'recovery' | 'strain' | 'stress'
export interface Insight { id: string; area: Area; tone: Tone; title: string; text: string; metrics: MetricKey[]; weight: number }

const areaOf: Partial<Record<MetricKey, Area>> = { hrv: 'recovery', rhr: 'recovery', recovery: 'recovery', rr: 'recovery', sleepMin: 'sleep', deepMin: 'sleep', remMin: 'sleep', efficiency: 'sleep', sleepScore: 'sleep', stress: 'stress', strain: 'strain', load: 'strain', steps: 'strain' }
const low = (k: MetricKey) => { const n = METRICS[k].name; return n === 'REM sleep' ? n : n[0].toLowerCase() + n.slice(1) }
const f = (x: number, d = 0) => x.toFixed(d)
const hm = (min: number) => { const m = Math.round(min); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min` }
const show = (k: MetricKey, v: number) => (METRICS[k].unit === 'min' ? hm(v) : `${f(v, METRICS[k].digits)}${METRICS[k].unit === '%' ? '%' : METRICS[k].unit ? ' ' + METRICS[k].unit : ''}`)
const toneFor = (k: MetricKey, up: boolean): Tone => { const g = METRICS[k].good; return g === 0 ? 'info' : (g > 0) === up ? 'good' : 'watch' }

/* ---------- Trends ---------- */

export type Direction = 'better' | 'worse' | 'changed' | 'steady' | 'unknown'
export interface Trend {
  metric: MetricKey; days: number; now: number | null; before: number | null
  pct: number | null; dir: Direction; up: boolean; slopePerWeek: number | null; n: number
}
/** Compares the last `win` days with the `win` days before them. A change counts when it is large next to the usual day-to-day spread. */
export function trend(days: Day[], metric: MetricKey, win: number): Trend {
  const get = METRICS[metric].get
  const cur = nums(days.slice(-win).map(get))
  // For long windows the earlier period can run out of history, so compare halves instead
  const full = days.length >= win * 2
  const a = full ? nums(days.slice(-2 * win, -win).map(get)) : cur.slice(0, cur.length >> 1)
  const b = full ? cur : cur.slice(cur.length >> 1)
  const now = mean(b), before = mean(a)
  if (now === null || before === null || a.length < 3 || b.length < 3) return { metric, days: win, now: mean(cur), before: null, pct: null, dir: 'unknown', up: false, slopePerWeek: null, n: cur.length }
  const spread = Math.sqrt((sd(a) ** 2 + sd(b) ** 2) / 2) || 1e-9
  const d = (now - before) / spread, se = Math.sqrt(1 / a.length + 1 / b.length)
  const real = Math.abs(d) > 0.45 && Math.abs(d) / se > 1.9
  const up = now > before, g = METRICS[metric].good, sl = slope(days.slice(-win).map(get))
  return { metric, days: win, now, before, pct: pct(now, before), up, dir: !real ? 'steady' : g === 0 ? 'changed' : (g > 0) === up ? 'better' : 'worse', slopePerWeek: sl === null ? null : sl * 7, n: cur.length }
}

/* ---------- Links between metrics ---------- */

export interface Link { id: string; y: MetricKey; rho: number; n: number; text: string }
const bedtime = (d: Day) => (d.sleep ? (d.sleep.start - d.dayStart) / 60_000 : null)

export function links(days: Day[], win = 120): Link[] {
  const D = days.slice(-win)
  const pairs: { id: string; x: (d: Day) => number | null; y: MetricKey; lag: 0 | 1; up: string; down: string }[] = [
    { id: 'strain-hrv', x: d => d.strain, y: 'hrv', lag: 1, up: 'After days with more strain, your HRV tends to be higher the next night.', down: 'After days with more strain, your HRV tends to be lower the next night.' },
    { id: 'strain-rhr', x: d => d.strain, y: 'rhr', lag: 1, up: 'After days with more strain, your resting heart rate tends to be higher the next morning.', down: 'After days with more strain, your resting heart rate tends to be lower the next morning.' },
    { id: 'strain-deep', x: d => d.strain, y: 'deepMin', lag: 1, up: 'Nights after higher strain tend to hold more deep sleep.', down: 'Nights after higher strain tend to hold less deep sleep.' },
    { id: 'sleep-hrv', x: d => d.sleep?.asleepMin ?? null, y: 'hrv', lag: 0, up: 'Your HRV tends to be higher on longer nights.', down: 'Your HRV tends to be lower on longer nights.' },
    { id: 'stress-sleep', x: d => d.stress?.avg ?? null, y: 'efficiency', lag: 1, up: 'After more stressful days, your sleep tends to be less broken.', down: 'After more stressful days, your sleep tends to be more broken.' },
    { id: 'bed-sleep', x: bedtime, y: 'sleepMin', lag: 0, up: 'Going to bed later tends to come with longer sleep.', down: 'Going to bed later tends to come with shorter sleep.' },
    { id: 'sleep-stress', x: d => d.sleep?.asleepMin ?? null, y: 'stress', lag: 0, up: 'Days after longer nights tend to show more stress.', down: 'Days after longer nights tend to show less stress.' },
  ]
  const out: Link[] = []
  for (const p of pairs) {
    const pts: { x: number; y: number }[] = []
    D.forEach((d, i) => { const e = D[i + p.lag]; if (!e) return; const x = p.x(d), y = METRICS[p.y].get(e); if (x !== null && y !== null) pts.push({ x, y }) })
    const s = spearman(pts.map(q => q.x), pts.map(q => q.y))
    if (s && s.n >= 21 && s.p < 0.01 && Math.abs(s.rho) >= 0.25) out.push({ id: p.id, y: p.y, rho: s.rho, n: s.n, text: s.rho > 0 ? p.up : p.down })
  }
  return out.sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho))
}

/* ---------- Habits ---------- */

/** Spread of the bedtime over two months, and the hours with the most and the least stress over four weeks */
function habits(days: Day[]) {
  const beds = nums(days.slice(-60).map(bedtime)), hours = Array.from({ length: 24 }, (_, h) => { const v = nums(days.slice(-28).map(d => d.stress?.hourly[h])); return v.length >= 5 ? mean(v) : null })
  let peak: number | null = null, calm: number | null = null
  hours.forEach((v, h) => { if (v === null) return; if (peak === null || v > hours[peak]!) peak = h; if (calm === null || v < hours[calm]!) calm = h })
  return { bedSpread: beds.length > 6 ? sd(beds) : null, hours, peak: peak as number | null, calm: calm as number | null }
}

/* ---------- Sleep of one night ---------- */

export function sleepInsights(days: Day[], i = days.length - 1): Insight[] {
  const d = days[i], s = d?.sleep, out: Insight[] = []
  if (!s) return out
  const prev = days.slice(Math.max(0, i - 7), i)
  const vs = (k: MetricKey, min: number, noun: string) => {
    const v = METRICS[k].get(d), m = mean(nums(prev.map(METRICS[k].get)))
    if (v === null || m === null || prev.length < 4) return
    const p = pct(v, m)
    if (Math.abs(p) < min) return
    out.push({ id: `night-${k}`, area: 'sleep', tone: toneFor(k, p > 0), title: `Your ${noun} was ${f(Math.abs(p))}% ${p > 0 ? 'higher' : 'lower'} than your 7-day average.`, text: `${show(k, v)} last night, against ${show(k, m)} on average.`, metrics: [k], weight: Math.min(1, Math.abs(p) / 40) })
  }
  vs('deepMin', 10, 'deep sleep'); vs('remMin', 12, 'REM sleep'); vs('sleepMin', 6, 'sleep duration')
  if (s.firstHalfHr !== null && s.secondHalfHr !== null && Math.abs(s.secondHalfHr - s.firstHalfHr) >= 1.5) {
    const dn = s.secondHalfHr < s.firstHalfHr
    out.push({ id: 'night-halves', area: 'sleep', tone: dn ? 'good' : 'watch', title: `Your heart rate ${dn ? 'decreased' : 'increased'} during the second half of the night.`, text: `${f(s.firstHalfHr)} bpm on average before the midpoint, ${f(s.secondHalfHr)} bpm after it.${dn ? '' : ' Late meals, alcohol or a hard evening session can coincide with this.'}`, metrics: ['rhr'], weight: 0.5 })
  }
  const e = METRICS.efficiency.get(d), be = mean(nums(days.slice(Math.max(0, i - 30), i).map(METRICS.efficiency.get)))
  if (e !== null && be !== null && Math.abs(e - be) >= 2.5) out.push({ id: 'night-cont', area: 'sleep', tone: e > be ? 'good' : 'watch', title: `Your sleep continuity was ${e > be ? 'higher' : 'lower'} than your personal average.`, text: `You slept ${f(e)}% of your time in bed. Your 30-day average is ${f(be)}%.`, metrics: ['efficiency'], weight: 0.45 })
  const run = streak(days.slice(0, i + 1), 'sleepMin')
  if (run) out.push(run)
  if (s.latencyMin !== null && s.latencyMin >= 30) out.push({ id: 'night-latency', area: 'sleep', tone: 'watch', title: `It took you ${hm(s.latencyMin)} to fall asleep.`, text: 'Up to about 20 minutes is common. If it repeats, look at the last two hours before bed in the stress timeline.', metrics: ['efficiency'], weight: 0.5 })
  return out.sort((a, b) => b.weight - a.weight)
}

function streak(days: Day[], k: MetricKey): Insight | null {
  const v = days.map(METRICS[k].get); let n = 0, dir = 0
  for (let i = v.length - 1; i > 0; i--) {
    if (v[i] === null || v[i - 1] === null) break
    const s = Math.sign(v[i]! - v[i - 1]!)
    if (!s || (dir && s !== dir)) break
    dir = s; n++
  }
  if (n < 3) return null
  const a = v[v.length - 1 - n]!, b = v[v.length - 1]!
  if (Math.abs(pct(b, a)) < 5) return null
  return { id: `streak-${k}`, area: areaOf[k] ?? 'recovery', tone: toneFor(k, dir > 0), title: `Your ${low(k)} has ${dir > 0 ? 'increased' : 'decreased'} for ${n} days in a row.`, text: `From ${show(k, a)} to ${show(k, b)}.`, metrics: [k], weight: 0.4 + n * 0.08 }
}

/* ---------- The feed ---------- */

export function insights(days: Day[], fmtHour: (h: number) => string): Insight[] {
  const out: Insight[] = [], d = days[days.length - 1]
  if (!d || days.length < 8) return out

  // Change over two and four weeks
  for (const [win, keys] of [[14, ['hrv', 'rhr', 'sleepMin', 'deepMin', 'stress', 'recovery']], [30, ['hrv', 'rhr', 'load', 'steps', 'efficiency']]] as [number, MetricKey[]][]) {
    for (const k of keys) {
      const t = trend(days.slice(0, -1), k, win)
      if (t.dir === 'steady' || t.dir === 'unknown' || t.pct === null || Math.abs(t.pct) < 3 || out.some(o => o.id === `change-${k}`)) continue
      out.push({ id: `change-${k}`, area: areaOf[k] ?? 'recovery', tone: toneFor(k, t.up), title: `Your ${low(k)} has ${t.up ? 'increased' : 'decreased'} by ${f(Math.abs(t.pct))}% over the past ${win} days.`, text: `${show(k, t.now!)} on average, compared with ${show(k, t.before!)} in the ${win} days before.`, metrics: [k], weight: 0.5 + clamp(Math.abs(t.pct) / 40, 0, 0.45) })
    }
  }

  // Today against the personal normal range
  for (const k of ['hrv', 'rhr', 'rr', 'temp'] as MetricKey[]) {
    const v = METRICS[k].get(d), b = d.base[k]
    if (v === null || !b) continue
    const z = (v - b.mean) / Math.max(b.sd, 1e-6)
    if (Math.abs(z) < 1 || (k === 'temp' && Math.abs(v) < 0.5)) continue
    const up = z > 0, m = METRICS[k]
    // Skip when rounding would show the value on the edge of the range
    if (v.toFixed(m.digits) === (up ? b.mean + b.sd : b.mean - b.sd).toFixed(m.digits)) continue
    out.push({ id: `today-${k}`, area: 'recovery', tone: k === 'temp' || k === 'rr' ? (Math.abs(z) > 1.8 ? 'watch' : 'info') : toneFor(k, up), title: `Your ${low(k)} is ${up ? 'above' : 'below'} your normal range today.`, text: `${show(k, v)}. Your range currently runs from ${f(b.mean - b.sd, m.digits)} to ${show(k, b.mean + b.sd)}.`, metrics: [k], weight: 0.45 + clamp((Math.abs(z) - 1) / 3, 0, 0.4) })
  }

  for (const k of ['sleepMin', 'hrv', 'rhr'] as MetricKey[]) { const s = streak(days, k); if (s) out.push(s) }

  // Recovery against load
  const r = trend(days.slice(0, -1), 'recovery', 14), l = trend(days.slice(0, -1), 'load', 14)
  if (r.pct !== null && l.pct !== null && l.pct > 8 && r.pct > -2) out.push({ id: 'load-ok', area: 'strain', tone: 'good', title: `Your recovery is ${r.pct > 3 ? 'improving' : 'holding'} despite an increase in training load.`, text: `Load is up ${f(l.pct)}% over two weeks while recovery moved by ${r.pct > 0 ? '+' : ''}${f(r.pct)}%.`, metrics: ['load', 'recovery'], weight: 0.72 })
  if (r.pct !== null && l.pct !== null && l.pct > 15 && r.dir === 'worse') out.push({ id: 'load-high', area: 'strain', tone: 'watch', title: 'Training load is rising faster than you recover.', text: `Load is up ${f(l.pct)}% over two weeks and recovery is down ${f(Math.abs(r.pct))}%.`, metrics: ['load', 'recovery'], weight: 0.85 })

  // Time of day
  const ty = habits(days)
  if (ty.peak !== null && ty.calm !== null && ty.hours[ty.peak]! - ty.hours[ty.calm]! > 14) {
    const part = ty.peak < 12 ? 'morning' : ty.peak < 18 ? 'afternoon' : 'evening'
    out.push({ id: 'stress-hour', area: 'stress', tone: 'info', title: `Your stress levels tend to peak in the ${part}.`, text: `Around ${fmtHour(ty.peak)} the estimate averages ${f(ty.hours[ty.peak]!)}. You are calmest around ${fmtHour(ty.calm)}, with ${f(ty.hours[ty.calm]!)}.`, metrics: ['stress'], weight: 0.6 })
  }
  if (ty.bedSpread !== null && ty.bedSpread > 38) out.push({ id: 'bed-spread', area: 'sleep', tone: 'info', title: `Your bedtime varies by about ${hm(ty.bedSpread)}.`, text: 'A steadier bedtime is one of the few sleep habits you can change directly.', metrics: ['sleepMin'], weight: 0.42 })

  for (const k of links(days).slice(0, 3)) out.push({ id: `link-${k.id}`, area: areaOf[k.y] ?? 'recovery', tone: 'info', title: k.text, text: `A ${Math.abs(k.rho) > 0.5 ? 'clear' : Math.abs(k.rho) > 0.35 ? 'moderate' : 'weak'} link across ${k.n} days. It shows that the two coincide, not that one causes the other.`, metrics: [k.y], weight: 0.34 + Math.abs(k.rho) * 0.4 })

  return out.sort((a, b) => b.weight - a.weight)
}
