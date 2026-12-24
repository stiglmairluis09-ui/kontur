/**
 * Statistics. One period drives every chart of a page, and all of them share one grid: seven days,
 * thirty days, 26 weeks or twelve months as columns. A tap on a column shows its value and leads there.
 */
import { averageOf, compare, HOUR, kindOf, mean, METRICS, MIN, nums, pageOf, rangeOf, sd, slotsOf, strainFit, strainTop, type Day, type MetricKey, type Slot, type Span } from '@core'
import { scaleLinear } from 'd3-scale'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { date, dur, full, haptic, parts, store, time, useDay, useStore } from '../store'
import { Arrow, Back, C, colorOf, gap, LEVEL, levelOf, recColor, Seg, short, STAGE, STRESS, toneOf, useSize, ZONE, ZONE_NAME } from '../ui'
import { bandPath, path, runs, type P } from './base'

/* ---------- The period ---------- */

export interface Period { span: Span; end: number; slots: Slot[]; set: (span: Span, end: number) => void; open: (s: Slot) => void }
const SPANS: [Span, string][] = [['week', 'Week'], ['month', 'Month'], ['half', '6 months'], ['year', 'Year']]
const BEFORE: Record<Span, string> = { week: 'the week before', month: 'the 30 days before', half: 'the half-year before', year: 'the year before' }
let kept: Span = 'week'

