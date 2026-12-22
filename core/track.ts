/** GPS routes: cleaning, distance, pace, climbs, splits. Pure functions on measured points. */
import { between, nearest, timeMean } from './stats'
import type { Half, Sample, Split, Track } from './types'

const RAD = Math.PI / 180, STILL = 0.5 // m/s, slower counts as standing
export const metres = (aLat: number, aLon: number, bLat: number, bLon: number) => 6_371_000 * Math.hypot((bLon - aLon) * RAD * Math.cos(((aLat + bLat) / 2) * RAD), (bLat - aLat) * RAD)

export interface RawPoint { t: number; lat: number; lon: number; alt?: number | null; acc?: number | null }
/** Drops imprecise points and jumps, then keeps about one point every four seconds. */
export function makeTrack(raw: RawPoint[], start: number, end: number, every = 3800): Track | null {
  const ok = raw.filter(p => p.t >= start - 60_000 && p.t <= end + 60_000 && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && (p.lat !== 0 || p.lon !== 0) && (p.acc == null || (p.acc >= 0 && p.acc <= 50))).sort((a, b) => a.t - b.t)
  const k: RawPoint[] = []
  for (const p of ok) {
    const l = k[k.length - 1]
    if (!l) { k.push(p); continue }
    const dt = p.t - l.t; if (dt < every) continue
    if (metres(l.lat, l.lon, p.lat, p.lon) / (dt / 1000) > 30) continue
    k.push(p)
  }
  const last = ok[ok.length - 1], tail = k[k.length - 1]
  if (last && tail && last.t > tail.t && metres(tail.lat, tail.lon, last.lat, last.lon) < 60) k.push(last)
  if (k.length < 8) return null
  const alt = k.every(p => p.alt != null && Number.isFinite(p.alt)) ? k.map(p => Math.round(p.alt! * 10) / 10) : null
  const t: Track = { t: k.map(p => p.t), lat: k.map(p => Math.round(p.lat * 1e6) / 1e6), lon: k.map(p => Math.round(p.lon * 1e6) / 1e6), alt }
  let far = 0; for (let i = 1; i < k.length; i++) far = Math.max(far, metres(t.lat[0], t.lon[0], t.lat[i], t.lon[i]))
  return far > 60 ? t : null
}

const smooth = (v: number[], n: number) => { const out: number[] = [], h = n >> 1; let s = 0, c = 0, a = 0, b = 0; for (let i = 0; i < v.length; i++) { while (b < Math.min(v.length, i + h + 1)) { s += v[b++]; c++ } while (a < i - h) { s -= v[a++]; c-- } out.push(s / c) } return out }

export interface Course {
  /** Metres since the start, seconds in motion since the start, metres per second (null while standing), smoothed height */
  d: number[]; moving: number[]; v: (number | null)[]; alt: number[] | null
}
/** Distances follow the total your watch reports, because it also counts steps where GPS is weak. */
export function course(k: Track, totalKm: number | null): Course {
  const n = k.t.length, la = smooth(k.lat, 3), lo = smooth(k.lon, 3), d = [0]
  la[0] = k.lat[0]; lo[0] = k.lon[0]; la[n - 1] = k.lat[n - 1]; lo[n - 1] = k.lon[n - 1]
  for (let i = 1; i < n; i++) d.push(d[i - 1] + metres(la[i - 1], lo[i - 1], la[i], lo[i]))
  const f = totalKm ? (totalKm * 1000) / (d[n - 1] || 1) : 1
  if (f > 0.85 && f < 1.18) for (let i = 0; i < n; i++) d[i] *= f
  const v: (number | null)[] = [], moving = [0]
  let a = 0, b = 0
  for (let i = 0; i < n; i++) {
    while (k.t[i] - k.t[a] > 14_000) a++
    while (b < n - 1 && k.t[b] - k.t[i] < 14_000) b++
    const dt = (k.t[b] - k.t[a]) / 1000, q = dt ? (d[b] - d[a]) / dt : 0
    v.push(q < STILL ? null : q)
  }
  for (let i = 1; i < n; i++) { const dt = (k.t[i] - k.t[i - 1]) / 1000, own = (d[i] - d[i - 1]) / (dt || 1); moving.push(moving[i - 1] + (own >= STILL || (v[i] !== null && dt < 20) ? dt : 0)) }
  return { d, moving, v, alt: k.alt && smooth(k.alt, 9) }
}
/** Value of ys where xs reaches x, between two neighbouring points */
const at = (xs: ArrayLike<number>, ys: ArrayLike<number>, x: number) => { let a = 0, b = xs.length - 1; if (x <= xs[0]) return ys[0]; if (x >= xs[b]) return ys[b]; while (b - a > 1) { const m = (a + b) >> 1; if (xs[m] < x) a = m; else b = m } return ys[a] + ((ys[b] - ys[a]) * (x - xs[a])) / (xs[b] - xs[a] || 1) }
export const valueAt = at

