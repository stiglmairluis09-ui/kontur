/** Start screen: three rings, what the day asks for, what is in it, the week, and the measurements you chose. */
import { addDays, dateKey, dayAt, dayMessage, dayReview, dayStartOf, kindOf, METRICS, nextStep, rangeText, strainFit, strainTop, vitalsOf, vitalTone, weekGoals, word, type Day, type DayRecords, type MetricKey, type StressBin, type Vital } from '@core'
import { useState, type CSSProperties } from 'react'
import { Mini, Pair, sevenDays } from '../charts/Stats'
import { StressRiver } from '../charts/Timeline'
import { DayBar, Fresh } from '../day'
import { RingHero } from '../stage/Stage'
import { date, dur, full, haptic, parts, store, time, useDay, usePlan, useStore } from '../store'
import { Arrow, C, Chev, gap, Head, IcEdit, IcJournal, IcMoon, IcPlan, IcProfile, Plus, Sheet, SPORT, SportIcon, STRESS, TONE, toneOf } from '../ui'
import { headline, titleOf } from './Activity'
import { Notice } from './Connect'
import { openDay } from './Journal'

const css = (c: string) => ({ '--c': c }) as CSSProperties
export const SHORT = (k: MetricKey) => (k === 'hrv' ? 'HRV' : k === 'stress' ? 'Stress' : METRICS[k].name)
/** Counts that are still growing today cannot be compared with whole days yet */
const GROWING: MetricKey[] = ['steps', 'activeKcal', 'totalKcal', 'activeMin', 'load', 'strain']

export function Home({ bins, records }: { bins: StressBin[]; records: DayRecords | null | undefined }) {
  const { days, settings, status } = useStore(), { d, i, today, upto } = useDay(); if (!d) return null
  const name = settings.name || (status?.kind === 'demo' ? 'Mika' : '')
  return <>
    <DayBar left={<a className="avatar" href="#more" aria-label="Profile and settings">{name ? name[0].toUpperCase() : <IcProfile />}</a>} right={<Fresh />} />
    <h1 className="vh">{today ? 'Today' : date(d.dayStart)}</h1><RingHero d={d} />
    <Notice />
    <div className="cols"><div>
      <Outlook d={d} today={today} />
      <div className="duo"><Monitor list={vitalsOf(d)} /><StressTile d={d} bins={bins} today={today} /></div>
      <MyDay d={d} today={today} />
      <MyWeek d={d} />
    </div><div>
      <Dashboard d={d} i={i} today={today} />
      {upto.slice(-7).some(q => q.strain !== null || q.recovery !== null) && <section><Head title="Strain and recovery"><a className="more" href="#week">Your week<Chev /></a></Head><Pair p={sevenDays(days, i)} plain /></section>}
      {d.stress && records && <section><Head title={today ? 'Stress today' : 'Stress that day'}><a className="more" href="#stress">Details<Chev /></a></Head><a className="riverlink" href="#stress" aria-label="Open the stress timeline"><StressRiver bins={bins} r={records} d={d} /></a></section>}
    </div></div>
  </>
}

/* ---------- What today asks for ---------- */

/** Strain against its target. The scale ends at 100%, or further when the day went past it. */
export function FitBar({ d }: { d: Day }) {
  if (d.strain === null || !d.target) return null
  const [a, b] = d.target, top = strainTop(d.strain, b), at = (v: number) => `${(v / top) * 100}%`
  return <div className="fitbar" role="img" aria-label={`Strain ${d.strain}%, target ${rangeText(d.target)}`}><i style={{ left: at(a), width: at(b - a) }} /><u style={{ width: at(d.strain) }} /><small style={{ left: at(a) }}>{a}%</small><small style={{ left: at(b) }}>{b}%</small></div>
}
function Outlook({ d, today }: { d: Day; today: boolean }) {
  const { now } = useStore(), { plan, options } = usePlan(), msg = today ? dayMessage(d) : dayReview(d), n = today ? nextStep(d, plan, options, now) : null, sport = n?.option?.from === 'you' ? n.option.name.toLowerCase() : 'training', [a, b] = n?.minutes ?? [0, 0]
  const tip = n?.kind === 'train' ? `${sport === 'training' ? 'Training' : `A ${sport}`} of ${a} to ${b} minutes would get you there.` : n?.kind === 'light' ? 'A walk is plenty today.' : ''
  return <a className="card outlook" href={today ? '#plan' : '#strain'}><h2>{msg.title}<Chev /></h2><p>{msg.text}{tip && strainFit(d) === 'below' ? ` ${tip}` : ''}</p><FitBar d={d} /></a>
}

