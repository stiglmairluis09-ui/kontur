/** Loads the ground under a route and draws it in Kontur's own colours. The data are vector tiles, never finished map images. */
import type { NativeSource } from '@core'
import { useEffect, useMemo, useState } from 'react'
import { sampleGround } from '../sample/pack'
import { store, useStore } from '../store'
import { boxOf, decodeTile, idOf, tilesFor, type Bounds, type Fill, type Ground, type Line, type Tile } from './geo'

const LAND = '#06080D'
const FILLS: [Fill, string][] = [['town', '#10121B'], ['green', '#0B1A12'], ['park', '#0A150F'], ['water', '#0D2A4D']]
const LINES: [Line, string, number, number[]?][] = [['stream', '#12335A', 0.8], ['river', '#17497F', 2.6], ['road3', '#3C5247', 0.8, [2.4, 2.4]], ['road2', '#2A3245', 0.9], ['road1', '#3B435A', 1.3], ['road0', '#5B6480', 2.1], ['rail', '#39405A', 1.1, [5, 3]]]

/* ---------- Loading ---------- */

/** Decoded tiles, the ones used last at the end. `null` is a tile without any content. */
const ready = new Map<string, Ground | null>(), coming = new Map<string, Promise<void>>(), KEEP = 48
async function bytes(b64: string) {
  const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  // Map servers send tiles compressed. Usually the phone has unpacked them already.
  return b[0] === 0x1f && b[1] === 0x8b ? new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : b
}
function load(n: NativeSource, t: Tile): Promise<void> {
  const id = idOf(t.z, t.x, t.y), old = coming.get(id); if (old) return old
  const p = n.call<string | null>({ type: 'tile', ...t }).then(async d => { ready.set(id, d ? decodeTile(await bytes(d), t.z, t.x, t.y) : null) }).finally(() => coming.delete(id))
  coming.set(id, p); return p
}
/** A piece of ground and the box it fills on the map. Null has no edge. */
export interface Part { g: Ground; box: Bounds | null }
const inside = (a: Bounds, b: Bounds) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3]
/** The wanted tiles on top of a few coarse ones. Where one is still on its way, coarser or finer ones that are already there stand in for it. */
function compose(want: Tile[], wide: Tile[]): Part[] {
  const out: Part[] = wide.flatMap(t => { const g = ready.get(idOf(t.z, t.x, t.y)); return g ? [{ g, box: boxOf(t) }] : [] })
  for (const t of want) {
    const id = idOf(t.z, t.x, t.y), g = ready.get(id), box = boxOf(t)
    if (g !== undefined) { ready.delete(id); ready.set(id, g); if (g) out.push({ g, box }); continue }
    for (let n = 1; n <= t.z; n++) { const up = ready.get(idOf(t.z - n, t.x >> n, t.y >> n)); if (up) { out.push({ g: up, box }); break } }
    for (const q of ready.values()) if (q?.box && q.box[2] - q.box[0] < box[2] - box[0] && inside(q.box, box)) out.push({ g: q, box: q.box })
  }
  return out
}
/** Sample data brings its own map. On the phone the shell fetches tiles, because this page has no network access. */
export function useStreets() { const { status, settings } = useStore(), demo = status?.kind === 'demo'; return { can: demo || !!store.phone, on: demo || settings.streets } }

let edges: Bounds | null = null
/** Where the map of the sample data ends. Null when there is a whole world of tiles. */
export function extent(): Bounds | null {
  if (store.state.status?.kind !== 'demo') return null
  if (edges) return edges
  const e: Bounds = [Infinity, Infinity, -Infinity, -Infinity]; for (const l of Object.values(sampleGround().lines)) for (const a of l) for (let i = 0; i < a.length; i += 2) { e[0] = Math.min(e[0], a[i]); e[1] = Math.min(e[1], a[i + 1]); e[2] = Math.max(e[2], a[i]); e[3] = Math.max(e[3], a[i + 1]) }
  return (edges = e)
}

