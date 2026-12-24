import { reserve, STRESS_BIN, word, type Day, type DayRecords } from '@core'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { haptic, reduced, useStore } from '../store'
import { C, Chev, Count, levelOf, recColor } from '../ui'
import { Engine, place, RINGS, type Box, type Circle, type RingKey, type Vitals } from './engine'

interface Ctx { engine: Engine | null; failed: boolean; slot: (el: HTMLElement | null, focus: RingKey | null) => void }
const StageCtx = createContext<Ctx>({ engine: null, failed: false, slot: () => {} })
export const useStage = () => useContext(StageCtx)

const depthOf = { awake: 0, rem: 0.36, light: 0.55, asleep: 0.55, deep: 1 } as const
export function vitals(d: Day | undefined, r: DayRecords | null | undefined, stress: number | null, maxHr: number): Vitals {
  const night = new Float32Array(256), day = new Float32Array(256)
  const s = r?.sleep.reduce<DayRecords['sleep'][number] | null>((a, b) => (!a || b.end - b.start > a.end - a.start ? b : a), null)
  if (s) {
    const raw = Array.from({ length: 256 }, (_, i) => { const t = s.start + ((i + 0.5) / 256) * (s.end - s.start); return depthOf[s.stages.find(g => t >= g.start && t < g.end)?.stage ?? 'awake'] })
    for (let i = 0; i < 256; i++) { let a = 0, w = 0; for (let j = -9; j <= 9; j++) { const v = raw[i + j]; if (v === undefined) continue; const k = Math.exp(-(j * j) / 26); a += v * k; w += k } night[i] = a / w }
  }
  if (r && r.hr.length && d) {
    const a = s && s.end > r.dayStart ? s.end : r.dayStart, b = r.hr[r.hr.length - 1].t, n = new Float32Array(256), rest = d.rhr ?? d.base.rhr?.mean ?? 60
    for (const h of r.hr) { if (h.t < a) continue; const i = Math.min(255, Math.floor(((h.t - a) / Math.max(b - a, STRESS_BIN)) * 256)); day[i] += Math.max(0, reserve(h.v, rest, maxHr) - 0.06); n[i]++ }
    for (let i = 0; i < 256; i++) if (n[i]) day[i] = Math.min(1, day[i] / n[i])
  }
  const b = d?.base.hrv
  return { scores: [d?.sleepScore ?? null, d?.recovery ?? null, d?.strain ?? null], level: levelOf(d?.recovery ?? null), stress, hr: d?.hrLast?.v ?? null, rhr: d?.rhr ?? null, rr: d?.rr ?? null, fit: d?.target && d.strain !== null ? [d.target[0] / 100, d.target[1] / 100] : null, hrvLevel: d?.hrv && b ? Math.min(1, Math.max(0.05, 0.5 + (d.hrv - b.mean) / Math.max(b.sd, 1) / 4)) : 0.35, night, day }
}

