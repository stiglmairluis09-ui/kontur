import { dateKey, dayMessage, dayStartOf, mean, METRICS, nextStep, nums, word, type Day, type DayRecords, type MetricKey, type StressBin } from '@core'
import { scaleLinear } from 'd3-scale'
import { useId, useMemo, type ReactNode } from 'react'
import { echoes, gapOf, path, runs, thin, type P } from '../charts/base'
import { StressRiver } from '../charts/Timeline'
import { RingHero } from '../stage/Stage'
import type { RingKey } from '../stage/engine'
import { date, dur, grp, parts, time, usePlan, useStore } from '../store'
import { C, Chev, colorOf, Delta, Empty, Head, IcPlan, SportIcon, useSize } from '../ui'
import { frequent, openDay, TagChips } from './Journal'

/** What stands behind each ring, in the order of the rings */
function RingFacts({ d, goalMin }: { d: Day | undefined; goalMin: number }) {
  if (!d) return null
  const L: [RingKey, string, string][] = []
  if (d.sleep) L.push(['sleep', `${dur(d.sleep.asleepMin)} asleep`, `${Math.round((d.sleep.asleepMin / goalMin) * 100)}% of your goal`])
  if (d.hrv !== null || d.rhr !== null) L.push(['recovery', d.hrv !== null ? `HRV ${Math.round(d.hrv)} ms` : `Resting ${d.rhr} bpm`, d.hrv !== null && d.rhr !== null ? `Resting ${d.rhr} bpm` : ''])
  if (d.strain !== null) L.push(['strain', `${d.activeMin ?? 0} active min`, d.target ? `Fits ${d.target[0]} to ${d.target[1]}` : ''])
  return <ul className="ringfacts">{L.map(([k, a, b]) => <li key={k} style={{ '--c': C[k] } as React.CSSProperties}><b>{a}</b><span>{b}</span></li>)}</ul>
}
export function SyncPill({ onDemo }: { onDemo: () => void }) {
  const { status, now } = useStore(); if (!status) return null
  const demo = status.kind === 'demo', t = status.lastSync
  const text = status.sync === 'syncing' ? 'Syncing' : status.sync === 'error' ? 'Sync failed' : t ? (demo ? `Sample data, ${time(t)}` : `Synced ${now - t < 90_000 ? 'just now' : now - t < 86_400_000 ? time(t) : date(t, { day: 'numeric', month: 'short' })}`) : 'Not synced yet'
  return <button className={`pill ${status.sync}`} onClick={onDemo}><i />{text}</button>
}
export function greeting(now: number, name: string) { const h = new Date(now).getHours(); return `Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}${name ? `, ${name}` : ''}` }

export function Home({ wide, bins, records, onStatus }: { wide: boolean; bins: StressBin[]; records: DayRecords | null | undefined; onStatus: () => void }) {
  const { days, settings, now, status } = useStore(), d = days[days.length - 1], msg = dayMessage(d)
  return <>
    <header className="top home">
      <div className="toprow"><p>{greeting(now, settings.name || (status?.kind === 'demo' ? 'Mika' : ''))}<br /><span>{date(now)}</span></p><SyncPill onDemo={onStatus} /></div>
      <h1>{msg.title}</h1>
    </header>
    {!wide && <RingHero d={d} />}
    <RingFacts d={d} goalMin={settings.goals.sleepMin} />
    <Next />
    <StressBlock d={d} bins={bins} records={records} />
    <section><Head title="Right now" /><Cells d={d} days={days} r={records} /></section>
    <Quick />
  </>
}
/** The one thing that comes next, from the plan */
function Next() {
  const { days, now } = useStore(), { plan, options } = usePlan(), n = nextStep(days[days.length - 1], plan, options, now); if (!n || !plan) return null
  const sport = n.option?.from === 'you' ? n.option.name.toLowerCase() : 'training', left = (plan.bed - now) / 60_000, [a, b] = n.minutes ?? [0, 0]
  const [title, text] = n.kind === 'train' ? [sport === 'training' ? `Room for ${a} to ${b} minutes of training` : `Room for a ${sport} of ${a} to ${b} minutes`, 'That would bring strain into the range that fits today.'] : n.kind === 'enough' ? ['Enough strain for today', `Lights out at ${time(plan.bed)} helps you recover.`] : n.kind === 'light' ? ['Keep it light today', `A walk is plenty. Lights out at ${time(plan.bed)} brings you closer to a normal night.`] : left > 0 ? [`Lights out at ${time(plan.bed)}`, `In ${dur(left)}. You need about ${dur(plan.needMin)} of sleep before ${time(plan.wake)}.`] : ['Time to sleep', `Every half hour now comes off the ${dur(plan.needMin)} you need.`]
  return <a className="next" href="#plan"><span>{n.kind === 'train' && n.option?.from === 'you' ? <SportIcon type={n.option.name} s={26} /> : <IcPlan />}</span><span><b>{title}</b><small>{text}</small></span><Chev /></a>
}
function Quick() {
  const { journal, now } = useStore(), t = openDay(now, journal), key = dateKey(t), entry = journal.find(j => j.date === key), tags = useMemo(() => frequent(journal, 5), [journal.length])
  return <section><Head title={t === dayStartOf(now) ? 'How was today?' : 'How was yesterday evening?'}><a className="more" href="#journal">Journal<Chev /></a></Head><p className="quiet">{entry ? 'Noted. Change it here at any time.' : 'Tap what applies. Kontur then shows you what it does to your recovery.'}</p><TagChips tags={tags} day={key} entry={entry} none /></section>
}

