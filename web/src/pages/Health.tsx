/** Overnight signals against your own range, stress through the day, and what a scale or a cuff has measured. */
import { insights, STRESS_AT, vitalsOf, vitalTone, word, type Day, type DayRecords, type StressBin } from '@core'
import { useMemo, type CSSProperties } from 'react'
import { PeriodBar, Stat, StressMinutes, usePeriod } from '../charts/Stats'
import { StressRiver, Timeline } from '../charts/Timeline'
import { LevelBar } from '../charts/Zones'
import { DayBar, Fresh } from '../day'
import { date, dur, hourLabel, parts, time, useDay, useStore } from '../store'
import { C, Chev, Empty, Head, IcBreath, RangeTrack, STRESS, TONE } from '../ui'
import { Fact, InsightList, Stale } from './Details'
import { MetricRow, SHORT } from './Home'

const STATE = { in: 'In your range', above: 'Above your range', below: 'Below your range', learning: 'Learning your range', missing: 'No reading' } as const
export function Health({ records, bins }: { records: DayRecords | null | undefined; bins: StressBin[] }) {
  const { days } = useStore(), { d, i, today, upto } = useDay(); if (!d) return null
  const list = vitalsOf(d), known = list.filter(v => v.state !== 'missing' && v.state !== 'learning'), out = known.filter(v => v.state !== 'in'), bp = [...upto].reverse().find(q => q.bloodPressure), w = days.some(q => q.weight !== null), s = d.stress
  return <><DayBar right={<Fresh />} /><header className="top"><h1>{!known.length ? 'Health monitor' : !out.length ? 'All signals are where they usually are' : out.every(v => vitalTone(v) === 'good') ? (out.length === 1 ? `${SHORT(out[0].k)} is better than usual` : `${out.length} signals are better than usual`) : out.length === 1 ? `${SHORT(out[0].k)} is ${out[0].state} your usual range` : `${out.length} signals are outside your usual range`}</h1></header>
    <div className="cols"><div>
      <section className="first"><Head title="Health monitor"><span className="when">{today ? 'last night' : date(d.dayStart, { weekday: 'long' })}</span></Head><ul className="factors card">{list.map(v => { const [a, u] = parts(v.k, v.v), tone = vitalTone(v); return <li key={v.k}><a href={`#metric-${v.k}`}><header><strong>{SHORT(v.k)}<Chev /></strong><b>{a}{u && <small>{u}</small>}</b></header>{v.range && v.v !== null && <RangeTrack k={v.k} d={d} color={tone ? TONE[tone] : C.calm} />}<p><span className={`delta ${tone ?? ''}`}>{STATE[v.state]}</span></p></a></li> })}</ul>
        <p className="note">Your usual range covers about 19 of 20 ordinary nights. Single days outside it are common after hard training, alcohol, travel or at the start of a cold. Kontur is no medical device. If you feel unwell, ask a doctor.</p></section>
    </div><div>
      <section className="first"><Head title="Stress monitor"><a className="more" href="#stress">Details<Chev /></a></Head>{!s || !records ? records === undefined ? <div className="wait" /> : <p className="quiet">{d.stale ? 'This day is being calculated again.' : 'Kontur needs heart rate to rate stress.'}</p> : <a className="riverlink" href="#stress" aria-label="Open the stress timeline"><Now s={s} today={today} /><StressRiver bins={bins} r={records} d={d} /></a>}
        <a className="card act" href="#breathe"><IcBreath /><span><b>Two minutes of slow breathing</b><small>A ring to follow, with a gentle tap at every turn.</small></span><Chev /></a></section>
      {(w || bp) && <section><Head title="Body" /><ul className="list dash card">{w && <MetricRow k="weight" d={{ ...d, weight: d.weight ?? [...upto].reverse().find(q => q.weight !== null)?.weight ?? null }} i={i} today={false} />}{bp && <li><div><span><b>Blood pressure</b><small>{date(bp.dayStart, { day: 'numeric', month: 'long' })}</small></span><span /><span className="r"><b>{bp.bloodPressure!.systolic}/{bp.bloodPressure!.diastolic}<small>mmHg</small></b></span></div></li>}</ul></section>}
    </div></div></>
}
const Now = ({ s, today }: { s: NonNullable<Day['stress']>; today: boolean }) => { const v = today ? s.current : s.avg; return v === null ? null : <div className="now"><b>{Math.round(v)}</b><p><strong>{word.stress(v)} stress {today ? 'right now' : 'on average'}</strong><br />{s.high && s.low && <>Highest {Math.round(s.high.score)} at {time(s.high.t)}<br />Calmest {Math.round(s.low.score)} at {time(s.low.t)}</>}</p></div> }

export function Stress({ records, bins }: { records: DayRecords | null | undefined; bins: StressBin[] }) {
  const { d, upto, today } = useDay(), p = usePeriod(), s = d?.stress, feed = useMemo(() => insights(upto, hourLabel).filter(q => q.area === 'stress' || q.metrics.includes('stress') || q.id === 'link-stress-sleep').slice(0, 3), [upto]); if (!d) return null
  const [m, h] = STRESS_AT, round = (v: number | null) => (v === null ? null : Math.round(v)), usual = (k: 'stress' | 'nightStress') => round(d.base[k]?.mean ?? null)
  return <><DayBar parent="health" /><header className="top"><h1>Stress</h1></header>
    {d.stale ? <Stale /> : !s || !records ? records === undefined ? <div className="wait tall" /> : <Empty title="No stress for this day" text="Kontur needs heart rate from the night or the waking day." action={<a className="btn" href="#settings-source">Check the source</a>} /> : <>
      <Now s={s} today={today} /><Timeline mode="stress" d={d} r={records} bins={bins} />
      <section><Head title="Time at each level"><span className="when">while awake</span></Head><LevelBar label="Time at each stress level" empty="Nothing was rated while you were awake." rows={[{ name: 'Low', sub: `below ${m}`, color: STRESS.low, min: s.lowMin }, { name: 'Medium', sub: `${m} to ${h - 1}`, color: STRESS.medium, min: s.mediumMin }, { name: 'High', sub: `from ${h}`, color: STRESS.high, min: s.highMin }]} />{s.activeMin > 0 && <p className="note">Paused for {dur(s.activeMin)} while you trained and in the 12 minutes after it.</p>}</section>
      <section><Head title="Awake and asleep" /><div className="quad"><Fact n="While awake" v={round(s.avg)} a={usual('stress')} near={4} low /><Fact n="While asleep" v={round(s.night)} a={usual('nightStress')} near={4} low /></div></section></>}
    <section className="over-time"><Head title="Over time" /><PeriodBar p={p} /><Stat k="stress" title="While awake" p={p} /><Stat k="nightStress" title="While asleep" p={p} /><StressMinutes p={p} /></section>
    {feed.length > 0 && <section><Head title="Worth knowing" /><InsightList items={feed} /></section>}
    <section><Head title="About stress" /><p className="quiet">This is stress of the body, not of the mind. Kontur rates it every five minutes from heart rate{records && !records.hrv.length ? '' : ' and HRV'}, against what is usual for you. {s && <>Sitting still, your heart usually beats at about {Math.round(s.ref.still)} bpm, which reads as 30. </>}Steps explain a part of a raised pulse, and that part is taken off. Housework, a heavy meal, caffeine, heat and excitement can still raise it.{records && !records.hrv.length ? (records.nightly?.hrv != null ? ' Your source shares HRV only as one value for the night, so by day the rating rests on heart rate.' : ' Your source shares no HRV for this day, so it rests on heart rate alone.') : ''}</p></section></>
}
