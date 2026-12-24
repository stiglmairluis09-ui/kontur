import { METRICS, pct, rangeOf, type Day, type MetricKey } from '@core'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { back, full, grp, haptic, reduced } from './store'

export const C = { sleep: '#A084FF', recovery: '#C4FF3D', strain: '#3D8BFF', calm: '#2FE6D2', alert: '#FF7A4D', ink: '#EFF1FA', ink2: '#A9AFC6', ink3: '#7F86A0' }
export const STAGE = { awake: '#FF9466', rem: '#2FDCC8', light: '#5B9BFF', deep: '#7A4BF0', asleep: '#5B9BFF' } as const
export const STAGE_NAME = { awake: 'Awake', rem: 'REM sleep', light: 'Light sleep', deep: 'Deep sleep', asleep: 'Asleep' } as const
export const STRESS = { low: C.calm, medium: '#FFC247', high: C.alert, active: '#3D8BFF', none: '#555C75' } as const
/** Heart-rate zones from cool to hot. The first is grey: it is hardly training. */
export const ZONE = ['#66708F', '#3D8BFF', '#2FE6D2', '#FFC247', '#FF5A3C']
export const ZONE_NAME = ['Zone 1', 'Zone 2', 'Zone 3', 'Zone 4', 'Zone 5'], ZONE_FEEL = ['Very light', 'Light', 'Moderate', 'Hard', 'Maximum']
/** Recovery wears the colour of its level, everywhere */
export const LEVEL = { good: '#C4FF3D', fair: '#FFC247', low: '#FF7A4D' } as const
export const levelOf = (r: number | null) => (r === null || r >= 70 ? 'good' : r >= 45 ? 'fair' : 'low')
export const recColor = (r: number | null) => LEVEL[levelOf(r)]
export const TONE = { good: C.recovery, watch: C.alert, info: C.calm } as const
export const colorOf = (k: MetricKey) => ({ sleepScore: C.sleep, sleepMin: C.sleep, deepMin: C.sleep, remMin: C.sleep, efficiency: C.sleep, recovery: C.recovery, hrv: C.recovery, rhr: C.recovery, rr: C.calm, spo2: C.calm, temp: C.calm, strain: C.strain, load: C.strain, steps: C.strain, activeKcal: C.strain, totalKcal: C.strain, activeMin: C.strain, stress: C.calm, nightStress: C.calm, hr: C.alert, weight: C.calm })[k]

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
    const f = (t: number) => { const x = Math.min(1, Math.max(0, (t - t0) / ms)), e = 1 - (1 - x) ** 4; cur.current = a + (to - a) * e; set(cur.current); if (x < 1) id = requestAnimationFrame(f) }
    id = requestAnimationFrame(f); return () => cancelAnimationFrame(id)
  }, [to, ms])
  return v
}
export function Count({ value }: { value: number | null }) { const v = useTween(value ?? 0, 1100); return <>{value === null ? '–' : Math.round(v)}</> }

