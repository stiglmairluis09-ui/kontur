import type { Baseline, Sample } from './types'

export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
export const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
export const sd = (xs: number[]) => {
  const m = mean(xs)
  return m === null || xs.length < 2 ? 0 : Math.sqrt(sum(xs.map(x => (x - m) ** 2)) / (xs.length - 1))
}
export const nums = (xs: (number | null | undefined)[]) => xs.filter((x): x is number => x != null && Number.isFinite(x))

/** Index of the first sample with t >= x */
export function lowerBound(s: { t: number }[], x: number) {
  let lo = 0, hi = s.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (s[m].t < x) lo = m + 1; else hi = m }
  return lo
}
/** The real measurement closest to `t`, or null when none exists within `maxGap`. Never interpolates. */
export function nearest(s: Sample[], t: number, maxGap: number): Sample | null {
  if (!s.length) return null
  const i = lowerBound(s, t), a = s[i - 1], b = s[i]
  const c = !a ? b : !b ? a : t - a.t <= b.t - t ? a : b
  return Math.abs(c.t - t) <= maxGap ? c : null
}
/** Average that weighs each reading by the time it stands for, because watches measure more often during training. */
export function timeMean(s: Sample[], maxGap = 10 * 60_000): number | null {
  let sum = 0, w = 0
  s.forEach((x, i) => { const dt = Math.min(maxGap, i + 1 < s.length ? s[i + 1].t - x.t : i ? x.t - s[i - 1].t : 60_000); sum += x.v * dt; w += dt })
  return w ? sum / w : null
}
export const between = (s: Sample[], a: number, b: number) => s.slice(lowerBound(s, a), lowerBound(s, b))

/**
 * Personal normal range. An exponentially weighted mean and spread with a 21-day
 * half-life, so "normal" moves with the person instead of being a fixed limit.
 */
export function rollingBaseline(xs: (number | null)[], halfLife = 21, minN = 7): (Baseline | null)[] {
  const k = Math.pow(0.5, 1 / halfLife)
  let w = 0, w2 = 0, m = 0, S = 0, n = 0
  return xs.map(x => {
    const out = n >= minN ? { mean: m, sd: Math.sqrt(S / Math.max(w - w2 / w, 1e-9)), n } : null
    if (x != null) {
      w = w * k + 1; w2 = w2 * k * k + 1
      const d = x - m
      m += d / w
      S = S * k + d * (x - m)
      n++
    }
    return out
  })
}

/** Theil–Sen slope: the median of pairwise slopes, robust against single bad nights. */
export function slope(ys: (number | null)[]) {
  const p = ys.map((y, i) => [i, y] as const).filter(q => q[1] != null) as [number, number][]
  if (p.length < 5) return null
  const step = Math.max(1, Math.floor(p.length / 90)), s: number[] = []
  for (let i = 0; i < p.length; i += step) for (let j = i + 1; j < p.length; j += step) s.push((p[j][1] - p[i][1]) / (p[j][0] - p[i][0]))
  return median(s)
}

const rank = (xs: number[]) => {
  const o = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]), r = new Array<number>(xs.length)
  for (let i = 0; i < o.length;) {
    let j = i; while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++
    for (let k = i; k <= j; k++) r[o[k][1]] = (i + j) / 2
    i = j + 1
  }
  return r
}
/** Spearman rank correlation with an approximate two-sided p-value. */
export function spearman(xs: number[], ys: number[]) {
  const n = xs.length
  if (n < 10) return null
  const a = rank(xs), b = rank(ys), ma = mean(a)!, mb = mean(b)!
  let sab = 0, sa = 0, sb = 0
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2 }
  if (!sa || !sb) return null
  const rho = sab / Math.sqrt(sa * sb)
  const z = Math.abs(0.5 * Math.log((1 + rho) / (1 - rho || 1e-9))) * Math.sqrt((n - 3) / 1.06)
  return { rho, n, p: 2 * (1 - phi(z)) }
}
const phi = (z: number) => {
  const t = 1 / (1 + 0.2316419 * z), d = 0.3989423 * Math.exp((-z * z) / 2)
  return 1 - d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
}
export function movingAverage(xs: (number | null)[], win: number): (number | null)[] {
  return xs.map((_, i) => { const s = nums(xs.slice(Math.max(0, i - win + 1), i + 1)); return s.length >= Math.min(3, win) ? mean(s) : null })
}
export const pct = (now: number, ref: number) => (ref ? ((now - ref) / Math.abs(ref)) * 100 : 0)

/* Dates: always the local calendar day. */
export const dateKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const dayStartOf = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() }
export const addDays = (t: number, n: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime() }
export const MIN = 60_000
export const HOUR = 3_600_000
/** 7 h 05 min / 42 min */
export const dur0 = (min: number) => { const m = Math.round(min); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min` }
