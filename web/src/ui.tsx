import { METRICS, pct, type Day, type MetricKey } from '@core'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { back, full, haptic, reduced } from './store'

export const C = { sleep: '#A084FF', recovery: '#C4FF3D', strain: '#3D8BFF', calm: '#2FE6D2', alert: '#FF7A4D', ink: '#EFF1FA', ink2: '#A9AFC6', ink3: '#7F86A0' }
export const STAGE = { awake: '#FF9466', rem: '#2FDCC8', light: '#5B9BFF', deep: '#7A4BF0', asleep: '#5B9BFF' } as const
export const STAGE_NAME = { awake: 'Awake', rem: 'REM sleep', light: 'Light sleep', deep: 'Deep sleep', asleep: 'Asleep' } as const
export const STRESS = { rest: C.calm, low: '#4FA6FF', moderate: '#A084FF', high: C.alert, active: '#3D8BFF', none: '#555C75' } as const
/** Heart-rate zones from cool to hot. The first is grey: it is hardly training. */
export const ZONE = ['#66708F', '#3D8BFF', '#2FE6D2', '#FFC247', '#FF5A3C']
export const ZONE_NAME = ['Very light', 'Light', 'Moderate', 'Hard', 'Maximum']
export const TONE = { good: C.recovery, watch: C.alert, info: C.calm } as const
export const colorOf = (k: MetricKey) => ({ sleepScore: C.sleep, sleepMin: C.sleep, deepMin: C.sleep, remMin: C.sleep, efficiency: C.sleep, recovery: C.recovery, hrv: C.recovery, rhr: C.recovery, rr: C.calm, spo2: C.calm, temp: C.calm, strain: C.strain, load: C.strain, steps: C.strain, activeKcal: C.strain, totalKcal: C.strain, activeMin: C.strain, stress: C.calm, hr: C.alert, weight: C.calm })[k]

export function useSize<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null), [w, set] = useState(0)
  useLayoutEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(() => set(el.clientWidth)); set(el.clientWidth); ro.observe(el); return () => ro.disconnect() }, [])
  return [ref, w]
}
/** Eases a number towards its target so new data moves instead of jumping. */
export function useTween(to: number, ms = 900) {
  const [v, set] = useState(to), cur = useRef(to)
  useEffect(() => {
    if (reduced() || cur.current === to) { cur.current = to; set(to); return }
    const a = cur.current, t0 = performance.now(); let id = 0
    const f = (t: number) => { const x = Math.min(1, (t - t0) / ms), e = 1 - (1 - x) ** 4; cur.current = a + (to - a) * e; set(cur.current); if (x < 1) id = requestAnimationFrame(f) }
    id = requestAnimationFrame(f); return () => cancelAnimationFrame(id)
  }, [to, ms])
  return v
}
export function Count({ value }: { value: number | null }) { const v = useTween(value ?? 0, 1100); return <>{value === null ? '–' : Math.round(v)}</> }

/** Difference to the personal average. Colour only when the direction means something. */
export function Delta({ k, v, avg, label = 'vs your average' }: { k: MetricKey; v: number | null; avg: number | null | undefined; label?: string }) {
  if (v === null || avg == null) return <span className="delta">{v === null ? '' : 'Learning your average'}</span>
  const m = METRICS[k], abs = k === 'temp' || k === 'spo2' || k === 'efficiency' || k === 'rr', d = abs ? v - avg : pct(v, avg), up = d > 0
  const flat = Math.abs(d) < (abs ? 0.1 : 1.5)
  const tone = flat || m.good === 0 ? '' : (m.good > 0) === up ? 'good' : 'watch'
  return <span className={`delta ${tone}`}>{flat ? 'At your average' : <><Arrow up={up} />{abs ? `${Math.abs(d).toFixed(1)}${k === 'temp' ? ' °C' : m.unit === '%' ? ' pts' : ''}` : `${Math.abs(d).toFixed(0)}%`} {label}</>}</span>
}
export const Arrow = ({ up }: { up: boolean }) => <svg className="arr" viewBox="0 0 10 10" width="10" height="10" aria-label={up ? 'up' : 'down'}><path d={up ? 'M5 1.2 9 6H6.2v3H3.800V6H1z' : 'M5 8.800 9 4H6.200V1H3.800v3H1z'} fill="currentColor" /></svg>