/** Starts with the period that ends on the day you look at */
export function usePeriod(): Period {
  const { days } = useStore(), { i } = useDay(), [span, setSpan] = useState<Span>(kept), [at, setEnd] = useState(i), end = Math.max(0, Math.min(at, days.length - 1))
  useEffect(() => setEnd(i), [i])
  const slots = useMemo(() => slotsOf(days, end, span), [days, end, span]), set = (s: Span, e: number) => { kept = s; setSpan(s); setEnd(e) }
  const open = (s: Slot) => {
    const d = s.days[s.days.length - 1]; if (!d) return
    haptic('soft')
    if (span === 'half') set('week', days.indexOf(d)); else if (span === 'year') set('month', days.indexOf(d)); else { store.pick(d.date); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  }
  return { span, end, slots, set, open }
}
const yr = (t: number) => (new Date(t).getFullYear() === new Date(store.state.now).getFullYear() ? undefined : 'numeric')
export function rangeName(a: number, b: number) {
  const x = new Date(a), y = new Date(b), same = x.getMonth() === y.getMonth() && x.getFullYear() === y.getFullYear()
  return `${date(a, { day: 'numeric', ...(same ? {} : { month: 'short' }) })} – ${date(b, { day: 'numeric', month: 'short', year: yr(b) })}`
}
const slotName = (s: Slot, span: Span) => (span === 'year' ? date(s.from, { month: 'long', year: yr(s.from) }) : span === 'half' ? rangeName(s.from, s.to) : date(s.from, { weekday: 'short', day: 'numeric', month: 'short' }))
export function PeriodBar({ p }: { p: Period }) {
  const { days } = useStore(), prev = pageOf(days, p.end, p.span, -1), next = pageOf(days, p.end, p.span, 1), a = p.slots[0].from, b = p.slots[p.slots.length - 1].to
  const turn = (e: number | null) => { if (e !== null) { haptic(); p.set(p.span, e) } }
  return <div className="period"><Seg label="Period" items={SPANS} value={p.span} on={s => p.set(s, p.end)} />
    <div className="pager"><button className="icon" aria-label="Earlier period" disabled={prev === null} onClick={() => turn(prev)}><Back /></button><b aria-live="polite">{p.span === 'year' ? `${date(a, { month: 'short', year: new Date(a).getFullYear() === new Date(b).getFullYear() ? undefined : 'numeric' })} – ${date(b, { month: 'short', year: 'numeric' })}` : rangeName(a, b)}</b><button className="icon flip" aria-label="Later period" disabled={next === null} onClick={() => turn(next)}><Back /></button></div></div>
}

/* ---------- The grid ---------- */

const FOOT = 40, HEAD = 24
/** Room above the columns, for the values that stand there in the week and year view */
const roof = (p: Period) => (p.span === 'week' || p.span === 'year' ? HEAD : 8)
interface Pick { sel: number | null; pinned: boolean; on: Record<string, unknown> }
/** Tap to select and tap again to let go, drag along the columns, hover with a mouse, arrow keys */
function usePick(p: Period): Pick & { width: (w: number) => void } {
  const [pin, setPin] = useState<number | null>(null), [over, setOver] = useState<number | null>(null), down = useRef<{ x: number; was: number | null; moved: boolean } | null>(null), w = useRef(1), n = p.slots.length, cur = useRef<number | null>(null); cur.current = pin
  useEffect(() => { setPin(null); setOver(null) }, [p.span, p.end])
  const at = (e: PointerEvent) => Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - e.currentTarget.getBoundingClientRect().left) / w.current) * n))), put = (i: number) => { if (i !== cur.current) { haptic(); cur.current = i; setPin(i) } }
  return {
    sel: over ?? pin, pinned: pin !== null, width: v => { w.current = v },
    on: {
      onPointerDown: (e: PointerEvent) => { down.current = { x: e.clientX, was: pin, moved: false }; try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ } put(at(e)) },
      onPointerMove: (e: PointerEvent) => { const d = down.current; if (d) { if (Math.abs(e.clientX - d.x) > 5) d.moved = true; if (d.moved) put(at(e)) } else if (e.pointerType === 'mouse') setOver(at(e)) },
      onPointerUp: (e: PointerEvent) => { const d = down.current; down.current = null; if (d && !d.moved && d.was === at(e)) { setPin(null); setOver(null) } },
      onPointerCancel: () => { down.current = null }, onPointerLeave: () => setOver(null),
      onKeyDown: (e: KeyboardEvent) => { const k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (k) { e.preventDefault(); setPin(i => Math.min(n - 1, Math.max(0, (i ?? (k > 0 ? -1 : n)) + k))) } else if (e.key === 'Escape') setPin(null); else if (e.key === 'Enter' && pin !== null) p.open(p.slots[pin]) },
    },
  }
}
interface Geo { cw: number; bw: number; x: (i: number) => number; op: (i: number) => number; tight: boolean; W: number }
interface PlotProps { p: Period; pick: ReturnType<typeof usePick>; H?: number; name: string; say: (s: Slot) => string; ticks?: [number, string][]; direct?: boolean; children: (g: Geo) => ReactNode }
function Plot({ p, pick, H = 186, name, say, ticks = [], direct: wish = p.span === 'week' || p.span === 'year', children }: PlotProps) {
  // Twelve values side by side need room. On very narrow screens the axis takes over.
  const [ref, W] = useSize<HTMLDivElement>(), direct = wish && !(p.span === 'year' && ticks.length > 0 && W < 315), n = p.slots.length, iw = W - (direct || !ticks.length ? 0 : 38), cw = iw / n, x = (i: number) => cw * (i + 0.5), { sel } = pick, now = store.state.now; pick.width(iw || 1)
  const foot = (s: Slot, i: number): [string, string?] | null => {
    const d = new Date(s.from)
    if (p.span === 'week') return [date(s.from, { weekday: 'short' }), String(d.getDate())]
    if (p.span === 'month') return d.getDay() === 1 && i < n - 1 ? [i < 7 || d.getDate() < 8 ? date(s.from, { day: 'numeric', month: 'short' }) : String(d.getDate())] : null
    if (p.span === 'half') { const e = new Date(s.to); return e.getDate() <= 7 && i < n - 1 ? [date(s.to, { month: 'short' }).slice(0, 3)] : null }
    return [date(s.from, { month: cw < 27 ? 'narrow' : 'short' }).slice(0, 3)]
  }
  return <div ref={ref} className="plot" style={{ height: H }} {...pick.on} tabIndex={0} role="slider" aria-label={name} aria-valuemin={1} aria-valuemax={n} aria-valuenow={(sel ?? n - 1) + 1} aria-valuetext={sel === null ? 'Use the arrow keys to read single values' : `${slotName(p.slots[sel], p.span)}: ${say(p.slots[sel])}`}>
    {W > 0 && <svg width={W} height={H} aria-hidden="true">
      {sel !== null && <rect className="colsel" x={x(sel) - Math.max(cw, 14) / 2} width={Math.max(cw, 14)} y="0" height={H} rx={Math.min(12, cw / 3)} />}
      {!direct && ticks.map(([y, l]) => <g key={l}><line className="lane" x1="0" x2={iw} y1={y} y2={y} /><text className="lanel" x={W} y={y + 4} textAnchor="end">{l}</text></g>)}
      {children({ cw, bw: Math.min(p.span === 'week' ? 30 : 18, Math.max(3, cw * (p.span === 'week' ? 0.58 : 0.66))), x, op: i => (sel === null || sel === i ? 1 : 0.38), tight: p.span === 'year', W: iw })}
      {p.slots.map((s, i) => { const l = foot(s, i); if (!l) return null; const hot = sel === i || (sel === null && p.span === 'week' && s.from <= now && now < s.from + 25 * HOUR); return <g key={s.from}><text className={`tick ${hot ? 'hot' : ''}`} x={Math.max(x(i), l[0].length * 3.4)} y={H - (l[1] ? 21 : 8)} textAnchor="middle">{l[0]}</text>{l[1] && <text className={`tick num ${hot ? 'hot' : ''}`} x={x(i)} y={H - 4} textAnchor="middle">{l[1]}</text>}</g> })}
    </svg>}
  </div>
}
/** A bar that is round at its open end only */
const Bar = ({ x, w, y, y0, fill, op = 1 }: { x: number; w: number; y: number; y0: number; fill: string; op?: number }) => { const h = Math.max(2.5, y0 - y), r = Math.min(5, w / 2.4, h), t = y0 - h; return <path className="barp" d={`M${x - w / 2} ${y0}V${t + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y0}z`} fill={fill} opacity={op} /> }

