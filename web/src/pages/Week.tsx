/** The week in one page: averages against the week before, strain against recovery, sleep, training and goals. */
import { addDays, hasData, METRICS, mondayOf, strainFit, weekOf, weekReport, type Day, type Report } from '@core'
import { useState, type CSSProperties } from 'react'
import { Pair, rangeName, type Period } from '../charts/Stats'
import { date, dur, haptic, store, useDay, useStore } from '../store'
import { Arrow, Back, Bar, C, gap, Head, recColor, SPORT, SportIcon, toneOf } from '../ui'
import { headline, titleOf } from './Activity'
import { GoalGrid } from './Home'

export function Week() {
  const { days, now } = useStore(), { d } = useDay(), [t, setT] = useState(() => { const m = mondayOf(d?.dayStart ?? now); return weekOf(days, m).filter(hasData).length < 3 && days[0]?.dayStart < m ? addDays(m, -7) : m }); if (!d || !days.length) return null
  const r = weekReport(days, t), older = days[0].dayStart < t, newer = addDays(t, 7) <= now, turn = (k: number) => { haptic(); setT(addDays(t, 7 * k)) }, on = now >= t && now < addDays(t, 7)
  const p: Period = { span: 'week', end: 0, slots: r.week.map((q, i) => ({ from: addDays(t, i), to: addDays(t, i), days: q ? [q] : [] })), set: () => {}, open: s => open(s.days[0]) }
  return <><Bar title="Your week"><div className="pager"><button className="icon" aria-label="Earlier week" disabled={!older} onClick={() => turn(-1)}><Back /></button><b>{on ? 'This week' : rangeName(t, addDays(t, 6))}</b><button className="icon flip" aria-label="Later week" disabled={!newer} onClick={() => turn(1)}><Back /></button></div></Bar>
    <header className="top report"><h1>{r.title}</h1>{r.text && <p className="lead">{r.text}</p>}</header>
    <div className="cols"><div><Averages r={r} />
      {(r.avg.strain.now ?? r.avg.recovery.now) !== null && <section><Head title="Strain and recovery" /><Pair p={p} plain /><Balance r={r} /></section>}
      {r.sleep && <section><Head title="Sleep" /><SleepSum r={r} /></section>}</div>
    <div><section><Head title="Goals" /><GoalGrid week={r.week} from={t} /></section>
      <section><Head title="Training" />{r.sessions.n ? <><dl className="stats s3"><div><dt>Sessions</dt><dd>{r.sessions.n}</dd></div><div><dt>Time</dt><dd>{dur(r.sessions.min)}</dd></div><div><dt>Distance</dt><dd>{r.sessions.km > 0 ? <>{r.sessions.km.toFixed(1)}<small>km</small></> : '–'}</dd></div></dl>
        {r.top && (() => { const h = headline(r.top.w); return <ul className="list card top-one"><li><a href={`#workout-${r.top.date}-${r.top.i}`}><span className="ico" style={{ '--c': SPORT(r.top.w.type) } as CSSProperties}><SportIcon type={r.top.w.type} /></span><span><b>{titleOf(r.top.w)}</b><small>Hardest session, {date(r.top.w.start, { weekday: 'long' })}</small></span><span className="r"><b>{h.a}<small>{h.au}</small></b><small>{h.b}</small></span></a></li></ul> })()}</> : <p className="quiet">No session was recorded this week.</p>}</section>
      {r.best && r.low && r.best.recovery !== r.low.recovery && <section><Head title="Best and lowest day" /><ul className="list card"><Mark d={r.best} label="Most recovered" /><Mark d={r.low} label="Least recovered" /></ul></section>}</div></div></>
}
const open = (d: Day | undefined) => { if (!d) return; store.pick(d.date); location.hash = 'home' }
const Mark = ({ d, label }: { d: Day; label: string }) => <li><button onClick={() => { haptic(); open(d) }}><span className="dot" style={{ background: recColor(d.recovery) }} /><span><b>{date(d.dayStart, { weekday: 'long' })}</b><small>{label}</small></span><span className="r"><b>{d.recovery}</b><small>{d.sleep ? `${dur(d.sleep.asleepMin)} asleep` : ''}</small></span></button></li>

/** Three averages with their change */
function Averages({ r }: { r: Report }) {
  return <div className="avg3 card">{(['sleepScore', 'recovery', 'strain'] as const).map(k => { const { now, before } = r.avg[k], g = now !== null && before !== null ? gap(k, now, before) : null; return <a key={k} href={`#${k === 'sleepScore' ? 'sleep' : k}`} style={{ '--c': k === 'recovery' ? recColor(now) : k === 'strain' ? C.strain : C.sleep } as CSSProperties}><span>{k === 'sleepScore' ? 'Sleep' : METRICS[k].name}</span><b>{now === null ? '–' : Math.round(now)}{k === 'strain' && now !== null && <small>%</small>}</b><i><u style={{ width: `${Math.min(100, now ?? 0)}%` }} /></i><small className={`delta ${g ? toneOf(k, g.dir) : ''}`}>{!g ? 'average' : g.dir ? <><Arrow up={g.dir > 0} />{g.text}</> : 'unchanged'}</small></a> })}</div>
}
/** How many days ended inside their target strain */
function Balance({ r }: { r: Report }) {
  const L = r.week.map(d => (d ? strainFit(d) : 'unknown')), T = { below: ['Below target', C.strain], within: ['Within target', C.recovery], above: ['Above target', C.alert], unknown: ['', ''] } as const
  return r.fit.n ? <div className="fitdays" role="img" aria-label={`Strain was within the target on ${r.fit.within} days, above it on ${r.fit.above} and below it on ${r.fit.below}`}>{L.map((f, i) => <i key={i} style={{ background: T[f][1] || undefined }} />)}<p>{(['within', 'above', 'below'] as const).filter(k => r.fit[k]).map(k => <span key={k}><i style={{ background: T[k][1] }} />{T[k][0]} <b>{r.fit[k]}</b></span>)}</p></div> : null
}
function SleepSum({ r }: { r: Report }) {
  const { got, need, nights } = r.sleep!, share = got / need
  return <div className="card pad"><div className="meter big"><i style={{ width: `${Math.min(100, share * 100)}%`, background: C.sleep }} /></div><p><b>{dur(got)}</b> asleep of {dur(need)} needed in {nights} {nights === 1 ? 'night' : 'nights'}. {need - got > 20 ? `That leaves ${dur(need - got)} open.` : 'Nothing is left to catch up on.'}</p></div>
}