export function Seg<T extends string | number>({ items, value, on, label, className = '' }: { items: [T, string][]; value: T; on: (v: T) => void; label: string; className?: string }) {
  return <div className={`seg ${className}`} role="radiogroup" aria-label={label}>{items.map(([v, l]) => <button key={v} role="radio" aria-checked={v === value} onClick={() => { haptic(); on(v) }}>{l}</button>)}</div>
}
/** Top of a detail page */
export function Bar({ title, parent = 'home', children }: { title: string; parent?: string; children?: ReactNode }) { return <header className="bar"><button className="icon" onClick={() => back(parent)} aria-label="Back"><Back /></button><h1>{title}</h1>{children}</header> }
export function Head({ title, children, id }: { title: string; children?: ReactNode; id?: string }) { return <header className="sec"><h2 id={id}>{title}</h2>{children}</header> }

/** Where today sits inside the personal normal range. */
export function RangeTrack({ k, d, color }: { k: MetricKey; d: Day; color: string }) {
  const v = METRICS[k].get(d), b = d.base[k]
  if (v === null || !b) return null
  const s = Math.max(b.sd, 1e-6), at = (x: number) => Math.min(98, Math.max(2, 50 + ((x - b.mean) / s) * 15))
  const p = useTween(at(v)), out = Math.abs(v - b.mean) > s
  return <div className="track" role="img" aria-label={`${full(k, v)}. Your normal range is ${full(k, b.mean - s)} to ${full(k, b.mean + s)}`}>
    <i className="band" style={{ left: `${at(b.mean - s)}%`, right: `${100 - at(b.mean + s)}%` }} /><i className="mid" /><i className={`dot ${out ? 'out' : ''}`} style={{ left: `${p}%`, '--c': color } as CSSProperties} />
    <small style={{ left: `${at(b.mean - s)}%` }}>{full(k, b.mean - s)}</small><small style={{ left: `${at(b.mean + s)}%` }}>{full(k, b.mean + s)}</small>
  </div>
}