/** Owns the single canvas. Pages only place a slot; the rings travel to wherever it is. */
export function StageHost({ data, className, children }: { data: Vitals; className?: string; children: ReactNode }) {
  const cv = useRef<HTMLCanvasElement>(null), [engine, setEngine] = useState<Engine | null>(null), [failed, setFailed] = useState(false)
  const cur = useRef<{ el: HTMLElement | null; focus: RingKey | null }>({ el: null, focus: null })
  const { settings, phase } = useStore(), shown = useRef(false)
  const measure = () => {
    if (!engine || !cv.current) return
    const { el, focus } = cur.current
    if (!el) { engine.setView(null, null); return }
    const a = cv.current.getBoundingClientRect(), b = el.getBoundingClientRect()
    engine.setView({ x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height }, focus)
  }
  const m = useRef(measure); m.current = measure
  // The first paint belongs to the data. The living rings take over a moment later.
  useEffect(() => { if (phase !== 'ready' || engine || failed) return; const id = setTimeout(() => { try { setEngine(new Engine(cv.current!)) } catch { setFailed(true) } }, 90); return () => clearTimeout(id) }, [phase, engine, failed])
  useEffect(() => () => engine?.destroy(), [engine])
  useEffect(() => {
    if (!engine || !cv.current) return
    const c = cv.current, fit = () => { engine.resize(c.clientWidth, c.clientHeight); m.current() }
    const ro = new ResizeObserver(fit); ro.observe(c); fit()
    const io = new IntersectionObserver(([e]) => engine.setHidden(!e.isIntersecting || document.hidden)); io.observe(c)
    const vis = () => engine.setHidden(document.hidden); document.addEventListener('visibilitychange', vis)
    const mq = matchMedia('(prefers-reduced-motion: reduce)'), mo = () => { engine.still = reduced(); engine.wake() }; mo(); mq.addEventListener('change', mo)
    return () => { ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', vis); mq.removeEventListener('change', mo) }
  }, [engine])
  useEffect(() => { if (engine) { engine.still = reduced(); engine.wake() } }, [engine, settings.motion])
  useEffect(() => { if (!engine) return; engine.setVitals(data); if (!shown.current) { shown.current = true; engine.settle() } }, [engine, data])
  const slot = useRef<Ctx['slot']>((el, focus) => { cur.current = { el, focus }; m.current() }).current
  return <StageCtx.Provider value={{ engine, failed, slot }}><canvas ref={cv} className={`stage ${className ?? ''}`} aria-hidden="true" />{children}</StageCtx.Provider>
}

const LABEL: Record<RingKey, string> = { sleep: 'Sleep', recovery: 'Recovery', strain: 'Strain' }
/** Three rings side by side with their scores, or one large ring when `focus` is set. */
export function RingHero({ d, focus = null }: { d: Day | undefined; focus?: RingKey | null }) {
  const ref = useRef<HTMLDivElement>(null), { slot, engine, failed } = useStage(), [box, setBox] = useState<Box | null>(null)
  useLayoutEffect(() => {
    const el = ref.current!, f = () => { setBox({ x: 0, y: 0, w: el.clientWidth, h: el.clientHeight }); slot(el, focus) }
    const ro = new ResizeObserver(f); ro.observe(el); f(); return () => ro.disconnect()
  }, [focus, engine])
  useEffect(() => () => slot(null, null), [])
  const p = box && place(box), vals: Record<RingKey, number | null> = { sleep: d?.sleepScore ?? null, recovery: d?.recovery ?? null, strain: d?.strain ?? null }
  const say: Record<RingKey, string> = { sleep: word.sleep(vals.sleep), recovery: word.recovery(vals.recovery), strain: d?.stale ? 'Being calculated again' : word.strain(vals.strain) }
  return <div ref={ref} className={`hero ${focus ? 'focus' : ''}`}>
    {box && p && <FlatRings gone={!!engine} vals={vals} c={focus ? [p.focus] : p.rings} keys={focus ? [focus] : RINGS} w={box.w} h={box.h} />}
    {p && !focus && RINGS.map((k, i) => { const c = p.rings[i]; return <a key={k} className="ring" href={`#${k}`} onClick={() => { haptic('soft'); engine?.pulse(i) }} style={{ left: c.x - c.r, top: c.y - c.r, width: c.r * 2, height: c.r * 2, '--r': `${c.r}px` } as React.CSSProperties} aria-label={`${LABEL[k]} ${vals[k] === null ? 'no data' : `${vals[k]}${k === 'strain' ? ' per cent' : ''}`}, ${say[k]}. Open details`}>
      <b className={vals[k] === null ? 'none' : ''}><Count value={vals[k]} />{k === 'strain' && vals[k] !== null && <small>%</small>}</b><strong>{LABEL[k]}<Chev /></strong></a> })}
    {p && focus && <div className="focusnum" style={{ top: p.focus.y }}><b><Count value={vals[focus]} />{focus === 'strain' && vals[focus] !== null && <small>%</small>}</b><span>{say[focus]}</span></div>}
  </div>
}
/** What stands there until the canvas has drawn its first frame, and for browsers without WebGL2 */
function FlatRings({ gone, vals, c, keys, w, h }: { gone: boolean; vals: Record<RingKey, number | null>; c: Circle[]; keys: RingKey[]; w: number; h: number }) {
  return <svg className={`flat ${gone ? 'gone' : ''}`} width={w} height={h} aria-hidden="true">{keys.map((k, i) => <g key={k} fill="none" stroke={k === 'recovery' ? recColor(vals[k]) : C[k]} transform={`rotate(-90 ${c[i].x} ${c[i].y})`}>
    <circle cx={c[i].x} cy={c[i].y} r={c[i].r} opacity=".25" strokeWidth="1.500" /><circle cx={c[i].x} cy={c[i].y} r={c[i].r} strokeWidth="6" strokeLinecap="round" pathLength={100} strokeDasharray={`${Math.min(100, vals[k] ?? 0)} 100`} /></g>)}</svg>
}