/* ---------- Heading of a chart ---------- */

function Top({ title, v, u, cap, long, children }: { title: string; v: ReactNode; u?: string; cap: string; long?: boolean; children?: ReactNode }) {
  return <header className={`stat ${long ? 'long' : ''}`}><div><h3>{title}</h3><p>{children}</p></div><div className="val"><b>{v}{u && <small>{u}</small>}</b><span>{cap}</span></div></header>
}
/** `less`: for minutes that are better when they are few */
function Change({ k, now, before, span, less }: { k: MetricKey; now: number | null; before: number | null; span: Span; less?: boolean }) {
  if (now === null || before === null) return <span className="delta">{now === null ? '' : 'No earlier period to compare with'}</span>
  const { text, dir } = gap(k, now, before)
  return <span className={`delta ${toneOf(k, less ? -dir : dir)}`}>{dir ? <><Arrow up={dir > 0} />{text} <em>vs {BEFORE[span]}</em></> : <em>The same as {BEFORE[span]}</em>}</span>
}
const Open = ({ p, s }: { p: Period; s: Slot }) => (s.days.length ? <button className="link" onClick={() => p.open(s)}>{p.span === 'half' ? 'Show this week' : p.span === 'year' ? 'Show this month' : 'Open this day'}</button> : <span className="delta">No data</span>)
const Missing = ({ title, needs }: { title: string; needs: string }) => <div className="statcard"><header className="stat"><div><h3>{title}</h3><p><span className="delta">Nothing recorded in this period. Needs {needs.toLowerCase()}.</span></p></div></header></div>
const Legend = ({ items }: { items: [string, string, string?, string?][] }) => <ul className="legend2">{items.map(([c, l, v, kind]) => <li key={l}><i className={kind} style={{ '--c': c } as React.CSSProperties} />{l}{v && <b>{v}</b>}</li>)}</ul>

/* ---------- One value per day ---------- */