const POINTS: MetricKey[] = ['sleepScore', 'recovery', 'strain', 'stress', 'nightStress', 'hrv', 'rhr', 'rr', 'spo2', 'temp', 'efficiency', 'weight', 'hr']
/** A difference in the unit that reads best: points and beats as they are, large counts in per cent */
export function gap(k: MetricKey, now: number, ref: number): { text: string; dir: -1 | 0 | 1 } {
  const d = now - ref, m = METRICS[k], own = POINTS.includes(k) || m.unit === 'min', v = own ? Math.abs(d) : Math.abs(pct(now, ref)), dig = own ? m.digits : 0
  if (Number(v.toFixed(dig)) === 0 || (!own && v < 1.5) || (m.unit === 'min' && v < 3)) return { text: '', dir: 0 }
  return { text: !own ? `${v.toFixed(0)}%` : m.unit === 'min' ? `${v >= 60 ? `${Math.floor(v / 60)} h ${Math.round(v % 60)}` : Math.round(v)} min` : `${v.toFixed(dig)}${m.unit === '%' ? '%' : m.unit ? ` ${m.unit}` : ''}`, dir: d > 0 ? 1 : -1 }
}
export const toneOf = (k: MetricKey, dir: number) => (!dir || !METRICS[k].good ? '' : METRICS[k].good === dir ? 'good' : 'watch')
/** Difference to what is usual for you. Coloured only when the direction means something. */
export function Delta({ k, v, avg, label = 'from usual' }: { k: MetricKey; v: number | null; avg: number | null | undefined; label?: string }) {
  if (v === null || avg == null) return <span className="delta">{v === null ? '' : 'Still learning what is usual'}</span>
  const { text, dir } = gap(k, v, avg)
  return <span className={`delta ${toneOf(k, dir)}`}>{dir ? <><Arrow up={dir > 0} />{text} {label}</> : 'As usual'}</span>
}
export const Arrow = ({ up }: { up: boolean }) => <svg className="arr" viewBox="0 0 10 8" width="10" height="8" aria-label={up ? 'up' : 'down'}><path d={up ? 'M5 .6 9.600 7.400H.4z' : 'M5 7.400 .4.600h9.200z'} fill="currentColor" /></svg>
/** Number and unit, the unit smaller */
export const Num = ({ v, u }: { v: ReactNode; u?: string }) => <>{v}{u && <small>{u}</small>}</>
/** Large counts for tight places: 11.5k */
export const short = (v: number) => (v >= 10_000 ? `${(v / 1000).toFixed(1)}k` : grp(v))

export function Seg<T extends string | number>({ items, value, on, label, className = '' }: { items: [T, string][]; value: T; on: (v: T) => void; label: string; className?: string }) {
  return <div className={`seg ${className}`} role="radiogroup" aria-label={label}>{items.map(([v, l]) => <button key={v} role="radio" aria-checked={v === value} onClick={() => { haptic(); on(v) }}>{l}</button>)}</div>
}
/** Top of a detail page */
export function Bar({ title, parent = 'home', children }: { title: string; parent?: string; children?: ReactNode }) { return <header className="bar"><button className="icon" onClick={() => back(parent)} aria-label="Back"><Back /></button><h1>{title}</h1>{children}</header> }
export function Head({ title, children, id }: { title: string; children?: ReactNode; id?: string }) { return <header className="sec"><h2 id={id}>{title}</h2>{children}</header> }

/** Where a value sits inside your usual range */
export function RangeTrack({ k, d, color }: { k: MetricKey; d: Day; color: string }) {
  const v = METRICS[k].get(d), b = d.base[k], r = rangeOf(k, b)
  if (v === null || !b || !r) return null
  const s = (r[1] - r[0]) / 2 || 1, at = (x: number) => Math.min(97, Math.max(3, 50 + ((x - (r[0] + r[1]) / 2) / s) * 30))
  const p = useTween(at(v)), out = v < r[0] || v > r[1]
  return <div className="track" role="img" aria-label={`${full(k, v)}. Your usual range is ${full(k, r[0])} to ${full(k, r[1])}`}>
    <i className="band" style={{ left: `${at(r[0])}%`, right: `${100 - at(r[1])}%` }} /><i className="mid" style={{ left: `${at(b.mean)}%` }} /><i className={`dot ${out ? 'out' : ''}`} style={{ left: `${p}%`, '--c': color } as CSSProperties} />
    <small style={{ left: `${at(r[0])}%` }}>{full(k, r[0])}</small><small style={{ left: `${at(r[1])}%` }}>{full(k, r[1])}</small>
  </div>
}