/* ---------- Two monitors ---------- */

/** Five overnight signals as small scales. The lit part is your usual range. */
export function Scales({ list }: { list: Vital[] }) {
  return <svg className="scales" viewBox="0 0 118 44" aria-hidden="true">{list.map((v, i) => { const x = 11 + i * 24, t = v.v !== null && v.range ? Math.min(1.35, Math.max(-0.35, (v.v - v.range[0]) / (v.range[1] - v.range[0] || 1))) : null, tone = vitalTone(v)
    return <g key={v.k}><rect x={x - 2.500} y="0" width="5" height="44" rx="2.500" className="rail" /><rect x={x - 2.500} y="10" width="5" height="24" className="zone" />{t !== null && <circle cx={x} cy={34 - t * 24} r="5.500" style={{ fill: tone ? TONE[tone] : C.calm }} />}</g> })}</svg>
}
function Monitor({ list }: { list: Vital[] }) {
  const known = list.filter(v => v.state !== 'missing' && v.state !== 'learning'), out = known.filter(v => v.state !== 'in')
  return <a className="card tile" href="#health"><h3>Health monitor<Chev /></h3><Scales list={list} />
    <p>{!known.length ? (list.some(v => v.state === 'learning') ? 'Learning your range' : 'No signals yet') : !out.length ? <><b>{known.length} of {known.length}</b> in your range</> : out.every(v => vitalTone(v) === 'good') ? <><b>{out.length} of {known.length}</b> better than usual</> : out.length === 1 ? <><b>{SHORT(out[0].k)}</b> {out[0].state} your range</> : <><b>{out.length} of {known.length}</b> outside your range</>}</p></a>
}
function StressTile({ d, bins, today }: { d: Day; bins: StressBin[]; today: boolean }) {
  const s = d.stress, v = s ? (today ? s.current : s.avg) : null, live = bins.filter(b => b.kind !== 'none'), n = 26, step = Math.max(1, live.length / n)
  const bars = live.length < 6 ? [] : Array.from({ length: Math.min(n, live.length) }, (_, i) => { const g = live.slice(Math.floor(i * step), Math.max(Math.floor(i * step) + 1, Math.floor((i + 1) * step))), q = g.filter(b => b.score !== null); const m = q.length ? q.reduce((a, b) => a + b.score!, 0) / q.length : 0; return { h: m, k: q.length ? kindOf(m) : 'active' as const } })
  return <a className="card tile" href="#stress"><h3>Stress<Chev /></h3>{bars.length ? <svg className="strip" viewBox="0 0 130 44" preserveAspectRatio="none" aria-hidden="true">{bars.map((b, i) => <rect key={i} x={i * (130 / bars.length)} width={130 / bars.length - 1.600} y={44 - Math.max(3, b.h * 0.44)} height={Math.max(3, b.h * 0.44)} rx="1.200" style={{ fill: STRESS[b.k] }} opacity={b.k === 'active' ? 0.45 : 1} />)}</svg> : <div className="strip" />}
    <p>{v === null ? (d.stale ? 'Being calculated' : 'Needs heart rate') : <><b>{Math.round(v)}</b> {word.stress(v).toLowerCase()} {today ? 'now' : 'on average'}</>}</p></a>
}

