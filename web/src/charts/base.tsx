import { MIN } from '@core'
import { area, curveMonotoneX, line } from 'd3-shape'
import { useCallback, useEffect, useRef, useState, type PointerEvent as PE } from 'react'
import { haptic, hourLabel, is12, reduced, time } from '../store'

export type P = [number, number]
const ln = line<P>().curve(curveMonotoneX), lnGap = line<P | null>().defined(p => p !== null).x(p => p![0]).y(p => p![1]).curve(curveMonotoneX)
export const path = (p: P[]) => ln(p) ?? ''
export const pathGap = (p: (P | null)[]) => lnGap(p) ?? ''
export const bandPath = (p: { x: number; a: number; b: number }[]) => area<{ x: number; a: number; b: number }>().curve(curveMonotoneX).x(d => d.x).y0(d => d.a).y1(d => d.b)(p) ?? ''
/** Kontur's signature: echo lines between a curve and its ground, like height lines on a map. */
export const echoes = (p: P[], y0: number, n: number) => Array.from({ length: n }, (_, i) => { const k = 1 - (i + 1) / (n + 1); return path(p.map(([x, y]) => [x, y0 + (y - y0) * k])) })
/** Splits a series where readings are missing so no line is drawn across a gap. */
export function runs<T extends { t: number }>(s: T[], maxGap: number): T[][] { const out: T[][] = []; for (const x of s) { const l = out[out.length - 1]; if (l && x.t - l[l.length - 1].t <= maxGap) l.push(x); else out.push([x]) } return out }
/** Longest pause that still counts as continuous: three times the usual spacing, between 10 and 20 minutes. */
export function gapOf(s: { t: number }[]) { const d = s.slice(1).map((x, i) => x.t - s[i].t).sort((a, b) => a - b); return Math.min(20 * MIN, Math.max(10 * MIN, (d[d.length >> 1] ?? 0) * 3)) }
/** Thins a series to about two points per pixel, keeping minimum and maximum of each bucket. */
export function thin<T extends { t: number; v: number }>(s: T[], max: number): T[] {
  if (s.length <= max) return s
  const n = Math.ceil(s.length / (max / 2)), out: T[] = []
  for (let i = 0; i < s.length; i += n) { const b = s.slice(i, i + n); let lo = b[0], hi = b[0]; for (const x of b) { if (x.v < lo.v) lo = x; if (x.v > hi.v) hi = x } out.push(...(lo.t < hi.t ? [lo, hi] : lo === hi ? [lo] : [hi, lo])) }
  return out
}

export interface Swell { t: number; v: number; lo: number; hi: number }
/** One average every four pixels with the range around it, so that hours read as a shape and not as noise. Close up it returns the readings themselves. */
export function swell(s: { t: number; v: number }[], msPerPx: number): Swell[] {
  const w = msPerPx * 4, out: (Swell & { n: number })[] = []; if (w < 90_000) return s.map(q => ({ ...q, lo: q.v, hi: q.v }))
  let k = NaN
  for (const q of s) { const b = Math.floor(q.t / w), o = out[out.length - 1]; if (b !== k) { k = b; out.push({ t: q.t, v: q.v, lo: q.v, hi: q.v, n: 1 }) } else { o.n++; o.t += (q.t - o.t) / o.n; o.v += (q.v - o.v) / o.n; o.lo = Math.min(o.lo, q.v); o.hi = Math.max(o.hi, q.v) } }
  return out
}