const LINES: MetricKey[] = ['hrv', 'rhr', 'rr', 'spo2', 'temp', 'efficiency', 'weight', 'hr'], SCORES: MetricKey[] = ['recovery', 'sleepScore'], TENSE: MetricKey[] = ['stress', 'nightStress']
const tag = (k: MetricKey, v: number, tight: boolean) => { const u = METRICS[k].unit; return u === 'min' ? (v >= 60 ? `${Math.floor(Math.round(v) / 60)}:${String(Math.round(v) % 60).padStart(2, '0')}` : String(Math.round(v))) : k === 'temp' ? parts(k, v)[0] : METRICS[k].digits ? v.toFixed(METRICS[k].digits) : v >= 10_000 && tight ? `${Math.round(v / 1000)}k` : short(v) }
const axis = (k: MetricKey, v: number) => (METRICS[k].unit === 'min' ? (v % 60 ? `${v} min` : `${v / 60} h`) : v >= 1000 ? `${v / 1000}k` : String(v))
export function Stat({ k, p, title = METRICS[k].name, goal, H }: { k: MetricKey; p: Period; title?: string; goal?: number; H?: number }) {
  const { days } = useStore(), pick = usePick(p), m = METRICS[k], line = LINES.includes(k), c = compare(days, p.slots, p.span, m.get), h = H ?? (line ? 172 : 186), col = colorOf(k)
  const L = p.slots.map(s => ({ s, v: averageOf(s.days, m.get), r: line && (p.span === 'week' || p.span === 'month') && s.days[0] ? rangeOf(k, s.days[0].base[k]) : null })), V = nums(L.map(q => q.v))
  if (!V.length) return <Missing title={title} needs={m.needs} />
  const fit = k === 'strain' && (p.span === 'week' || p.span === 'month'), all = [...V, ...L.flatMap(q => q.r ?? [])], lo = line ? Math.min(...all) : 0, hi = SCORES.includes(k) ? 100 : TENSE.includes(k) ? Math.max(k === 'stress' ? 50 : 30, Math.max(...V) * 1.1) : k === 'strain' ? strainTop(...V, ...(fit ? L.map(q => q.s.days[0]?.target?.[1]) : [])) : Math.max(...all, goal ?? 0), pad = line ? (hi - lo || 1) * 0.14 : 0
  const y = scaleLinear([lo - pad, hi + pad], [h - FOOT, roof(p)]), ticks = y.ticks(3).filter(t => line || t > 0).map((t): [number, string] => [y(t), axis(k, t)]), sel = pick.sel === null ? null : L[pick.sel], [a, u] = parts(k, sel ? sel.v : c.now), color = (v: number) => (k === 'recovery' ? recColor(v) : TENSE.includes(k) ? STRESS[kindOf(v)] : col)
  const days0 = p.slots.flatMap(s => s.days), fits = fit ? days0.map(strainFit).filter(f => f !== 'unknown') : [], hits = goal ? days0.filter(d => (m.get(d) ?? 0) >= goal).length : 0, known = days0.filter(d => m.get(d) !== null).length
  const lv = k === 'recovery' ? days0.reduce((o, d) => { if (d.recovery !== null) o[levelOf(d.recovery)]++; return o }, { good: 0, fair: 0, low: 0 }) : null
  const lvs = TENSE.includes(k) ? (['low', 'medium', 'high'] as const).map(q => days0.filter(d => { const v = m.get(d); return v !== null && kindOf(v) === q }).length) : null
  return <div className="statcard"><Top title={title} v={a} u={u === '%' ? '%' : u} cap={sel ? slotName(sel.s, p.span) : 'average'}>{sel ? <Open p={p} s={sel.s} /> : <Change k={k} {...c} span={p.span} />}</Top>
    <Plot p={p} pick={pick} H={h} name={`${m.name} over time`} ticks={ticks} say={s => full(k, averageOf(s.days, m.get))}>{g => <>
      {line && <Band pts={L.flatMap((q, i) => (q.r ? [{ x: g.x(i), a: y(q.r[0]), b: y(q.r[1]) }] : []))} />}
      {!line && <line className="ground" x1="0" x2={g.W} y1={y(0)} y2={y(0)} />}
      {goal && goal <= hi && <g><line className="goal" x1="0" x2={g.W} y1={y(goal)} y2={y(goal)} /></g>}
      {fit && p.span === 'month' && runs(L.flatMap((q, i) => { const t = q.s.days[0]?.target; return t ? [{ t: i, x: g.x(i), a: y(t[0]), b: y(t[1]) }] : [] }), 1).map(q => <path key={q[0].t} className="fits flat" d={bandPath([{ ...q[0], x: q[0].x - g.cw / 2 }, ...q, { ...q[q.length - 1], x: q[q.length - 1].x + g.cw / 2 }])} />)}
      {fit && p.span === 'week' && L.map((q, i) => { const t = q.s.days[0]?.target; return t && <rect key={i} x={g.x(i) - g.bw / 2 - 4} width={g.bw + 8} y={y(t[1])} height={y(t[0]) - y(t[1])} rx="4" className="fits" opacity={g.op(i)} /> })}
      {line && <path d={path(L.flatMap((q, i) => (q.v === null ? [] : [[g.x(i), y(q.v)] as P])))} fill="none" stroke={col} strokeWidth="2.200" strokeLinejoin="round" opacity={sel ? 0.4 : 0.8} />}
      {L.map((q, i) => { if (q.v === null) return g.cw > 18 ? <circle key={i} cx={g.x(i)} cy={h - FOOT - 5} r="2" className="none" /> : null
        const big = g.cw > 18, show = p.span === 'week' || (p.span === 'year' && g.cw > 26), out = q.r && (q.v < q.r[0] || q.v > q.r[1])
        return <g key={i} opacity={g.op(i)}>{line ? <circle cx={g.x(i)} cy={y(q.v)} r={big ? 5 : pick.sel === i ? 5 : 2.6} fill={out ? C.ink : col} stroke="#000" strokeWidth={big ? 2.5 : 1} /> : <Bar x={g.x(i)} w={g.bw} y={y(q.v)} y0={y(0)} fill={color(q.v)} />}
          {show && <text className={`vtag ${fit && y(0) - y(q.v) > 24 ? 'in' : 'halo'}`} x={g.x(i)} y={y(q.v) + (line ? -12 : fit && y(0) - y(q.v) > 24 ? 17 : -7)} textAnchor="middle">{tag(k, q.v, g.tight)}</text>}</g> })}
    </>}</Plot>
    {lv && <Legend items={[[LEVEL.good, 'Well recovered', `${lv.good}`], [LEVEL.fair, 'Partly', `${lv.fair}`], [LEVEL.low, 'Under-recovered', `${lv.low}`]]} />}
    {lvs && <Legend items={[[STRESS.low, 'Low', `${lvs[0]}`], [STRESS.medium, 'Medium', `${lvs[1]}`], [STRESS.high, 'High', `${lvs[2]}`]]} />}
    {fit && fits.length > 0 && <Legend items={[[C.recovery, `Within your target on ${fits.filter(f => f === 'within').length} of ${fits.length} days`, undefined, 'box']]} />}
    {goal !== undefined && <Legend items={[['', `Goal of ${full(k, goal)} reached on ${hits} of ${known} days`, undefined, 'dash dotted']]} />}
    {line && L.some(q => q.r) && <Legend items={[['#8E97B8', 'Your usual range', undefined, 'box']]} />}
  </div>
}
/** The usual range, stretched to the edges so that it reads as a zone and not as a second line */
function Band({ pts }: { pts: { x: number; a: number; b: number }[] }) {
  if (pts.length < 2) return null
  const w = pts[1].x - pts[0].x, f = pts[0], l = pts[pts.length - 1]
  return <path d={bandPath([{ ...f, x: f.x - w / 2 }, ...pts, { ...l, x: l.x + w / 2 }])} className="band1" />
}