function StressBlock({ d, bins, records }: { d: Day | undefined; bins: StressBin[]; records: DayRecords | null | undefined }) {
  const s = d?.stress
  return <section className="stress"><Head title="Stress"><a className="more" href="#stress">Timeline<Chev /></a></Head>
    {!d || !records || !s ? records === undefined ? <div className="wait" /> : <Empty title="No stress estimate yet" text="Kontur needs heart rate from the waking day to estimate stress. Allow heart rate, and HRV for a closer estimate." action={<a className="btn" href="#profile">Check permissions</a>} />
      : <a className="riverlink" href="#stress" aria-label="Open the stress timeline">
        <div className="now"><b>{Math.round(s.current!)}</b><p><strong>{word.stress(s.current)}{word.stress(s.current) === 'Rested' ? '' : ' stress'} right now</strong><br />Estimated from heart rate{records.hrv.length ? ' and HRV' : ''}</p></div>
        <StressRiver bins={bins} r={records} d={d} />
        <dl className="facts"><div><dt>Day average</dt><dd>{Math.round(s.avg!)}</dd></div><div><dt>Calmest</dt><dd>{Math.round(s.low!.score)}<small> at {time(s.low!.t)}</small></dd></div><div><dt>Highest</dt><dd>{Math.round(s.high!.score)}<small> at {time(s.high!.t)}</small></dd></div><div><dt>Rest phases</dt><dd>{dur(s.restMin)}</dd></div></dl>
      </a>}
  </section>
}

/* ---------- Measurement cluster ---------- */

type Draw = (W: number, H: number, id: string) => ReactNode
function Plot({ draw, h = 46 }: { draw: Draw; h?: number }) { const [ref, W] = useSize<HTMLDivElement>(), id = useId(); return <div ref={ref} className="spark" style={{ height: h }} aria-hidden="true">{W > 0 && <svg width={W} height={h}>{draw(W, h, id)}</svg>}</div> }

/** Fourteen days against the personal range; the last dot is today */
const nights = (days: Day[], k: MetricKey): Draw => (W, H) => {
  const s = days.slice(-14).map(d => ({ v: METRICS[k].get(d), b: d.base[k] })), v = nums(s.flatMap(q => [q.v, q.b && q.b.mean - q.b.sd, q.b && q.b.mean + q.b.sd])); if (v.length < 3) return null
  const x = scaleLinear([0, 13], [4, W - 7]), y = scaleLinear([Math.min(...v), Math.max(...v)], [H - 6, 7]), b = s[13].b, p = s.map((q, i) => (q.v === null ? null : ([x(i), y(q.v)] as P))).filter((q): q is P => !!q), l = p[p.length - 1], out = s[13].v !== null && b && Math.abs(s[13].v! - b.mean) > b.sd * 1.25
  return <>{b && <rect x="0" width={W} y={y(b.mean + b.sd)} height={Math.max(2, y(b.mean - b.sd) - y(b.mean + b.sd))} rx="5" fill={colorOf(k)} opacity=".12" />}<path d={path(p)} fill="none" stroke={colorOf(k)} strokeWidth="1.800" opacity=".85" /><circle cx={l[0]} cy={l[1]} r="4" fill={colorOf(k)} />{out && <circle className="ping" cx={l[0]} cy={l[1]} r="6" style={{ stroke: colorOf(k) }} />}</>
}
const live = (r: DayRecords | null | undefined): Draw => (W, H) => {
  if (!r?.hr.length) return null
  const e = r.hr[r.hr.length - 1].t, s = r.hr.filter(q => q.t > e - 4 * 3_600_000), v = s.map(q => q.v), x = scaleLinear([e - 4 * 3_600_000, e], [0, W - 8]), y = scaleLinear([Math.min(...v) - 4, Math.max(...v) + 2], [H - 4, 6]), g = runs(s, gapOf(s)).map(q => thin(q, W).map(t => [x(t.t), y(t.v)] as P)), l = s[s.length - 1]
  return <>{g.map((p, i) => <g key={i}>{echoes(p, H, 6).map((d, j) => <path key={j} d={d} fill="none" stroke={C.alert} strokeWidth=".8" opacity={0.42 - j * 0.06} />)}<path d={path(p)} fill="none" stroke={C.alert} strokeWidth="2" /></g>)}<circle className="ping" cx={x(l.t)} cy={y(l.v)} r="6" style={{ stroke: C.alert }} /><circle cx={x(l.t)} cy={y(l.v)} r="4" fill={C.ink} /></>
}
const hourly = (r: DayRecords | null | undefined, k: 'steps' | 'activeKcal'): Draw => (W, H) => {
  if (!r?.[k].length) return null
  const h = Array.from({ length: 24 }, () => 0); for (const q of r[k]) h[new Date(q.start).getHours()] += q.v
  const m = Math.max(...h), w = W / 24
  return <>{h.map((v, i) => <rect key={i} x={i * w + 1} width={Math.max(1.5, w - 3)} y={H - Math.max(2.5, (v / m) * (H - 4))} height={Math.max(2.5, (v / m) * (H - 4))} rx={Math.min(3, w / 3)} fill={C.strain} opacity={v ? 0.45 + 0.55 * (v / m) : 0.2} />)}</>
}

