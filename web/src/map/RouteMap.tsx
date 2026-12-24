/** A route on its ground. The small map opens the large one, which moves and zooms like any other map. */
import type { Course, Track } from '@core'
import { useEffect, useMemo, useRef, useState } from 'react'
import { reduced } from '../store'
import { Whole, useSize } from '../ui'
import { gridX, gridY, type Bounds } from './geo'
import { extent, names, paint, useGround, useStreets, type Part, type View } from './ground'
export { useStreets }

const clamp = (v: number, a: number, b: number) => (a > b ? (a + b) / 2 : Math.min(b, Math.max(a, v)))
/** Moves a view so that it does not look past the edge of the ground */
const within = (e: Bounds, q: View, W: number, H: number): View => { const w = W / 2 / q.k, h = H / 2 / q.k; return { k: q.k, x: clamp(q.x, e[0] + w, e[2] - w), y: clamp(q.y, e[1] + h, e[3] - h) } }
const NEAR = 1.2 // pixels per grid step, about the width of a house front

interface Props { k: Track; c: Course; colors: string[]; glow: string; cursor: number | null; onCursor: (i: number | null) => void; height: number; full?: boolean; unitKm: number; attempt?: number; onProblem?: (p: string | null) => void; onRetry?: () => void; onOpen?: () => void }
export function RouteMap({ k, c, colors, glow, cursor, onCursor, height: H, full = false, unitKm, attempt = 0, onProblem, onRetry, onOpen }: Props) {
  const [ref, W] = useSize<HTMLDivElement>(), base = useRef<HTMLCanvasElement>(null), top = useRef<HTMLCanvasElement>(null), dpr = Math.min(3, window.devicePixelRatio || 1)
  const g = useMemo(() => k.lat.map((la, i): [number, number] => [gridX(k.lon[i]), gridY(la)]), [k])
  const bounds = useMemo((): Bounds => { const x = g.map(p => p[0]), y = g.map(p => p[1]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)] }, [g])
  const fit = useMemo((): View | null => { if (!W || !H) return null; const [a, b, x, y] = bounds, px = full ? 40 : 34, py = full ? 110 : 40; return { x: (a + x) / 2, y: (b + y) / 2, k: Math.min((W - px * 2) / Math.max(x - a, 400), (H - py * 2) / Math.max(y - b, 400), 0.6) } }, [bounds, W, H, full])
  // The picture of the ground reaches beyond the screen, so that there is something to see while a finger pulls it in
  const over = full ? 1.6 : 1, BW = Math.round(W * over), BH = Math.round(H * over), sharp = Math.min(dpr, Math.sqrt(12e6 / Math.max(1, BW * BH)))
  const [view, setView] = useState<View | null>(null), [still, setStill] = useState<View | null>(null), edge = extent(), home = useMemo(() => (fit && edge && full ? within(edge, fit, W, H) : fit), [fit, edge]), v = view ?? home, s = still ?? home
  useEffect(() => { setView(null); setStill(null) }, [fit])
  const area = useMemo((): Bounds | null => { if (!s) return null; const w = W / 2 / s.k, h = H / 2 / s.k; return [s.x - w, s.y - h, s.x + w, s.y + h] }, [s, W, H])
  const { parts, loading, problem } = useGround(area, attempt), { on } = useStreets(), [grown, setGrown] = useState(reduced() ? 1 : 0)
  useEffect(() => { onProblem?.(problem) }, [problem])
  useEffect(() => { if (reduced() || !W) { setGrown(1); return } let id = 0; const t0 = performance.now(), f = (t: number) => { const x = Math.min(1, (t - t0) / 1500); setGrown(1 - (1 - x) ** 3); if (x < 1) id = requestAnimationFrame(f) }; id = requestAnimationFrame(f); return () => cancelAnimationFrame(id) }, [k, W > 0])

  /* The ground takes long to draw. While you move the map, only its last picture is moved along, and it is drawn again when the map rests. */
  const drawn = useRef<{ v: View; parts: Part[]; W: number; H: number } | null>(null), busy = useRef(false), rest = useRef<ReturnType<typeof setTimeout>>(undefined), soon = useRef<ReturnType<typeof setTimeout> | null>(null), latest = useRef<{ v: View | null; parts: Part[] }>({ v, parts })
  latest.current = { v, parts }
  /** Buttons, tools and credits lie next to the map in the page and on top of it on the screen */
  const covered = (): Bounds[] => { const el = ref.current, o = el?.getBoundingClientRect(); return el && o ? [...el.parentElement!.querySelectorAll(':scope > :is(.icon, .maptools, .credit, .scale)')].map(e => { const r = e.getBoundingClientRect(), x = (BW - W) / 2 - o.left, y = (BH - H) / 2 - o.top; return [r.left + x - 4, r.top + y - 4, r.right + x + 4, r.bottom + y + 4] }) : [] }
  const draw = () => {
    const cv = base.current, { v, parts } = latest.current; clearTimeout(rest.current); if (soon.current) { clearTimeout(soon.current); soon.current = null }
    if (!cv || !v || !W) return
    const w = Math.round(BW * sharp), h = Math.round(BH * sharp); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h }
    const x = cv.getContext('2d')!; paint(x, parts, v, BW, BH, sharp, clamp((v.k / 0.05) ** 0.45, 0.8, 4.2)); names(x, parts, v, BW, BH, sharp, g.filter((_, i) => i % 3 === 0).map(([a, b]) => [(a - v.x) * v.k + BW / 2, (b - v.y) * v.k + BH / 2]), covered())
    drawn.current = { v, parts, W, H }; cv.style.transform = 'none'; setStill(o => (o === v ? o : v))
  }
  useEffect(() => {
    const cv = base.current, d = drawn.current; if (!cv || !v || !W) return
    if (!d || !busy.current || d.W !== W || d.H !== H) { draw(); return }
    cv.style.transform = `translate(${(d.v.x - v.x) * v.k}px,${(d.v.y - v.y) * v.k}px) scale(${v.k / d.v.k})`
    clearTimeout(rest.current); rest.current = setTimeout(draw, 180)
    // Bare ground comes into view, or new streets have arrived: do not wait until the finger stops
    const bare = Math.abs(v.x - d.v.x) * v.k > (BW * v.k / d.v.k - W) / 2 || Math.abs(v.y - d.v.y) * v.k > (BH * v.k / d.v.k - H) / 2
    if ((bare || d.parts !== parts) && !soon.current) soon.current = setTimeout(draw, bare ? 60 : 240)
  }, [parts, v, W, H])
  useEffect(() => () => { clearTimeout(rest.current); if (soon.current) clearTimeout(soon.current); cancelAnimationFrame(flight.current) }, [])

  const px = useMemo(() => (v ? g.map(([x, y]): [number, number] => [(x - v.x) * v.k + W / 2, (y - v.y) * v.k + H / 2]) : []), [g, v, W, H])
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

  /* ---------- Moving and zooming the large map, and picking a place on the route ---------- */

  const pts = useRef(new Map<number, [number, number]>()), start = useRef<{ v: View; m: [number, number]; d: number } | null>(null), moved = useRef(false), flight = useRef(0), trail = useRef<[number, number, number][]>([]), tap = useRef<[number, number, number] | null>(null)
  const far = fit ? (edge ? Math.max(fit.k * 0.8, W / (edge[2] - edge[0]), H / (edge[3] - edge[1])) : Math.min(fit.k, fit.k * 0.2 + 0.0004)) : 0
  /** Keeps the route within reach, and sample data on the piece of map that comes with it */
  const hold = (q: View): View => {
    const k = clamp(q.k, far, NEAR); if (!fit) return q
    if (edge) return within(edge, { ...q, k }, W, H)
    const m = (Math.max(W, H) * 3) / fit.k; return { k, x: clamp(q.x, bounds[0] - m, bounds[2] + m), y: clamp(q.y, bounds[1] - m, bounds[3] + m) }
  }
  /** The view after zooming to `k` around a point of the screen */
  const zoomed = (q: View, k: number, x: number, y: number): View => { const n = clamp(k, far, NEAR); return hold({ k: n, x: q.x + (x - W / 2) / q.k - (x - W / 2) / n, y: q.y + (y - H / 2) / q.k - (y - H / 2) / n }) }
  const land = () => { busy.current = false; draw() }
  const fly = (to: View) => {
    const from = latest.current.v; if (!from) return; cancelAnimationFrame(flight.current); if (reduced()) { setView(to); return }
    busy.current = true; const t0 = performance.now(), f = (t: number) => { const p = Math.min(1, (t - t0) / 280), e = 1 - (1 - p) ** 3, k = from.k * (to.k / from.k) ** e, q = to.k === from.k ? e : (1 / from.k - 1 / k) / (1 / from.k - 1 / to.k); setView({ k, x: from.x + (to.x - from.x) * q, y: from.y + (to.y - from.y) * q }); if (p < 1) flight.current = requestAnimationFrame(f); else { setView(to); busy.current = false } }
    flight.current = requestAnimationFrame(f)
  }
  /** After a quick swipe the map glides on */
  const glide = () => {
    const l = trail.current, b = l[l.length - 1], a = l.find(q => b && b[2] - q[2] < 90); if (!a || !b || b[2] === a[2] || performance.now() - b[2] > 60 || reduced()) return land()
    let vx = (b[0] - a[0]) / (b[2] - a[2]), vy = (b[1] - a[1]) / (b[2] - a[2]), last = performance.now(); if (Math.hypot(vx, vy) < 0.25) return land()
    const f = (t: number) => { const dt = Math.min(40, t - last), slow = 0.9965 ** dt; last = t; vx *= slow; vy *= slow; const q = latest.current.v; if (!q || Math.hypot(vx, vy) < 0.03) return land(); setView(hold({ k: q.k, x: q.x - (vx * dt) / q.k, y: q.y - (vy * dt) / q.k })); flight.current = requestAnimationFrame(f) }
    flight.current = requestAnimationFrame(f)
  }
  const near = (x: number, y: number) => { let b = -1, m = 28 * 28; px.forEach((p, i) => { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < m) { m = d; b = i } }); return b < 0 ? null : b }
  const local = (e: React.PointerEvent): [number, number] => { const r = ref.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const middle = (p: [number, number][]): [number, number] => [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length], gap = (p: [number, number][]) => Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1])
  const grip = () => { const p = [...pts.current.values()], v = latest.current.v; start.current = v && { v, m: middle(p), d: p.length > 1 ? gap(p) : 0 }; trail.current = [] }
  useEffect(() => {
    const el = ref.current; if (!el || !full) return
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); cancelAnimationFrame(flight.current); busy.current = true; setView(o => { const q = o ?? home; return q && zoomed(q, q.k * Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top) }) }
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel)
  }, [full, fit, W, H])
  const lift = (e: React.PointerEvent) => {
    const p = pts.current.get(e.pointerId); if (!p) return; pts.current.delete(e.pointerId)
    if (!full) { if (!moved.current && e.type === 'pointerup') onOpen?.(); return }
    if (pts.current.size) { grip(); return }
    if (moved.current) { glide(); return }
    busy.current = false; if (e.type !== 'pointerup') return
    const l = tap.current, t = performance.now(); tap.current = [p[0], p[1], t]
    if (l && t - l[2] < 320 && Math.hypot(l[0] - p[0], l[1] - p[1]) < 30 && v) { tap.current = null; fly(zoomed(v, v.k * 2.2, p[0], p[1])) } else onCursor(near(...p))
  }
  const away = !!v && !!home && full && (Math.abs(v.k / home.k - 1) > 0.04 || Math.hypot(v.x - home.x, v.y - home.y) * v.k > 24)
  return <><div ref={ref} className={`map ${full ? 'full' : ''}`} style={{ height: H }} role="img" aria-label={`Route of ${(c.d[c.d.length - 1] / 1000).toFixed(1)} kilometres${on ? ' on a map' : ''}`}
    onPointerDown={e => { cancelAnimationFrame(flight.current); pts.current.set(e.pointerId, local(e)); if (pts.current.size === 1) moved.current = false; if (full) { try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ } grip() } }}
    onPointerMove={e => {
      const p = local(e), o = pts.current.get(e.pointerId)
      if (e.pointerType === 'mouse' && !pts.current.size) { onCursor(near(...p)); return }
      if (!o) return
      if (!full) { if (Math.hypot(p[0] - o[0], p[1] - o[1]) > 9) moved.current = true; return }
      pts.current.set(e.pointerId, p); const s = start.current; if (!s) return
      const q = [...pts.current.values()], m = middle(q); if (!moved.current && q.length < 2 && Math.hypot(m[0] - s.m[0], m[1] - s.m[1]) < 6) return
      moved.current = busy.current = true; trail.current = [...trail.current.slice(-8), [m[0], m[1], performance.now()]]
      const k2 = q.length > 1 && s.d ? clamp((s.v.k * gap(q)) / s.d, far, NEAR) : s.v.k
      setView(hold({ k: k2, x: s.v.x + (s.m[0] - W / 2) / s.v.k - (m[0] - W / 2) / k2, y: s.v.y + (s.m[1] - H / 2) / s.v.k - (m[1] - H / 2) / k2 }))
    }}
    onPointerUp={lift} onPointerCancel={lift} onPointerLeave={e => { if (e.pointerType === 'mouse' && !pts.current.size) onCursor(null) }}>
    <canvas ref={base} style={{ width: BW, height: BH, left: (W - BW) / 2, top: (H - BH) / 2 }} /><canvas ref={top} style={{ width: W, height: H, left: 0, top: 0 }} />
  </div>
    {on && loading && <p className="mapnote" role="status">Loading streets</p>}
    {on && problem && onRetry && <p className="mapnote" role="status">Some streets are missing. <button className="link" onClick={onRetry}>Try again</button></p>}
    {away && <button className="icon whole" aria-label="Show the whole route" onClick={() => home && fly(home)}><Whole /></button>}</>
}

/** Small outline of a route, drawn from the shape stored with the session */
export function RouteGlyph({ shape, color = 'currentColor', at }: { shape: number[]; color?: string; at?: [number, number] | null }) {
  const d = shape.reduce((s, v, i) => s + (i % 2 ? `${v} ` : `${i ? 'L' : 'M'}${v} `), '')
  return <svg className="glyph" viewBox="-8 -8 116 116" aria-hidden="true"><path d={d} fill="none" stroke={color} strokeWidth="13" opacity=".16" strokeLinejoin="round" strokeLinecap="round" /><path d={d} fill="none" stroke={color} strokeWidth="4.500" strokeLinejoin="round" strokeLinecap="round" /><circle cx={shape[0]} cy={shape[1]} r="5" fill="#EFF1FA" />{at && <circle cx={at[0]} cy={at[1]} r="8" fill="#fff" stroke="#000" strokeWidth="3" />}</svg>
}
