/** A route on its ground. The ground is drawn from vector data in Kontur's own colours, never from finished map images. */
import type { Course, Track } from '@core'
import { useEffect, useMemo, useRef, useState } from 'react'
import { sampleGround } from '../sample/pack'
import { reduced, store, useStore } from '../store'
import { useSize } from '../ui'
import { decodeTile, gridX, gridY, tilesFor, type Bounds, type Fill, type Ground, type Line } from './geo'

const LAND = '#06080D'
const FILLS: [Fill, string][] = [['town', '#10121B'], ['green', '#0B1A12'], ['park', '#0A150F'], ['water', '#0D2A4D']]
const LINES: [Line, string, number, number[]?][] = [['stream', '#12335A', 0.8], ['river', '#17497F', 2.6], ['road3', '#3C5247', 0.8, [2.4, 2.4]], ['road2', '#2A3245', 0.9], ['road1', '#3B435A', 1.3], ['road0', '#5B6480', 2.1], ['rail', '#39405A', 1.1, [5, 3]]]

/* ---------- Loading ---------- */

const tiles = new Map<string, Promise<Ground | null>>()
async function bytes(b64: string) {
  const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  // Map servers send tiles compressed. Usually the phone has unpacked them already.
  return b[0] === 0x1f && b[1] === 0x8b ? new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : b
}
/** Sample data brings its own map. On the phone the shell fetches tiles, because this page has no network access. */
export function useStreets() { const { status, settings } = useStore(), demo = status?.kind === 'demo'; return { can: demo || !!store.native(), on: demo || settings.streets } }
function useGround(b: Bounds | null, attempt: number) {
  const kind = useStore().status?.kind, { on } = useStreets(), key = b?.map(Math.round).join()
  const [g, set] = useState<Ground[]>([]), [failed, setFailed] = useState(false)
  useEffect(() => {
    set([]); setFailed(false); if (!b || !on) return
    if (kind === 'demo') { set([sampleGround()]); return }
    const n = store.native(); if (!n) return
    let live = true; const got: Ground[] = []
    const all = tilesFor(b).map(async t => {
      const id = `${t.z}/${t.x}/${t.y}`; let p = tiles.get(id)
      if (!p) { p = n.call<string | null>({ type: 'tile', ...t }).then(async d => (d ? decodeTile(await bytes(d), t.z, t.x, t.y) : null)); tiles.set(id, p); p.catch(() => tiles.delete(id)) }
      const q = await p.catch(() => undefined); if (q && live) { got.push(q); set([...got]) } return q !== undefined
    })
    void Promise.all(all).then(r => { if (live && r.length && !r.some(Boolean)) setFailed(true) })
    return () => { live = false }
  }, [key, on, kind, attempt])
  return { ground: g, on, failed }
}

/* ---------- Drawing the ground ---------- */