/** Opens a dialog and gives it the focus itself. Otherwise its first button would light up as if it had been chosen. */
export function show(d: HTMLDialogElement) { d.tabIndex = -1; d.showModal(); d.focus({ preventScroll: true }) }
export function Sheet({ open, close, title, children }: { open: boolean; close: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) show(d); if (!open && d.open) d.close() }, [open])
  return <dialog ref={ref} className="sheet" onClose={close} onClick={e => e.target === ref.current && close()} aria-label={title}>
    {open && <div className="sheetin"><header><h2>{title}</h2><button className="icon" onClick={close} aria-label="Close"><X /></button></header>{children}</div>}
  </dialog>
}
export function Empty({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return <div className="empty"><svg viewBox="0 0 220 90" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <path key={i} style={{ animationDelay: `${i * -0.35}s` }} d={`M0 ${78 - i * 2} C 60 ${78 - i * 2}, 70 ${74 - i * 7}, 110 ${74 - i * 7} S 160 ${78 - i * 2}, 220 ${78 - i * 2}`} />)}</svg><h3>{title}</h3><p>{text}</p>{action}</div>
}
/* ---------- Icons ---------- */
const I = ({ children, s = 26 }: { children: ReactNode; s?: number }) => <svg viewBox="0 0 26 26" width={s} height={s} fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
export const IcHome = () => <I><circle cx="13" cy="13" r="8.600" opacity=".4" /><path d="M13 4.400a8.600 8.600 0 1 1-8.180 5.940" strokeWidth="2.800" /></I>
export const IcHealth = () => <I><path d="M13 22S3.800 16.600 3.800 10.200A4.900 4.900 0 0 1 13 7.900a4.900 4.900 0 0 1 9.200 2.300C22.200 16.600 13 22 13 22z" /><path d="M7.500 13h3l1.500-3 2.200 5.500 1.400-2.500h3" /></I>
export const IcMore = () => <I><path d="M4.500 7.500h17M4.500 13h17M4.500 18.500h11" /></I>
export const IcMoon = ({ s = 22 }: { s?: number }) => <I s={s}><path d="M21.500 15.600A9 9 0 0 1 10.400 4.500a9 9 0 1 0 11.100 11.100z" /></I>
export const IcSync = () => <I s={18}><path d="M21 11.500a8.300 8.300 0 0 0-14.500-3.700L4 10.500M4 5v5.500h5.500M5 14.500a8.300 8.300 0 0 0 14.500 3.700l2.500-2.700M22 21v-5.500h-5.500" strokeWidth="2.200" /></I>
export const IcEdit = () => <I s={18}><path d="M4 8h9M19 8h3M4 18h3M13 18h9" strokeWidth="2.200" /><circle cx="16" cy="8" r="2.800" strokeWidth="2.200" /><circle cx="10" cy="18" r="2.800" strokeWidth="2.200" /></I>
export const IcReport = () => <I><path d="M4 22h18M6.500 18v-5M13 18V5M19.500 18V9" strokeWidth="2.600" /></I>
export const IcBreath = () => <I><circle cx="13" cy="13" r="3" /><circle cx="13" cy="13" r="6.500" opacity=".7" /><circle cx="13" cy="13" r="10" opacity=".4" /></I>
export const IcSource = () => <I><path d="M9 3.500v5M17 3.500v5M6 8.500h14v4a7 7 0 0 1-14 0zM13 19.500v3.500" /></I>
export const IcGoal = () => <I><circle cx="13" cy="13" r="9.500" /><circle cx="13" cy="13" r="5" /><circle cx="13" cy="13" r="1" fill="currentColor" /></I>
export const IcDisplay = () => <I><rect x="3.500" y="5" width="19" height="13" rx="3" /><path d="M9.500 22h7" /></I>
export const IcLock = () => <I><rect x="5" y="11.500" width="16" height="11" rx="3" /><path d="M8.500 11.500V8a4.500 4.500 0 0 1 9 0v3.500" /></I>
export const IcInfo = () => <I><circle cx="13" cy="13" r="9.500" /><path d="M13 12v6M13 8v.2" strokeWidth="2.200" /></I>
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
/** Back to the whole route */
export const Whole = () => <I s={20}><path d="M4 9.500V6a2 2 0 0 1 2-2h3.500M16.500 4H20a2 2 0 0 1 2 2v3.500M22 16.500V20a2 2 0 0 1-2 2h-3.500M9.500 22H6a2 2 0 0 1-2-2v-3.500" /><circle cx="13" cy="13" r="3" fill="currentColor" stroke="none" /></I>
export const X = () => <I s={22}><path d="M6 6l14 14M20 6L6 20" /></I>
export const Chev = () => <I s={18}><path d="M10 5l8 8-8 8" /></I>
