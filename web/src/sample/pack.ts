/** Reads the packed sample map: whole numbers on the global map grid, stored as differences. */
import { GRID, type Fill, type Ground, type Line } from '../map/geo'
import raw from './map.json'

export const toLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / GRID))) * 180) / Math.PI
export const toLon = (x: number) => (x / GRID) * 360 - 180
function reader(s: string) {
  const b = Uint8Array.from(atob(s), c => c.charCodeAt(0)); let i = 0
  const u = () => { let r = 0, k = 1; for (;;) { const c = b[i++]; r += (c & 127) * k; if (c < 128) return r; k *= 128 } }
  return { u, s: () => { const v = u(); return v % 2 ? -(v + 1) / 2 : v / 2 } }
}
export interface Way { m: number; ride: boolean; d: Float64Array; lat: Float64Array; lon: Float64Array; alt: Float64Array }
export const WAYS: Way[] = raw.routes.map(q => {
  const r = reader(q.p), n = r.u(), w = { m: q.m, ride: q.ride, d: new Float64Array(n), lat: new Float64Array(n), lon: new Float64Array(n), alt: new Float64Array(n) }; let x = raw.o[0], y = raw.o[1], z = 0
  for (let i = 0; i < n; i++) { x += r.s(); y += r.s(); z += r.s(); w.lat[i] = toLat(y); w.lon[i] = toLon(x); w.alt[i] = z / 2; if (i) w.d[i] = w.d[i - 1] + 111_195 * Math.hypot(w.lat[i] - w.lat[i - 1], (w.lon[i] - w.lon[i - 1]) * Math.cos((w.lat[i] * Math.PI) / 180)) }
  const f = q.m / w.d[n - 1]; for (let i = 0; i < n; i++) w.d[i] *= f
  return w
})
let ground: Ground | null = null
export function sampleGround(): Ground {
  if (ground) return ground
  const r = reader(raw.m), g: Ground = { box: null, fills: {}, lines: {}, labels: raw.labels.map(([x, y, name, rank]) => ({ x: Number(x), y: Number(y), name: String(name), rank: Number(rank) })) }
  for (const k of raw.k) {
    let x = 0, y = 0
    const l = Array.from({ length: r.u() }, () => { const n = r.u(), p = new Float64Array(n * 2); for (let i = 0; i < n; i++) { x += r.s(); y += r.s(); p[i * 2] = x * raw.q + raw.o[0]; p[i * 2 + 1] = y * raw.q + raw.o[1] } return p })
    if (k === 'green' || k === 'town' || k === 'water' || k === 'building') g.fills[k as Fill] = l; else g.lines[k as Line] = l
  }
  return (ground = g)
}