const AGAIN = [1500, 6000, 15_000], NONE: { want: Tile[]; wide: Tile[] } = { want: [], wide: [] }
/** The tiles of an area, and a few coarse ones of its surroundings. Those come first and are there when you move the map. */
export function levels([a, b, c, d]: Bounds) { const w = c - a, h = d - b, want = tilesFor([a, b, c, d], 20), wide = tilesFor([a - w, b - h, c + w, d + h], 4); return { want, wide: wide[0] && want[0] && wide[0].z < want[0].z ? wide : [] } }
/** The ground of an area. Tiles that did not arrive are asked for again by themselves, and at once when `attempt` changes. */
export function useGround(area: Bounds | null, attempt: number): { parts: Part[]; loading: boolean; problem: string | null } {
  const kind = useStore().status?.kind, { on } = useStreets(), demo = kind === 'demo', [rev, bump] = useState(0), [problem, setProblem] = useState<string | null>(null)
  const { want, wide } = useMemo(() => (area && on && !demo ? levels(area) : NONE), [area?.map(Math.round).join(), on, demo]), key = [...wide, ...want].map(t => idOf(t.z, t.x, t.y)).join()
  useEffect(() => {
    const n = store.phone; setProblem(null); if (!n || !want.length) return
    let live = true, timer: ReturnType<typeof setTimeout> | undefined
    const go = async (round: number) => {
      const open = [...wide, ...want].filter(t => !ready.has(idOf(t.z, t.x, t.y))); let bad: unknown = null
      await Promise.all(open.map(t => load(n, t).then(() => { if (live) bump(v => v + 1) }, e => { bad = e })))
      for (const id of [...ready.keys()].slice(0, Math.max(0, ready.size - KEEP))) ready.delete(id)
      if (!live) return
      setProblem(bad ? (bad instanceof Error ? bad.message : String(bad)) : null)
      if (bad && AGAIN[round]) timer = setTimeout(() => void go(round + 1), AGAIN[round])
    }
    void go(0); return () => { live = false; clearTimeout(timer) }
  }, [key, attempt])
  const parts = useMemo((): Part[] => (demo && on ? [{ g: sampleGround(), box: null }] : compose(want, wide)), [key, rev, demo, on])
  return { parts, loading: !problem && want.some(t => !ready.has(idOf(t.z, t.x, t.y))), problem }
}

/* ---------- Drawing ---------- */