/** Pointer and keyboard scrubbing along a time axis. Works the same with mouse, pen, touch and arrow keys. */
export function useScrub(a: number, b: number, left: number, width: number, step: number) {
  const [t, setT] = useState<number | null>(null), [touch, setTouch] = useState(false), down = useRef(false), last = useRef(0), off = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(off.current), [])
  // The values stay for a moment after a touch, then make room again
  const lift = (e: PE) => { down.current = false; clearTimeout(off.current); if (e.pointerType !== 'mouse') off.current = setTimeout(() => setT(null), 2600) }
  const at = useCallback((e: PE) => { const r = e.currentTarget.getBoundingClientRect(); const x = Math.min(1, Math.max(0, (e.clientX - r.left - left) / width)); return a + x * (b - a) }, [a, b, left, width])
  const put = (v: number | null) => { if (v !== null && down.current && Math.abs(v - last.current) > step * 3) { haptic('tick'); last.current = v } setT(v) }
  return {
    t, touch, set: setT,
    on: {
      onPointerDown: (e: PE) => { clearTimeout(off.current); down.current = true; setTouch(e.pointerType !== 'mouse'); if (e.pointerType !== 'mouse') { try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ } } put(at(e)) },
      onPointerMove: (e: PE) => { if (e.pointerType === 'mouse') { setTouch(false); put(at(e)) } else if (down.current) put(at(e)) },
      onPointerUp: lift, onPointerCancel: lift,
      onPointerLeave: (e: PE) => { if (e.pointerType === 'mouse') setT(null) },
      onKeyDown: (e: React.KeyboardEvent) => {
        const k = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0
        if (k) { e.preventDefault(); setT(v => Math.min(b, Math.max(a, (v ?? (a + b) / 2) + k * (e.shiftKey ? 6 : 1)))) }
        if (e.key === 'Escape') setT(null)
      },
    },
  }
}

/** A zoomable, animated window on a domain. */
export function useWindow(full: [number, number], start: [number, number], minSpan: number) {
  const [win, set] = useState(start), cur = useRef(start), id = useRef(0)
  const clamp = useCallback(([a, b]: [number, number]): [number, number] => { const span = Math.min(full[1] - full[0], Math.max(minSpan, b - a)); const m = (a + b) / 2; let s = m - span / 2; s = Math.min(full[1] - span, Math.max(full[0], s)); return [s, s + span] }, [full[0], full[1], minSpan])
  const jump = useCallback((w: [number, number]) => { cancelAnimationFrame(id.current); cur.current = clamp(w); set(cur.current) }, [clamp])
  const fly = useCallback((w: [number, number]) => {
    const a = cur.current, b = clamp(w); if (reduced()) return jump(b)
    cancelAnimationFrame(id.current); const t0 = performance.now()
    const f = (t: number) => { const x = Math.min(1, (t - t0) / 620), e = x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2; cur.current = [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e]; set(cur.current); if (x < 1) id.current = requestAnimationFrame(f) }
    id.current = requestAnimationFrame(f)
  }, [clamp, jump])
  useEffect(() => () => cancelAnimationFrame(id.current), [])
  return { win, jump, fly, cur }
}
/** Pinch with two fingers, ctrl/⌘ + wheel to zoom, sideways wheel to pan. */
export function useZoomGestures(ref: React.RefObject<HTMLElement | SVGElement | null>, w: ReturnType<typeof useWindow>, left: number, width: number) {
  const s = useRef({ w, left, width }); s.current = { w, left, width }
  useEffect(() => {
    const el = ref.current as HTMLElement | null; if (!el) return
    const pts = new Map<number, number>(); let base: { d: number; m: number; win: [number, number] } | null = null
    const zoom = (f: number, at: number) => { const { w } = s.current, [a, b] = w.cur.current, c = a + (b - a) * at; w.jump([c - (c - a) * f, c + (b - c) * f]) }
    const wheel = (e: WheelEvent) => {
      const { left, width, w } = s.current, x = (e.clientX - el.getBoundingClientRect().left - left) / width
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0045), x) }
      else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); const [a, b] = w.cur.current, k = ((b - a) * e.deltaX) / width; w.jump([a + k, b + k]) }
    }
    const dn = (e: PointerEvent) => { if (e.pointerType === 'mouse') return; pts.set(e.pointerId, e.clientX); if (pts.size === 2) { const [p, q] = [...pts.values()]; base = { d: Math.abs(p - q) || 1, m: (p + q) / 2, win: s.current.w.cur.current } } }
    const mv = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e.clientX)
      if (base && pts.size === 2) { const [p, q] = [...pts.values()], { left, width, w } = s.current, r = el.getBoundingClientRect().left + left, [a, b] = base.win, f = base.d / Math.max(20, Math.abs(p - q)), c = a + ((base.m - r) / width) * (b - a), span = (b - a) * f, n = c - (((p + q) / 2 - r) / width) * span; w.jump([n, n + span]) }
    }
    const up = (e: PointerEvent) => { pts.delete(e.pointerId); if (pts.size < 2) base = null }
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('pointerdown', dn); el.addEventListener('pointermove', mv)
    for (const k of ['pointerup', 'pointercancel']) window.addEventListener(k, up as EventListener)
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('pointerdown', dn); el.removeEventListener('pointermove', mv); for (const k of ['pointerup', 'pointercancel']) window.removeEventListener(k, up as EventListener) }
  }, [])
}