interface Paths { ox: number; oy: number; fill: Map<Fill, Path2D>; line: Map<Line, Path2D> }
const paths = new WeakMap<Ground, Paths>()
function pathsOf(g: Ground): Paths {
  const old = paths.get(g); if (old) return old
  // Canvas works in single precision, so coordinates are kept close to a local origin
  const any = Object.values(g.lines)[0]?.[0] ?? Object.values(g.fills)[0]?.[0], ox = g.box?.[0] ?? any?.[0] ?? 0, oy = g.box?.[1] ?? any?.[1] ?? 0, p: Paths = { ox, oy, fill: new Map(), line: new Map() }
  const trace = (l: ArrayLike<number>[], close: boolean) => { const q = new Path2D(); for (const a of l) { q.moveTo(a[0] - ox, a[1] - oy); for (let i = 2; i < a.length; i += 2) q.lineTo(a[i] - ox, a[i + 1] - oy); if (close) q.closePath() } return q }
  for (const [k, l] of Object.entries(g.fills)) p.fill.set(k as Fill, trace(l, true)); for (const [k, l] of Object.entries(g.lines)) p.line.set(k as Line, trace(l, false))
  paths.set(g, p); return p
}
export interface View { x: number; y: number; k: number }
let hatch: CanvasPattern | null = null
function hatched(ctx: CanvasRenderingContext2D, dpr: number) {
  if (hatch) return hatch
  const c = document.createElement('canvas'), s = Math.round(5 * dpr); c.width = c.height = s; const x = c.getContext('2d')!; x.strokeStyle = 'rgba(150,230,120,.12)'; x.lineWidth = Math.max(1, dpr * 0.6); x.beginPath(); x.moveTo(0, s / 2); x.lineTo(s, s / 2); x.stroke()
  return (hatch = ctx.createPattern(c, 'repeat'))
}
function paint(ctx: CanvasRenderingContext2D, ground: Ground[], v: View, W: number, H: number, dpr: number, fit: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = LAND; ctx.fillRect(0, 0, W * dpr, H * dpr)
  const grow = Math.min(3.4, Math.max(0.8, Math.sqrt(v.k / fit))), near = v.k > 0.045
  for (const g of ground) {
    const p = pathsOf(g), at = () => ctx.setTransform(v.k * dpr, 0, 0, v.k * dpr, ((p.ox - v.x) * v.k + W / 2) * dpr, ((p.oy - v.y) * v.k + H / 2) * dpr)
    ctx.save()
    if (g.box) { const a = Math.round(((g.box[0] - v.x) * v.k + W / 2) * dpr), b = Math.round(((g.box[1] - v.y) * v.k + H / 2) * dpr), c = Math.round(((g.box[2] - v.x) * v.k + W / 2) * dpr), d = Math.round(((g.box[3] - v.y) * v.k + H / 2) * dpr); if (c < 0 || d < 0 || a > W * dpr || b > H * dpr) { ctx.restore(); continue } ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.rect(a, b, c - a, d - b); ctx.clip() }
    at()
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
function names(ctx: CanvasRenderingContext2D, ground: Ground[], v: View, W: number, H: number, dpr: number, busy: [number, number][]) {
  const seen = new Set<string>(), boxes: Bounds[] = [], all = ground.flatMap(g => g.labels).sort((a, b) => a.rank - b.rank)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.font = '500 11px "Kontur Sans", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.lineJoin = 'round'
  for (const l of all) {
    if (seen.has(l.name) || boxes.length > 14) continue
    const x = (l.x - v.x) * v.k + W / 2, y = (l.y - v.y) * v.k + H / 2, w = ctx.measureText(l.name).width / 2 + 6
    if (x - w < 4 || x + w > W - 4 || y < 16 || y > H - 12 || boxes.some(b => x - w < b[2] && x + w > b[0] && y - 12 < b[3] && y + 8 > b[1]) || busy.some(([a, b]) => Math.abs(a - x) < w + 5 && Math.abs(b - y + 4) < 13)) continue
    seen.add(l.name); boxes.push([x - w, y - 12, x + w, y + 8])
    ctx.strokeStyle = LAND; ctx.lineWidth = 3.5; ctx.strokeText(l.name, x, y); ctx.fillStyle = l.rank < 3 ? '#A9AFC6' : '#7F86A0'; ctx.fillText(l.name, x, y)
  }
}

/* ---------- The map ---------- */

interface Props { k: Track; c: Course; colors: string[]; glow: string; cursor: number | null; onCursor: (i: number | null) => void; height: number; full?: boolean; unitKm: number; attempt?: number; onFail?: (failed: boolean) => void }
export function RouteMap({ k, c, colors, glow, cursor, onCursor, height, full = false, unitKm, attempt = 0, onFail }: Props) {
  const [ref, W] = useSize<HTMLDivElement>(), base = useRef<HTMLCanvasElement>(null), top = useRef<HTMLCanvasElement>(null), H = height, dpr = Math.min(3, window.devicePixelRatio || 1)
  const g = useMemo(() => k.lat.map((la, i): [number, number] => [gridX(k.lon[i]), gridY(la)]), [k])
  const bounds = useMemo((): Bounds => { const x = g.map(p => p[0]), y = g.map(p => p[1]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)] }, [g])
  const fit = useMemo((): View | null => { if (!W || !H) return null; const [a, b, x, y] = bounds, px = full ? 40 : 34, py = full ? 110 : 40; return { x: (a + x) / 2, y: (b + y) / 2 - (full ? 0 : 0), k: Math.min((W - px * 2) / Math.max(x - a, 400), (H - py * 2) / Math.max(y - b, 400), 0.6) } }, [bounds, W, H, full])
  const area = useMemo((): Bounds | null => { if (!fit) return null; const w = W / 2 / fit.k, h = H / 2 / fit.k; return [fit.x - w, fit.y - h, fit.x + w, fit.y + h] }, [fit, W, H])
  const { ground, on, failed } = useGround(area, attempt), [view, setView] = useState<View | null>(null), v = view ?? fit, [grown, setGrown] = useState(reduced() ? 1 : 0)
  useEffect(() => { setView(null) }, [fit])
  useEffect(() => { onFail?.(failed) }, [failed])
  useEffect(() => { if (reduced() || !W) { setGrown(1); return } let id = 0; const t0 = performance.now(), f = (t: number) => { const x = Math.min(1, (t - t0) / 1500); setGrown(1 - (1 - x) ** 3); if (x < 1) id = requestAnimationFrame(f) }; id = requestAnimationFrame(f); return () => cancelAnimationFrame(id) }, [k, W > 0])

  const px = useMemo(() => (v ? g.map(([x, y]): [number, number] => [(x - v.x) * v.k + W / 2, (y - v.y) * v.k + H / 2]) : []), [g, v, W, H])
  useEffect(() => {
    const cv = base.current; if (!cv || !v || !fit || !W) return
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr) }
    const x = cv.getContext('2d')!; paint(x, ground, v, W, H, dpr, fit.k); names(x, ground, v, W, H, dpr, px.filter((_, i) => i % 3 === 0))
  }, [ground, v, W, H, px])
  useEffect(() => {
    const cv = top.current; if (!cv || !px.length || !W) return
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr) }
    const x = cv.getContext('2d')!, n = Math.max(1, Math.floor(grown * (px.length - 1))), line = (a: number, b: number) => { x.beginPath(); x.moveTo(px[a][0], px[a][1]); for (let i = a + 1; i <= b; i++) x.lineTo(px[i][0], px[i][1]) }
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H); x.lineJoin = x.lineCap = 'round'
    line(0, n); x.strokeStyle = 'rgba(0,0,0,.6)'; x.lineWidth = 9; x.stroke()
    // The glow is one stroke, so that it does not pile up where pieces meet
    line(0, cursor === null ? n : Math.max(1, Math.min(n, cursor))); x.strokeStyle = glow; for (const [w, al] of [[17, 0.09], [10, 0.16]]) { x.lineWidth = w; x.globalAlpha = al; x.stroke() }
    // Neighbouring points of one colour are drawn together
    for (let a = 0; a < n; ) { let b = a + 1; while (b < n && colors[b] === colors[a]) b++; line(a, b); x.strokeStyle = colors[a]; x.lineWidth = 4.2; x.globalAlpha = cursor !== null && a >= cursor ? 0.3 : 1; x.stroke(); a = b }
    x.globalAlpha = 1
    const step = [1, 2, 5, 10].find(s => c.d[c.d.length - 1] / 1000 / unitKm / s <= 9) ?? 10
    x.font = '600 10px "Kontur Sans", system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'
    let q = 1; for (let i = 1; i <= n; i++) if (c.d[i] >= q * step * unitKm * 1000) { const [a, b] = px[i]; x.beginPath(); x.arc(a, b, 8.5, 0, 7); x.fillStyle = '#05060A'; x.fill(); x.strokeStyle = 'rgba(239,241,250,.55)'; x.lineWidth = 1; x.stroke(); x.fillStyle = '#EFF1FA'; x.fillText(String(q * step * unitKm), a, b + 0.5); q++ }
    const dot = (i: number, r: number, f: string, s: string) => { x.beginPath(); x.arc(px[i][0], px[i][1], r, 0, 7); x.fillStyle = f; x.fill(); x.strokeStyle = s; x.lineWidth = 2.5; x.stroke() }
    if (n >= px.length - 1) dot(px.length - 1, 5.5, '#05060A', '#EFF1FA'); else dot(n, 5, '#fff', colors[n])
    dot(0, 5.5, '#EFF1FA', '#05060A')
    if (cursor !== null) { const i = Math.min(cursor, px.length - 1); x.beginPath(); x.arc(px[i][0], px[i][1], 17, 0, 7); x.fillStyle = 'rgba(255,255,255,.18)'; x.fill(); dot(i, 7.5, '#fff', '#05060A') }
  }, [px, colors, glow, cursor, grown, W, H])

  /* Pick a place on the route; in the large view also move and zoom */
  const pts = useRef(new Map<number, [number, number]>()), start = useRef<{ v: View; m: [number, number]; d: number } | null>(null), moved = useRef(false)
  const near = (x: number, y: number) => { let b = -1, m = 28 * 28; px.forEach((p, i) => { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < m) { m = d; b = i } }); return b < 0 ? null : b }
  const local = (e: React.PointerEvent): [number, number] => { const r = ref.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const grip = () => { const p = [...pts.current.values()], m: [number, number] = [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length]; start.current = v && { v, m, d: p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0 } }
  useEffect(() => {
    const el = ref.current; if (!el || !full) return
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(), x = e.clientX - r.left - W / 2, y = e.clientY - r.top - H / 2; setView(o => { const q = o ?? fit; if (!q || !fit) return o; const k2 = Math.min(1.2, Math.max(fit.k * 0.6, q.k * Math.exp(-e.deltaY * 0.0022))); return { k: k2, x: q.x + x / q.k - x / k2, y: q.y + y / q.k - y / k2 } }) }
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel)
  }, [full, fit, W, H])
  return <div ref={ref} className={`map ${full ? 'full' : ''}`} style={{ height: H }} role="img" aria-label={`Route of ${(c.d[c.d.length - 1] / 1000).toFixed(1)} kilometres${on ? ' on a map' : ''}`}
    onPointerDown={e => { pts.current.set(e.pointerId, local(e)); moved.current = false; if (full) { try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ } grip() } }}
    onPointerMove={e => {
      const p = local(e)
      if (e.pointerType === 'mouse' && !pts.current.size) { onCursor(near(...p)); return }
      if (!pts.current.has(e.pointerId)) return
      pts.current.set(e.pointerId, p); const s = start.current; if (!full || !s || !fit) return
      const q = [...pts.current.values()], m: [number, number] = [q.reduce((a, r) => a + r[0], 0) / q.length, q.reduce((a, r) => a + r[1], 0) / q.length]
      if (Math.hypot(m[0] - s.m[0], m[1] - s.m[1]) > 6 || q.length > 1) moved.current = true
      const k2 = q.length > 1 && s.d ? Math.min(1.2, Math.max(fit.k * 0.6, (s.v.k * Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1])) / s.d)) : s.v.k
      setView({ k: k2, x: s.v.x + (s.m[0] - W / 2) / s.v.k - (m[0] - W / 2) / k2, y: s.v.y + (s.m[1] - H / 2) / s.v.k - (m[1] - H / 2) / k2 })
    }}
    onPointerUp={e => { const p = pts.current.get(e.pointerId); pts.current.delete(e.pointerId); if (full && pts.current.size) grip(); if (p && !moved.current) onCursor(near(...p)) }}
    onPointerCancel={e => { pts.current.delete(e.pointerId) }} onPointerLeave={e => { if (e.pointerType === 'mouse' && !pts.current.size) onCursor(null) }}>
    <canvas ref={base} style={{ width: W, height: H }} /><canvas ref={top} style={{ width: W, height: H }} />
  </div>
}

/** Small outline of a route, drawn from the shape stored with the session */
export function RouteGlyph({ shape, color = 'currentColor', at }: { shape: number[]; color?: string; at?: [number, number] | null }) {
  const d = shape.reduce((s, v, i) => s + (i % 2 ? `${v} ` : `${i ? 'L' : 'M'}${v} `), '')
  return <svg className="glyph" viewBox="-8 -8 116 116" aria-hidden="true"><path d={d} fill="none" stroke={color} strokeWidth="13" opacity=".16" strokeLinejoin="round" strokeLinecap="round" /><path d={d} fill="none" stroke={color} strokeWidth="4.500" strokeLinejoin="round" strokeLinecap="round" /><circle cx={shape[0]} cy={shape[1]} r="5" fill="#EFF1FA" />{at && <circle cx={at[0]} cy={at[1]} r="8" fill="#fff" stroke="#000" strokeWidth="3" />}</svg>
}