export interface View { x: number; y: number; k: number }
interface Paths { ox: number; oy: number; fill: Map<Fill, Path2D>; line: Map<Line, Path2D> }
const paths = new WeakMap<Ground, Paths>()
function pathsOf(g: Ground): Paths {
  const old = paths.get(g); if (old) return old
  // Canvas works in single precision, so coordinates are kept close to a local origin
  const any = Object.values(g.lines)[0]?.[0] ?? Object.values(g.fills)[0]?.[0], ox = g.box?.[0] ?? any?.[0] ?? 0, oy = g.box?.[1] ?? any?.[1] ?? 0, p: Paths = { ox, oy, fill: new Map(), line: new Map() }
  const trace = (l: ArrayLike<number>[], close: boolean) => { const q = new Path2D(); for (const a of l) { q.moveTo(a[0] - ox, a[1] - oy); for (let i = 2; i < a.length; i += 2) q.lineTo(a[i] - ox, a[i + 1] - oy); if (close) q.closePath() } return q }
  for (const [k, l] of Object.entries(g.fills)) p.fill.set(k as Fill, trace(l, true)); for (const [k, l] of Object.entries(g.lines)) p.line.set(k as Line, trace(l, false))
  // The paths hold everything that is drawn from now on. The points of a city tile would only take up memory.
  if (g.box) { g.fills = {}; g.lines = {} }
  paths.set(g, p); return p
}
let hatch: { dpr: number; p: CanvasPattern | null } | null = null
function hatched(ctx: CanvasRenderingContext2D, dpr: number) {
  if (hatch?.dpr === dpr) return hatch.p
  const c = document.createElement('canvas'), s = Math.round(5 * dpr); c.width = c.height = s; const x = c.getContext('2d')!; x.strokeStyle = 'rgba(150,230,120,.12)'; x.lineWidth = Math.max(1, dpr * 0.6); x.beginPath(); x.moveTo(0, s / 2); x.lineTo(s, s / 2); x.stroke()
  hatch = { dpr, p: ctx.createPattern(c, 'repeat') }; return hatch.p
}
/** `grow` makes streets wider the closer you look */
export function paint(ctx: CanvasRenderingContext2D, parts: Part[], v: View, W: number, H: number, dpr: number, grow: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = LAND; ctx.fillRect(0, 0, W * dpr, H * dpr)
  const near = v.k > 0.045
  for (const { g, box } of parts) {
    ctx.save()
    if (box) {
      const px = (q: number, c: number, s: number) => Math.round(((q - c) * v.k + s / 2) * dpr), a = px(box[0], v.x, W), b = px(box[1], v.y, H), c = px(box[2], v.x, W), d = px(box[3], v.y, H)
      if (c < 0 || d < 0 || a > W * dpr || b > H * dpr) { ctx.restore(); continue }
      ctx.beginPath(); ctx.rect(a, b, c - a, d - b); ctx.clip(); ctx.fillRect(a, b, c - a, d - b)
    }
    const p = pathsOf(g); ctx.setTransform(v.k * dpr, 0, 0, v.k * dpr, ((p.ox - v.x) * v.k + W / 2) * dpr, ((p.oy - v.y) * v.k + H / 2) * dpr)
    for (const [k, c] of FILLS) {
      const q = p.fill.get(k); if (!q) continue
      ctx.fillStyle = c; ctx.fill(q)
      if (k === 'green') { const h = hatched(ctx, dpr); if (h) { h.setTransform(new DOMMatrix([1 / (v.k * dpr), 0, 0, 1 / (v.k * dpr), 0, 0])); ctx.fillStyle = h; ctx.fill(q) } }
      if (k === 'water') { ctx.strokeStyle = '#1B5490'; ctx.lineWidth = 0.7 / v.k; ctx.stroke(q) }
    }
    const b = p.fill.get('building'); if (b) { ctx.fillStyle = near ? '#23273A' : '#1B1F2E'; ctx.fill(b) }
    ctx.lineJoin = ctx.lineCap = 'round'
    for (const [k, c, w, dash] of LINES) { const q = p.line.get(k); if (!q) continue; ctx.strokeStyle = c; ctx.lineWidth = (w * grow) / v.k; ctx.setLineDash(dash ? dash.map(d => (d * grow) / v.k) : []); if (dash) ctx.lineCap = 'butt'; ctx.stroke(q); ctx.lineCap = 'round' }
    ctx.setLineDash([]); ctx.restore()
  }
}