const STEPS = [5, 10, 15, 30, 60, 120, 180, 240, 360].map(m => m * MIN)
export function timeTicks(a: number, b: number, width: number) {
  const want = Math.max(2, width / (is12() ? 74 : 62)), step = STEPS.find(s => (b - a) / s <= want) ?? STEPS[STEPS.length - 1], d = new Date(a), base = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), out: { t: number; l: string }[] = []
  for (let t = base + Math.ceil((a - base) / step) * step; t <= b; t += step) out.push({ t, l: step >= 60 * MIN ? (is12() ? hourLabel(new Date(t).getHours()) : time(t)) : time(t) })
  return out
}
/** Small map of the whole domain with a draggable window. */
export function Overview({ d, w, full, label }: { d: string; w: ReturnType<typeof useWindow>; full: [number, number]; label: string }) {
  const ref = useRef<HTMLDivElement>(null), g = useRef<{ x: number; win: [number, number] } | null>(null), span = full[1] - full[0]
  const a = ((w.win[0] - full[0]) / span) * 100, z = ((w.win[1] - full[0]) / span) * 100
  const at = (e: PE) => { const r = ref.current!.getBoundingClientRect(); return full[0] + ((e.clientX - r.left) / r.width) * span }
  const nudge = (k: number) => { const s = w.win[1] - w.win[0]; w.fly([w.win[0] + s * k, w.win[1] + s * k]) }
  return <div ref={ref} className="over" role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(a)}
    onKeyDown={e => { if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(-0.5) } if (e.key === 'ArrowRight') { e.preventDefault(); nudge(0.5) } }}
    onPointerDown={e => { const t = at(e); e.currentTarget.setPointerCapture(e.pointerId); let win = w.win; if (t < win[0] || t > win[1]) { const h = (win[1] - win[0]) / 2; win = [t - h, t + h]; w.jump(win); win = w.cur.current } g.current = { x: t, win } }}
    onPointerMove={e => { if (!g.current) return; const k = at(e) - g.current.x; w.jump([g.current.win[0] + k, g.current.win[1] + k]) }} onPointerUp={() => { g.current = null }} onPointerCancel={() => { g.current = null }}>
    <svg viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true"><path d={d} vectorEffect="non-scaling-stroke" /></svg><i style={{ left: `${a}%`, width: `${z - a}%` }} />
  </div>
}
export const overPath = (p: { t: number; v: number }[], full: [number, number]) => {
  if (p.length < 2) return ''
  let lo = Infinity, hi = -Infinity; for (const q of p) { lo = Math.min(lo, q.v); hi = Math.max(hi, q.v) }
  return path(p.map(q => [((q.t - full[0]) / (full[1] - full[0])) * 1000, 36 - ((q.v - lo) / (hi - lo || 1)) * 32]))
}