/* ---------- My day ---------- */

function MyDay({ d, today }: { d: Day; today: boolean }) {
  const { journal, now } = useStore(), { plan } = usePlan(), s = d.sleep, key = today ? dateKey(openDay(now, journal)) : d.date, entry = journal.find(j => j.date === key), n = entry?.tags.length ?? 0, eve = today && key !== d.date
  const late = !!plan && plan.bed < now && now < plan.wake, ask = !today ? 'Your notes' : eve ? 'How was yesterday evening?' : 'How was today?'
  return <section><Head title={today ? 'My day' : date(d.dayStart, { weekday: 'long' })}><a className="more" href="#journal"><Plus />Note</a></Head><ul className="list card">
    <li><a href="#sleep"><span className="ico" style={css(C.sleep)}><IcMoon /></span><span><b>Sleep</b><small>{s ? `${time(s.start)} to ${time(s.end)}` : today ? 'Last night has not arrived yet' : 'Not recorded'}</small></span><span className="r"><b>{s ? dur(s.asleepMin) : '–'}</b><small>{s ? `score ${d.sleepScore}` : ''}</small></span></a></li>
    {d.workouts.map((w, i) => { const h = headline(w); return <li key={w.id}><a href={`#workout-${d.date}-${i}`}><span className="ico" style={css(SPORT(w.type))}><SportIcon type={w.type} /></span><span><b>{titleOf(w)}</b><small>{time(w.start)} to {time(w.end)}</small></span><span className="r"><b>{h.a}<small>{h.au}</small></b><small>{h.b}</small></span></a></li> })}
    <li><a href="#journal"><span className="ico" style={css(C.ink2)}><IcJournal /></span><span><b>{ask}</b><small>{entry ? (n ? `${n} ${n === 1 ? 'thing' : 'things'} noted` : 'Nothing special noted') : 'Not noted yet'}</small></span><Chev /></a></li>
    {today && plan && <li><a href="#plan"><span className="ico" style={css(C.calm)}><IcPlan /></span><span><b>Tonight</b><small>{late ? `Alarm at ${time(plan.wake)}, ${dur((plan.wake - now) / 60_000)} from now` : `${dur(plan.needMin)} of sleep before ${time(plan.wake)}`}</small></span><span className="r"><b>{late ? 'Now' : time(plan.bed)}</b><small>lights out</small></span></a></li>}
  </ul></section>
}

/* ---------- My week ---------- */

const GOAL = { sleepMin: ['Sleep', C.sleep], steps: ['Steps', C.strain], activeMin: ['Active', C.calm] } as const
/** Seven small rings per goal. A full one means the goal was reached. */
export function GoalGrid({ week, from }: { week: (Day | null)[]; from: number }) {
  const { settings: { goals }, now } = useStore(), rows = weekGoals(week, goals)
  return <div className="goals card"><div className="gh"><span />{week.map((_, i) => { const t = addDays(from, i); return <small key={i} className={t === dayStartOf(now) ? 'hot' : ''}>{date(t, { weekday: 'narrow' })}</small> })}<span /></div>
    {rows.map(r => <a key={r.id} href={`#metric-${r.id}`} aria-label={`${GOAL[r.id][0]}: goal reached on ${r.hit} days`}><span><b>{GOAL[r.id][0]}</b><small>{full(r.id, goals[r.id])}</small></span>{r.share.map((s, i) => <svg key={i} viewBox="0 0 26 26" width="26" height="26" style={css(GOAL[r.id][1])} aria-hidden="true">{s === null ? <circle cx="13" cy="13" r="1.800" className="nil" /> : s >= 1 ? <><circle cx="13" cy="13" r="10.500" className="done" /><path d="M8.500 13.300l3 3 6-6.300" /></> : <><circle cx="13" cy="13" r="9" className="rail" /><circle cx="13" cy="13" r="9" className="arc" pathLength={100} strokeDasharray={`${Math.max(2, s * 100)} 100`} transform="rotate(-90 13 13)" /></>}</svg>)}<strong>{r.hit}<small>/7</small></strong></a>)}</div>
}
function MyWeek({ d }: { d: Day }) {
  const { days } = useStore(), from = addDays(d.dayStart, -6)
  return <section><Head title="My goals"><span className="when">last 7 days</span></Head><GoalGrid from={from} week={Array.from({ length: 7 }, (_, i) => dayAt(days, addDays(from, i)))} /></section>
}

