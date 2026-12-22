/**
 * Map ground for routes. Everything uses one grid: Web Mercator at zoom 14 with 4096 steps per tile,
 * about 40 cm at 50° north. Vector tiles in the OpenMapTiles schema are decoded into the same shapes
 * as the packed sample map, so both are drawn by the same code.
 */
export const GRID = 2 ** 14 * 4096
export const gridX = (lon: number) => ((lon + 180) / 360) * GRID
export const gridY = (lat: number) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * GRID }

export type Fill = 'green' | 'park' | 'town' | 'water' | 'building'
export type Line = 'river' | 'stream' | 'road0' | 'road1' | 'road2' | 'road3' | 'rail'
export interface Label { x: number; y: number; name: string; rank: number }
export interface Ground { box: Bounds | null; fills: Partial<Record<Fill, ArrayLike<number>[]>>; lines: Partial<Record<Line, ArrayLike<number>[]>>; labels: Label[] }
export type Bounds = [number, number, number, number]

/** Which tiles cover an area. Large areas use coarser tiles, so a long ride does not load hundreds. */
export function tilesFor([x0, y0, x1, y1]: Bounds, most = 12) {
  for (let z = 14; z > 6; z--) {
    const s = 4096 * 2 ** (14 - z), a = Math.floor(x0 / s), b = Math.floor(x1 / s), c = Math.floor(y0 / s), d = Math.floor(y1 / s)
    if ((b - a + 1) * (d - c + 1) <= most) return Array.from({ length: (b - a + 1) * (d - c + 1) }, (_, i) => ({ z, x: a + (i % (b - a + 1)), y: c + Math.floor(i / (b - a + 1)) }))
  }
  return []
}

/* ---------- Mapbox vector tiles, reduced to what the map draws ---------- */

class Pbf {
  p = 0
  constructor(private b: Uint8Array, public end = b.length) {}
  varint() { let r = 0, k = 1; for (;;) { const c = this.b[this.p++]; if (c === undefined) throw new Error('Tile ended early'); r += (c & 127) * k; if (c < 128) return r; k *= 128 } }
  text(n: number) { const s = new TextDecoder().decode(this.b.subarray(this.p, this.p + n)); this.p += n; return s }
  sub() { const n = this.varint(), q = new Pbf(this.b, this.p + n); q.p = this.p; this.p += n; return q }
  skip(w: number) { if (w === 0) this.varint(); else if (w === 1) this.p += 8; else if (w === 5) this.p += 4; else if (w === 2) { const n = this.varint(); this.p += n } else throw new Error('Unknown tile format') }
  each(f: (tag: number, wire: number) => boolean) { while (this.p < this.end) { const t = this.varint(), w = t & 7; if (!f(t >> 3, w)) this.skip(w) } }
}
interface Feature { type: number; tags: Record<string, string>; rings: number[][] }
function layer(l: Pbf) {
  const raw: Pbf[] = [], keys: string[] = [], vals: string[] = []; let name = '', extent = 4096
  l.each((t, w) => {
    if (t === 1) name = l.text(l.varint()); else if (t === 2) raw.push(l.sub()); else if (t === 3) keys.push(l.text(l.varint())); else if (t === 5 && w === 0) extent = l.varint()
    else if (t === 4) { const v = l.sub(); let s = ''; v.each((u, x) => { if (u === 1) { s = v.text(v.varint()); return true } if (x === 0) { s = String(v.varint()); return true } return false }); vals.push(s) }
    else return false
    return true
  })
  const read = (f: Pbf): Feature => {
    const o: Feature = { type: 0, tags: {}, rings: [] }
    f.each((t, w) => {
      if (t === 2) { const q = f.sub(); while (q.p < q.end) { const k = q.varint(), v = q.varint(); o.tags[keys[k]] = vals[v] } }
      else if (t === 3 && w === 0) o.type = f.varint()
      else if (t === 4) {
        const q = f.sub(), zig = () => { const v = q.varint(); return v % 2 ? -(v + 1) / 2 : v / 2 }; let x = 0, y = 0, cur: number[] = []
        while (q.p < q.end) { const c = q.varint(), id = c & 7, n = c >> 3; if (id === 7) continue; for (let i = 0; i < n; i++) { x += zig(); y += zig(); if (id === 1) { cur = [x, y]; o.rings.push(cur) } else cur.push(x, y) } }
      } else return false
      return true
    })
    return o
  }
  return { name, extent, features: function* () { for (const f of raw) yield read(f) } }
}
const ROAD: Record<string, Line | undefined> = { motorway: 'road0', trunk: 'road0', primary: 'road0', secondary: 'road0', tertiary: 'road1', minor: 'road1', busway: 'road1', service: 'road2', track: 'road2', raceway: 'road2', path: 'road3', pedestrian: 'road3', rail: 'rail', transit: 'rail' }
const TOWN = new Set(['residential', 'suburb', 'neighbourhood', 'quarter', 'commercial', 'industrial', 'retail']), RANK: Record<string, number> = { city: 0, town: 1, village: 2, suburb: 3, quarter: 4, neighbourhood: 5, hamlet: 5, isolated_dwelling: 7 }
export function decodeTile(bytes: Uint8Array, z: number, tx: number, ty: number): Ground {
  const s = 4096 * 2 ** (14 - z), g: Ground = { box: [tx * s, ty * s, (tx + 1) * s, (ty + 1) * s], fills: {}, lines: {}, labels: [] }, root = new Pbf(bytes)
  root.each(t => {
    if (t !== 3) return false
    const l = layer(root.sub()), k = s / l.extent, ox = tx * s, oy = ty * s
    const kind = (f: Feature): { fill?: Fill; line?: Line } => {
      const c = f.tags.class
      if (l.name === 'landcover') return { fill: c === 'wood' ? 'green' : c === 'grass' ? 'park' : undefined }
      if (l.name === 'landuse') return { fill: TOWN.has(c) ? 'town' : c === 'cemetery' || c === 'pitch' || c === 'playground' ? 'park' : undefined }
      if (l.name === 'park') return {}
      if (l.name === 'water') return { fill: 'water' }
      if (l.name === 'waterway') return { line: c === 'river' || c === 'canal' ? 'river' : 'stream' }
      if (l.name === 'building') return { fill: 'building' }
      if (l.name === 'transportation') return { line: f.tags.brunnel === 'tunnel' ? undefined : ROAD[c] }
      return {}
    }
    if (l.name === 'place') { for (const f of l.features()) { const p = f.rings[0], r = RANK[f.tags.class]; if (p && r !== undefined && f.tags.name) g.labels.push({ x: ox + p[0] * k, y: oy + p[1] * k, name: f.tags.name, rank: r }) } return true }
    if (!['landcover', 'landuse', 'water', 'waterway', 'building', 'transportation'].includes(l.name)) return true
    for (const f of l.features()) {
      const q = kind(f), put = f.type === 3 && q.fill ? (g.fills[q.fill] ??= []) : f.type === 2 && q.line ? (g.lines[q.line] ??= []) : null
      if (put) for (const r of f.rings) if (r.length > 3) { for (let i = 0; i < r.length; i += 2) { r[i] = ox + r[i] * k; r[i + 1] = oy + r[i + 1] * k } put.push(r) }
    }
    return true
  })
  return g
}