/* ---------- Sleep ---------- */

const clock = (min: number) => { const d = new Date(2026, 0, 5); return time(d.getTime() + min * MIN) }
export function SleepHours({ p }: { p: Period }) {
  const { days } = useStore(), pick = usePick(p), get = METRICS.sleepMin.get, need = (d: Day) => (d.sleep ? d.sleepNeedMin : null), c = compare(days, p.slots, p.span, get), H = 196
  const L = p.slots.map(s => ({ s, v: averageOf(s.days, get), n: averageOf(s.days, need) })), V = nums(L.map(q => q.v)); if (!V.length) return <Missing title="Hours of sleep" needs="Sleep" />
  const hi = Math.max(...V, ...nums(L.map(q => q.n))), y = scaleLinear([0, hi * 1.02], [H - FOOT, roof(p)]), sel = pick.sel === null ? null : L[pick.sel], all = p.slots.flatMap(s => s.days), nd = averageOf(all, need)
  return <div className="statcard"><Top title="Hours of sleep" v={dur((sel ? sel.v : c.now) ?? 0)} cap={sel ? slotName(sel.s, p.span) : 'average'}>{sel ? <Open p={p} s={sel.s} /> : <Change k="sleepMin" {...c} span={p.span} />}</Top>
    <Plot p={p} pick={pick} H={H} name="Hours of sleep against what you needed" say={s => `${dur(averageOf(s.days, get) ?? 0)}, needed ${dur(averageOf(s.days, need) ?? 0)}`} ticks={[240, 480].filter(t => t < hi).map(t => [y(t), `${t / 60} h`])}>{g => <><line className="ground" x1="0" x2={g.W} y1={y(0)} y2={y(0)} />{L.map((q, i) => (q.v === null ? <circle key={i} cx={g.x(i)} cy={y(0) - 5} r="2" className="none" /> : <g key={i} opacity={g.op(i)}><Bar x={g.x(i)} w={g.bw} y={y(q.v)} y0={y(0)} fill={C.sleep} />
      {q.n !== null && <line x1={g.x(i) - g.bw / 2 - 3} x2={g.x(i) + g.bw / 2 + 3} y1={y(q.n)} y2={y(q.n)} className="need1" />}
      {g.cw > 26 && <text className="vtag in" x={g.x(i)} y={y(q.v) + 18} textAnchor="middle">{tag('sleepMin', q.v, true)}</text>}</g>))}</>}</Plot>
    <Legend items={[[C.sleep, 'Asleep', dur((sel ? sel.v : c.now) ?? 0)], [C.ink, 'Needed', dur((sel ? sel.n : nd) ?? 0), 'dash']]} /></div>
}
const KINDS = ['deep', 'rem', 'light', 'awake'] as const, KIND_NAME = { deep: 'Deep', rem: 'REM', light: 'Light', awake: 'Awake' }
export function SleepStages({ p }: { p: Period }) {
  const { days } = useStore(), pick = usePick(p), get = { deep: (d: Day) => d.sleep?.deepMin, rem: (d: Day) => d.sleep?.remMin, light: (d: Day) => d.sleep?.lightMin, awake: (d: Day) => d.sleep?.awakeMin }, both = (d: Day) => (d.sleep?.deepMin != null ? d.sleep.deepMin + (d.sleep.remMin ?? 0) : null)
  const L = p.slots.map(s => ({ s, v: KINDS.map(k => averageOf(s.days, get[k])) })), sums = L.map(q => nums(q.v).reduce((a, b) => a + b, 0)), hi = Math.max(...sums), H = 190; if (!hi || !L.some(q => q.v[0] !== null)) return null
  const y = scaleLinear([0, hi], [H - FOOT, 8]), all = p.slots.flatMap(s => s.days), sel = pick.sel === null ? null : L[pick.sel], avg = sel ? sel.v : KINDS.map(k => averageOf(all, get[k])), c = compare(days, p.slots, p.span, both), v = sel ? averageOf(sel.s.days, both) : c.now
  return <div className="statcard"><Top title="Deep and REM sleep" v={dur(v ?? 0)} cap={sel ? slotName(sel.s, p.span) : 'average'}>{sel ? <Open p={p} s={sel.s} /> : <Change k="deepMin" {...c} span={p.span} />}</Top>
    <Plot p={p} pick={pick} H={H} name="Sleep stages" direct say={s => KINDS.map(k => `${KIND_NAME[k]} ${dur(averageOf(s.days, get[k]) ?? 0)}`).join(', ')}>{g => <>{L.map((q, i) => { let b = 0; return <g key={i} opacity={g.op(i)}>{q.v.map((w, j) => { if (!w) return null; const y1 = y(b), y2 = y(b + w); b += w; return <rect key={j} className="barp" x={g.x(i) - g.bw / 2} width={g.bw} y={y2 + (j ? 0 : 0)} height={Math.max(1.5, y1 - y2 - 2)} rx={Math.min(3, g.bw / 3)} fill={STAGE[KINDS[j]]} /> })}</g> })}</>}</Plot>
    <Legend items={KINDS.map((k, j) => [STAGE[k], KIND_NAME[k], avg[j] == null ? '–' : dur(avg[j]!)])} /></div>
}
export function SleepTimes({ p }: { p: Period }) {
  const pick = usePick(p), bed = (d: Day) => (d.sleep ? (d.sleep.start - d.dayStart) / MIN : null), up = (d: Day) => (d.sleep ? (d.sleep.end - d.dayStart) / MIN : null), H = 214, all = p.slots.flatMap(s => s.days)
  const L = p.slots.map(s => ({ s, a: averageOf(s.days, bed), b: averageOf(s.days, up) })), A = nums(L.map(q => q.a)), B = nums(L.map(q => q.b)); if (!A.length) return null
  const lo = Math.min(...A), hi = Math.max(...B), y = scaleLinear([lo, hi], [24, H - FOOT - 24]), sel = pick.sel === null ? null : L[pick.sel], a = sel ? sel.a : mean(A), b = sel ? sel.b : mean(B), spread = sd(nums(all.map(bed))), n = nums(all.map(bed)).length
  const ticks = Array.from({ length: 9 }, (_, i) => (i - 1) * 180).filter(t => t > lo - 30 && t < hi + 30).map((t): [number, string] => [y(t), clock((t + 1440) % 1440)])
  return <div className="statcard"><Top title="Bed and wake times" long v={a === null ? '–' : `${clock((a + 1440) % 1440)} – ${clock(b!)}`} cap={sel ? slotName(sel.s, p.span) : 'average'}>{sel ? <Open p={p} s={sel.s} /> : n > 3 ? <span className="delta"><em>Your bedtime moves by about {Math.max(5, Math.round(spread / 5) * 5)} min</em></span> : null}</Top>
    <Plot p={p} pick={pick} H={H} name="Bed and wake times" direct={p.span === 'week'} ticks={ticks} say={s => { const q = averageOf(s.days, bed), r = averageOf(s.days, up); return q === null ? 'no sleep recorded' : `${clock((q + 1440) % 1440)} to ${clock(r!)}` }}>{g => <>{L.map((q, i) => q.a !== null && <g key={i} opacity={g.op(i)}><rect className="barp" x={g.x(i) - g.bw / 2} width={g.bw} y={y(q.a)} height={Math.max(3, y(q.b!) - y(q.a))} rx={Math.min(9, g.bw / 2)} fill={C.sleep} />
      {p.span === 'week' && <><text className="vtag sm" x={g.x(i)} y={y(q.a) - 7} textAnchor="middle">{clock((q.a + 1440) % 1440).replace(' ', '')}</text><text className="vtag sm" x={g.x(i)} y={y(q.b!) + 16} textAnchor="middle">{clock(q.b!).replace(' ', '')}</text></>}</g>)}</>}</Plot></div>
}