/* ---------- My dashboard ---------- */

const CHOICE: MetricKey[] = ['hrv', 'rhr', 'rr', 'spo2', 'temp', 'sleepMin', 'deepMin', 'remMin', 'efficiency', 'steps', 'activeMin', 'activeKcal', 'totalKcal', 'stress', 'nightStress', 'weight']
export function MetricRow({ k, d, i, today }: { k: MetricKey; d: Day; i: number; today: boolean }) {
  const { days, settings: { goals } } = useStore(), v = METRICS[k].get(d), b = d.base[k]?.mean, [a, u] = parts(k, v), grow = today && GROWING.includes(k), g = v !== null && b !== undefined ? gap(k, v, b) : null
  return <li><a href={`#metric-${k}`}><span><b>{SHORT(k)}</b><small>{b === undefined ? (v === null ? 'No data' : 'Learning what is usual') : `usually ${full(k, b)}`}</small></span><Mini k={k} days={days} end={i} />
    <span className="r"><b>{a}{u && u !== 'min' && <small>{u}</small>}{u === 'min' && !a.includes('h') && <small>min</small>}</b>{g && g.dir !== 0 && (!grow || g.dir > 0) ? <i className={`delta ${toneOf(k, g.dir)}`}><Arrow up={g.dir > 0} />{g.text}</i> : <i className="delta">{g && !grow ? 'as usual' : grow && v !== null && k in goals ? `${Math.round((v / goals[k as keyof typeof goals]) * 100)}% of goal` : ''}</i>}</span></a></li>
}
function Dashboard({ d, i, today }: { d: Day; i: number; today: boolean }) {
  const { settings: { tiles } } = useStore(), [edit, setEdit] = useState(false)
  return <section><Head title="My dashboard"><button className="more" onClick={() => { haptic(); setEdit(true) }}><IcEdit />Edit</button></Head>
    {tiles.length ? <ul className="list dash card">{tiles.map(k => <MetricRow key={k} k={k} d={d} i={i} today={today} />)}</ul> : <p className="quiet">Nothing chosen yet. <button className="link" onClick={() => setEdit(true)}>Choose measurements</button></p>}
    <Sheet open={edit} close={() => setEdit(false)} title="My dashboard"><p>Choose what you see on the start screen, and in which order.</p><ul className="pickrows">{[...tiles, ...CHOICE.filter(k => !tiles.includes(k))].map(k => { const on = tiles.includes(k), at = tiles.indexOf(k), move = (n: number) => { haptic(); const t = [...tiles]; t.splice(at, 1); t.splice(at + n, 0, k); store.settings({ tiles: t }) }
      return <li key={k}><label><input type="checkbox" role="switch" id={`tile-${k}`} checked={on} onChange={() => { haptic(); store.settings({ tiles: on ? tiles.filter(q => q !== k) : [...tiles, k] }) }} /><span>{METRICS[k].name}</span></label>{on && <><button className="icon" aria-label={`Move ${METRICS[k].name} up`} disabled={at === 0} onClick={() => move(-1)}><Arrow up /></button><button className="icon" aria-label={`Move ${METRICS[k].name} down`} disabled={at === tiles.length - 1} onClick={() => move(1)}><Arrow up={false} /></button></>}</li> })}</ul></Sheet></section>
}