export function Sheet({ open, close, title, children }: { open: boolean; close: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close() }, [open])
  return <dialog ref={ref} className="sheet" onClose={close} onClick={e => e.target === ref.current && close()} aria-label={title}>
    {open && <div className="sheetin"><header><h2>{title}</h2><button className="icon" onClick={close} aria-label="Close"><X /></button></header>{children}</div>}
  </dialog>
}
export function Empty({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return <div className="empty"><svg viewBox="0 0 220 90" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <path key={i} style={{ animationDelay: `${i * -0.35}s` }} d={`M0 ${78 - i * 2} C 60 ${78 - i * 2}, 70 ${74 - i * 7}, 110 ${74 - i * 7} S 160 ${78 - i * 2}, 220 ${78 - i * 2}`} />)}</svg><h3>{title}</h3><p>{text}</p>{action}</div>
}
/* ---------- Icons ---------- */
const I = ({ children, s = 26 }: { children: ReactNode; s?: number }) => <svg viewBox="0 0 26 26" width={s} height={s} fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
export const IcHome = () => <I><circle cx="8.800" cy="9.500" r="5.600" /><circle cx="17.200" cy="9.500" r="5.600" /><circle cx="13" cy="16.800" r="5.600" /></I>
export const IcPlan = () => <I><path d="M21.500 9.500A9.500 9.500 0 1 1 13 3.500" /><path d="M13 8v5.500l3.500 2" /><path d="M16.500 4.200A9.500 9.500 0 0 1 19 5.600" strokeWidth="2.600" /></I>
export const IcActivity = () => <I><path d="M5 21c-1.800-3.500 1.500-5.500 4-5.500s5 .8 6.500-1.200-1.500-4-3-5.800S12 4 15.500 4" /><circle cx="19" cy="4" r="2" /><circle cx="6.500" cy="22.500" r="1.200" fill="currentColor" stroke="none" /><path d="M19.500 10v9M22.500 13v4M16.500 18v2.500" opacity=".55" /></I>
export const IcJournal = () => <I><path d="M7 3.500h10.500a2.500 2.500 0 0 1 2.500 2.500v14a2.500 2.500 0 0 1-2.500 2.500H7z" /><path d="M7 3.500v19M4.500 8H7M4.500 13H7M4.500 18H7" /><path d="M11 13l2 2 3.500-4.500" /></I>
export const IcProfile = () => <I><circle cx="13" cy="9" r="4" /><path d="M5 22c.600-4.300 3.800-6.500 8-6.500s7.400 2.200 8 6.500" /></I>
/** Every sport keeps its colour across lists, charts and maps */
export const SPORT = (t: string) => (/run/i.test(t) ? C.strain : /ride|cycl/i.test(t) ? C.calm : /walk|hike/i.test(t) ? '#8FA6FF' : /strength|weights|core|hiit|cross|boot/i.test(t) ? C.alert : /yoga|pilates|stretch|breath/i.test(t) ? C.sleep : /swim|row/i.test(t) ? '#4FC3FF' : C.recovery)
export function SportIcon({ type, s = 22 }: { type: string; s?: number }) {
  const t = type.toLowerCase()
  return <I s={s}>{/run/.test(t) ? <><circle cx="16.500" cy="4.500" r="2" /><path d="M5 11.500l4-3.500 5 1.500-3 6 4 3.500v5M11 15.500l-2 3.500H4.500M14 9.500l2.500 4H21" /></>
    : /ride|cycl/.test(t) ? <><circle cx="6.500" cy="17.500" r="4" /><circle cx="19.500" cy="17.500" r="4" /><path d="M6.500 17.500L10 10h7l2.500 7.500M10 10l4 7.500 3-7.500M8 7.500h3.500M16 7h2.500" /></>
    : /walk|hike/.test(t) ? <><circle cx="14" cy="4.500" r="2" /><path d="M13 9l-1 6 3.500 3.500V23M12 15l-1.500 4L8 23M13 9l-4 2.500V15M13 9l3 3.500 3 1" /></>
    : /strength|weights|core|hiit|cross|boot/.test(t) ? <path d="M4 10v6M7.500 7.500v11M7.500 13h11M18.500 7.500v11M22 10v6" />
    : /yoga|pilates|stretch|breath/.test(t) ? <><circle cx="13" cy="5.500" r="2.200" /><path d="M13 9.500v5M13 14.500c-3 .5-6 2-8.500 5.500h17c-2.500-3.500-5.500-5-8.500-5.500zM13 11L8.500 15M13 11l4.500 4" /></>
    : /swim|row/.test(t) ? <><path d="M3 16c2.500 0 2.500 1.700 5 1.700S10.500 16 13 16s2.500 1.700 5 1.700S20.500 16 23 16M3 20.500c2.500 0 2.500 1.700 5 1.700s2.500-1.700 5-1.700 2.500 1.700 5 1.700 2.500-1.700 5-1.700" /><path d="M6 12.500l6-3.500 4 3.500" /><circle cx="19" cy="9.500" r="2" /></>
    : <><circle cx="13" cy="13" r="8.500" /><path d="M13 8v5l3.500 2" /></>}</I>
}
export const Check = () => <I s={16}><path d="M5 14l5.500 5.500L21 8" strokeWidth="2.600" /></I>
export const Plus = () => <I s={22}><path d="M13 5v16M5 13h16" /></I>
export const Expand = () => <I s={20}><path d="M15.500 4.500h6v6M10.500 21.500h-6v-6M21.500 4.500l-7 7M4.500 21.500l7-7" /></I>
export const Back = () => <I s={24}><path d="M16 5l-8 8 8 8" /></I>
export const X = () => <I s={22}><path d="M6 6l14 14M20 6L6 20" /></I>
export const Chev = () => <I s={18}><path d="M10 5l8 8-8 8" /></I>