/* ---------- Strain and stress ---------- */

/** Minutes a day, stacked by zone or level */
function Minutes({ p, title, less, get, colors, names }: { p: Period; title: string; less?: boolean; get: (d: Day, j: number) => number | null | undefined; colors: readonly string[]; names: readonly string[] }) {
  const { days } = useStore(), pick = usePick(p), all = (d: Day) => (get(d, 0) == null ? null : names.reduce((a, _, j) => a + (get(d, j) ?? 0), 0)), L = p.slots.map(s => ({ s, v: names.map((_, j) => averageOf(s.days, d => get(d, j)) ?? 0) })), sums = L.map(q => q.v.reduce((a, b) => a + b, 0)), hi = Math.max(...sums), H = 176; if (!hi) return null
  const y = scaleLinear([0, hi], [H - FOOT, roof(p)]), c = compare(days, p.slots, p.span, all), sel = pick.sel === null ? null : L[pick.sel], avg = sel ? sel.v : names.map((_, j) => averageOf(p.slots.flatMap(s => s.days), d => get(d, j)) ?? 0)
  return <div className="statcard"><Top title={title} v={dur((sel ? sums[pick.sel!] : c.now) ?? 0)} cap={sel ? slotName(sel.s, p.span) : 'a day'}>{sel ? <Open p={p} s={sel.s} /> : <Change k="activeMin" {...c} span={p.span} less={less} />}</Top>
    <Plot p={p} pick={pick} H={H} name={title} ticks={(hi > 180 ? Array.from({ length: 4 }, (_, i) => (i + 1) * ([60, 120, 180, 240].find(s => hi / s < 3.5) ?? 300)).filter(t => t <= hi) : y.ticks(3).filter(t => t > 0)).map(t => [y(t), hi > 180 ? `${t / 60} h` : `${t} min`])} say={s => names.map((n, j) => `${n} ${Math.round(averageOf(s.days, d => get(d, j)) ?? 0)} min`).join(', ')}>{g => <><line className="ground" x1="0" x2={g.W} y1={y(0)} y2={y(0)} />{L.map((q, i) => { let b = 0; return <g key={i} opacity={g.op(i)}>{q.v.map((w, j) => { if (w < 0.5) return null; const y1 = y(b), y2 = y(b + w); b += w; return <rect key={j} className="barp" x={g.x(i) - g.bw / 2} width={g.bw} y={y2} height={Math.max(1.5, y1 - y2 - 1.5)} rx={Math.min(3, g.bw / 3)} fill={colors[j]} /> })}{g.cw > 26 && sums[i] > 0 && <text className="vtag" x={g.x(i)} y={y(sums[i]) - 7} textAnchor="middle">{hi > 180 ? tag('sleepMin', sums[i], true) : Math.round(sums[i])}</text>}</g> })}</>}</Plot>
    <Legend items={names.map((n, j) => [colors[j], n, dur(avg[j])])} /></div>
}
export const ZoneMinutes = ({ p }: { p: Period }) => <Minutes p={p} title="Time in heart-rate zones" get={(d, j) => d.zones?.[j]} colors={ZONE} names={ZONE_NAME} />
/** Time awake at medium and high stress. Low is what is left of the day. */
export const StressMinutes = ({ p }: { p: Period }) => <Minutes p={p} title="Medium and high stress" less get={(d, j) => (d.stress ? [d.stress.mediumMin, d.stress.highMin][j] : null)} colors={[STRESS.medium, STRESS.high]} names={['Medium', 'High']} />
const LEVELS = `linear-gradient(90deg,${LEVEL.good} 0 34%,${LEVEL.fair} 34% 67%,${LEVEL.low} 67%)`
/** What you asked of your body next to what it had to give, on one scale */
export function Pair({ p, title = 'Strain and recovery', plain = false }: { p: Period; title?: string; plain?: boolean }) {
  const pick = usePick(p), H = 184, L = p.slots.map(s => ({ s, r: averageOf(s.days, d => d.recovery), v: averageOf(s.days, d => d.strain) })), y = scaleLinear([0, strainTop(...L.map(q => q.v))], [H - FOOT, roof(p)]), all = p.slots.flatMap(s => s.days); if (!L.some(q => q.r !== null || q.v !== null)) return null
  const sel = pick.sel === null ? null : L[pick.sel], r = sel ? sel.r : averageOf(all, d => d.recovery), v = sel ? sel.v : averageOf(all, d => d.strain), f = (x: number | null) => (x === null ? '–' : String(Math.round(x)))
  return <div className="statcard">{!plain && <header className="stat"><div><h3>{title}</h3><p>{sel ? <Open p={p} s={sel.s} /> : <span className="delta"><em>Side by side on one scale</em></span>}</p></div>{sel && <div className="val"><span>{slotName(sel.s, p.span)}</span></div>}</header>}
    <Plot p={p} pick={pick} H={H} name={title} direct={p.span === 'week'} ticks={[50, 100].map(t => [y(t), String(t)])} say={s => `recovery ${f(averageOf(s.days, d => d.recovery))}, strain ${f(averageOf(s.days, d => d.strain))}`}>{g => { const w = Math.min(16, Math.max(2.5, g.cw * 0.34)), o = w / 2 + 1; return <><line className="ground" x1="0" x2={g.W} y1={y(0)} y2={y(0)} />{L.map((q, i) => <g key={i} opacity={g.op(i)}>
      {q.r !== null && <Bar x={g.x(i) - o} w={w} y={y(q.r)} y0={y(0)} fill={recColor(q.r)} />}{q.v !== null && <Bar x={g.x(i) + o} w={w} y={y(q.v)} y0={y(0)} fill={C.strain} />}
      {p.span === 'week' && <>{q.r !== null && <text className="vtag sm" x={g.x(i) - o} y={y(q.r) - 6} textAnchor="middle">{f(q.r)}</text>}{q.v !== null && <text className="vtag sm" x={g.x(i) + o} y={y(q.v) - 6} textAnchor="middle">{f(q.v)}</text>}</>}</g>)}</> }}</Plot>
    <Legend items={[[sel ? recColor(r) : LEVELS, sel ? 'Recovery' : 'Recovery, average', f(r)], [C.strain, sel ? 'Strain' : 'Strain, average', v === null ? '–' : `${f(v)}%`]]} /></div>
}