/** Where a name fits along a line: the middle of the piece of `w` pixels that bends least, and its angle */
function along(at: number[], v: View, W: number, H: number, w: number): [number, number, number] | null {
  const X: number[] = [], Y: number[] = [], D: number[] = [0]
  for (let i = 0; i < at.length; i += 2) { X.push((at[i] - v.x) * v.k + W / 2); Y.push((at[i + 1] - v.y) * v.k + H / 2); const n = X.length - 1; if (n) D.push(D[n - 1] + Math.hypot(X[n] - X[n - 1], Y[n] - Y[n - 1])) }
  const all = D[D.length - 1]; if (all < w + 8) return null
  const on = (d: number): [number, number] => { let i = 1; while (i < D.length - 1 && D[i] < d) i++; const f = (d - D[i - 1]) / (D[i] - D[i - 1] || 1); return [X[i - 1] + (X[i] - X[i - 1]) * f, Y[i - 1] + (Y[i] - Y[i - 1]) * f] }
  let best: [number, number, number] | null = null, top = 0.985
  for (const f of [0.5, 0.3, 0.7, 0.15, 0.85]) {
    const m = w / 2 + 4 + (all - w - 8) * f, [ax, ay] = on(m - w / 2), [bx, by] = on(m + w / 2), [x, y] = on(m), straight = Math.hypot(bx - ax, by - ay) / w
    if (x < 6 || y < 14 || x > W - 6 || y > H - 10 || straight <= top) continue
    let r = Math.atan2(by - ay, bx - ax); if (r > Math.PI / 2) r -= Math.PI; else if (r < -Math.PI / 2) r += Math.PI
    best = [(x + (ax + bx) / 2) / 2, (y + (ay + by) / 2) / 2, r]; top = straight
  }
  return best
}
/** Places first, then streets, as many as there is room for. `busy` are points of the route, `covered` are areas under buttons and credits. Both stay free. */
export function names(ctx: CanvasRenderingContext2D, parts: Part[], v: View, W: number, H: number, dpr: number, busy: [number, number][], covered: Bounds[]) {
  const seen = new Set<string>(), boxes = [...covered], free = (b: Bounds, r: number) => !boxes.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]) && !busy.some(([x, y]) => x > b[0] - r && x < b[2] + r && y > b[1] - r && y < b[3] + r)
  const area = (W * H) / (402 * 340), write = (s: string, x: number, y: number, color: string) => { ctx.strokeStyle = LAND; ctx.lineWidth = 3.5; ctx.strokeText(s, x, y); ctx.fillStyle = color; ctx.fillText(s, x, y) }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.textAlign = 'center'; ctx.lineJoin = 'round'; ctx.font = '500 11px "Kontur Sans", system-ui, sans-serif'
  let n = 0
  for (const l of parts.flatMap(p => p.g.labels.filter(q => !p.box || (q.x >= p.box[0] && q.x < p.box[2] && q.y >= p.box[1] && q.y < p.box[3]))).sort((a, b) => a.rank - b.rank)) {
    if (n > 14 * area) break; if (seen.has(l.name)) continue
    const x = (l.x - v.x) * v.k + W / 2, y = (l.y - v.y) * v.k + H / 2, w = ctx.measureText(l.name).width / 2 + 6
    if (x - w < 4 || x + w > W - 4 || y < 16 || y > H - 12 || !free([x - w, y - 12, x + w, y + 6], 5)) continue
    seen.add(l.name); boxes.push([x - w, y - 12, x + w, y + 8]); n++; write(l.name, x, y, l.rank < 3 ? '#A9AFC6' : '#7F86A0')
  }
  const deep = v.k > 0.3 ? 5 : v.k > 0.14 ? 4 : v.k > 0.075 ? 3 : v.k > 0.045 ? 1 : 0; if (v.k < 0.03) return
  ctx.font = '500 10px "Kontur Sans", system-ui, sans-serif'; ctx.textBaseline = 'middle'; n = 0
  for (const s of parts.flatMap(p => (p.g.streets ?? []).filter(q => q.rank <= deep)).sort((a, b) => a.rank - b.rank || b.at.length - a.at.length)) {
    if (n > 26 * area) break; if (seen.has(s.name)) continue
    const w = ctx.measureText(s.name).width, q = along(s.at, v, W, H, w); if (!q) continue
    const c = Math.abs(Math.cos(q[2])), i = Math.abs(Math.sin(q[2])), bw = (w * c + 12 * i) / 2 + 3, bh = (w * i + 12 * c) / 2 + 3, b: Bounds = [q[0] - bw, q[1] - bh, q[0] + bw, q[1] + bh]
    if (b[0] < 2 || b[2] > W - 2 || b[1] < 2 || b[3] > H - 2 || !free(b, 2)) continue
    seen.add(s.name); boxes.push(b); n++; ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(q[2]); write(s.name, 0, 0, '#8C93AD'); ctx.restore()
  }
  ctx.textBaseline = 'alphabetic'
}