/** Metres climbed. Ups and downs under two metres are noise. */
export function climb(alt: number[] | null) {
  if (!alt?.length) return null
  let up = 0, ref = alt[0]
  for (const a of alt) { if (a - ref > 2) { up += a - ref; ref = a } else if (ref - a > 2) ref = a }
  return Math.round(up)
}
export function splitsOf(k: Track, c: Course, hr: Sample[], unit = 1000): Split[] {
  const total = c.d[c.d.length - 1], out: Split[] = []
  for (let a = 0; a < total - unit * 0.15; a += unit) {
    const b = Math.min(total, a + unit), ta = at(c.d, k.t, a), tb = at(c.d, k.t, b)
    out.push({ km: Math.round((b - a) / 10) / 100, sec: Math.round(at(c.d, c.moving, b) - at(c.d, c.moving, a)), hr: timeMean(between(hr, ta, tb)), up: c.alt ? Math.round(at(k.t, c.alt, tb) - at(k.t, c.alt, ta)) : null })
  }
  return out
}
/** Fastest time over each distance, from any starting point */
export function bests(k: Track, c: Course, kms: number[]) {
  const out: Record<string, number> = {}, total = c.d[c.d.length - 1]
  for (const km of kms) {
    const m = km * 1000; if (total < m) continue
    let top = Infinity
    for (let i = 0; i < c.d.length && c.d[i] + m <= total; i++) top = Math.min(top, at(c.d, k.t, c.d[i] + m) - k.t[i])
    if (top < Infinity) out[String(km)] = Math.round(top / 1000)
  }
  return out
}
export function halvesOf(k: Track, c: Course, hr: Sample[]): [Half, Half] | null {
  const total = c.d[c.d.length - 1]; if (total < 1500) return null
  const m = total / 2, t = at(c.d, k.t, m), mv = at(c.d, c.moving, m), end = c.moving[c.moving.length - 1]
  return [{ paceSec: Math.round((mv / m) * 1000), hr: timeMean(between(hr, k.t[0], t)) }, { paceSec: Math.round(((end - mv) / m) * 1000), hr: timeMean(between(hr, t, k.t[k.t.length - 1])) }]
}
/** Keeps the points that carry the shape of a line (Douglas–Peucker). */
export function simplify(p: [number, number][], eps: number) {
  const keep = new Uint8Array(p.length), st: [number, number][] = [[0, p.length - 1]]; keep[0] = keep[p.length - 1] = 1
  while (st.length) {
    const [a, b] = st.pop()!, [ax, ay] = p[a], dx = p[b][0] - ax, dy = p[b][1] - ay, L = dx * dx + dy * dy; let m = 0, k = -1
    for (let i = a + 1; i < b; i++) { const q = L ? Math.min(1, Math.max(0, ((p[i][0] - ax) * dx + (p[i][1] - ay) * dy) / L)) : 0, e = (p[i][0] - ax - q * dx) ** 2 + (p[i][1] - ay - q * dy) ** 2; if (e > m) { m = e; k = i } }
    if (m > eps * eps) { keep[k] = 1; st.push([a, k], [k, b]) }
  }
  return p.filter((_, i) => keep[i])
}
/** Every point of a route inside a square of 100 by 100, north up */
export function inSquare(k: Track): [number, number][] {
  const c = Math.cos(k.lat[0] * RAD), x = k.lon.map(v => v * c), y = k.lat.map(v => -v), x0 = Math.min(...x), y0 = Math.min(...y), w = Math.max(...x) - x0, h = Math.max(...y) - y0, s = 100 / Math.max(w, h, 1e-9)
  return x.map((v, i) => [(v - x0) * s + (100 - w * s) / 2, (y[i] - y0) * s + (100 - h * s) / 2])
}
export function shapeOf(k: Track): number[] {
  const p = inSquare(k); let e = 0.6, q = simplify(p, e)
  while (q.length > 56) q = simplify(p, (e *= 1.5))
  return q.flatMap(([a, b]) => [Math.round(a), Math.round(b)])
}
/** Fall in heart rate one minute after the end. Needs real readings close to both moments. */
export function dropAfter(hr: Sample[], end: number) {
  const a = nearest(hr, end, 35_000), b = nearest(hr, end + 60_000, 35_000)
  return a && b && b.t > a.t + 25_000 && a.v > b.v ? Math.round(a.v - b.v) : null
}