/* ---------- Seven days without an axis, for lists ---------- */

export function Mini({ k, days, end }: { k: MetricKey; days: Day[]; end: number }) {
  const W = 78, H = 30, L = Array.from({ length: 7 }, (_, i) => { const d = days[end - 6 + i]; return d ? METRICS[k].get(d) : null }), V = nums(L); if (V.length < 2) return <svg width={W} height={H} aria-hidden="true" />
  const line = LINES.includes(k), lo = line ? Math.min(...V) : 0, hi = Math.max(...V), y = scaleLinear([lo, hi || 1], [H - 4, 4]), x = (i: number) => 5 + (i * (W - 10)) / 6, col = (v: number) => (k === 'recovery' ? recColor(v) : colorOf(k))
  return <svg className="mini" width={W} height={H} aria-hidden="true">{line ? <><path d={path(L.flatMap((v, i) => (v === null ? [] : [[x(i), y(v)] as P])))} fill="none" stroke={colorOf(k)} strokeWidth="2" opacity=".55" />{L.map((v, i) => v !== null && i === 6 && <circle key={i} cx={x(i)} cy={y(v)} r="3.800" fill={colorOf(k)} />)}</> : L.map((v, i) => v !== null && <rect key={i} x={x(i) - 3.500} width="7" y={Math.min(H - 3, y(v))} height={Math.max(3, H - y(v))} rx="2" fill={col(v)} opacity={i === 6 ? 1 : 0.4} />)}</svg>
}
/** The seven days up to one day, for places without a period of their own */
export function sevenDays(days: Day[], i: number): Period { return { span: 'week', end: i, slots: slotsOf(days, i, 'week'), set: () => {}, open: s => { const d = s.days[0]; if (d) { haptic('soft'); store.pick(d.date); window.scrollTo({ top: 0, behavior: 'smooth' }) } } } }