export function Cells({ d, days, r, keys }: { d: Day | undefined; days: Day[]; r: DayRecords | null | undefined; keys?: MetricKey[] }) {
  const { settings } = useStore()
  if (!d) return null
  const show = (k: MetricKey) => !keys || keys.includes(k), g = settings.goals
  const cell = (k: MetricKey, name: string, v: number | null, draw: Draw, opt: { span?: boolean; extra?: ReactNode; h?: number; avg?: number | null } = {}) => {
    if (!show(k)) return null
    const [a, u] = parts(k, v), b = d.base[k], z = v !== null && b && k !== 'hr' && k !== 'steps' && k !== 'activeKcal' && k !== 'totalKcal' && k !== 'activeMin' ? Math.abs(v - b.mean) / Math.max(b.sd, 1e-6) : 0
    if (v === null) return <a key={k} className={`cell off ${opt.span ? 'span' : ''}`} href="#profile"><h3>{name}</h3><p>{k === 'spo2' || k === 'temp' ? 'Your source does not share this, or it is not allowed yet.' : `Allow ${METRICS[k].needs.toLowerCase()} to see this.`}</p><span className="more">Check permissions</span></a>
    return <a key={k} className={`cell ${opt.span ? 'span' : ''} ${z > 1.25 ? 'hot' : ''}`} href={`#metric-${k}`} style={{ '--c': colorOf(k) } as React.CSSProperties}><h3>{name}</h3><p className="val">{a}{u && <small>{u}</small>}</p><Plot draw={draw} h={opt.h} />{opt.extra ?? <Delta k={k} v={v} avg={opt.avg !== undefined ? opt.avg : b?.mean} />}</a>
  }
  const goal = (v: number | null, t: number, unit: string) => <span className="delta">{v === null ? '' : `${Math.round((v / t) * 100)}% of your ${grp(t)}${unit} goal`}</span>
  // Totals of an unfinished day are compared with the goal, not with full days
  return <div className="cells">
    {cell('hr', 'Heart rate', d.hrLast?.v ?? null, live(r), { span: true, h: 62, extra: <span className="delta">{d.hrLast && `Measured at ${time(d.hrLast.t)}. Last four hours shown.`}</span> })}
    {cell('hrv', 'HRV', d.hrv, nights(days, 'hrv'))}{cell('rhr', 'Resting heart rate', d.rhr, nights(days, 'rhr'))}
    {cell('steps', 'Steps', d.steps, hourly(r, 'steps'), { span: true, h: 54, extra: goal(d.steps, g.steps, ' step') })}
    {cell('activeMin', 'Active minutes', d.activeMin, nights(days, 'activeMin'), { extra: goal(d.activeMin, g.activeMin, ' min') })}{cell('activeKcal', 'Active calories', d.activeKcal, hourly(r, 'activeKcal'), { extra: goal(d.activeKcal, g.activeKcal, ' kcal') })}
    {cell('rr', 'Respiratory rate', d.rr, nights(days, 'rr'))}{cell('spo2', 'Blood oxygen', d.spo2, nights(days, 'spo2'))}
    {cell('temp', 'Skin temperature', d.skinTempDelta, nights(days, 'temp'), { extra: <span className="delta">{d.bodyTemp !== null ? `Body temperature ${d.bodyTemp.toFixed(1)} °C` : 'Change from your usual'}</span> })}{cell('totalKcal', 'Total calories', d.totalKcal, (W, H) => { const v = days.slice(-14).map(q => q.totalKcal ?? 0), m = Math.max(...v, 1), w = W / 14; return <>{v.map((q, i) => <rect key={i} x={i * w + 1} width={w - 3} y={H - (q / m) * (H - 4)} height={(q / m) * (H - 4)} rx="3" fill={C.strain} opacity={i === 13 ? 1 : 0.35} />)}</> }, { extra: <span className="delta">{`Usually ${grp(mean(nums(days.slice(-31, -1).map(q => q.totalKcal))) ?? 0)} by midnight`}</span> })}
  </div>
}
