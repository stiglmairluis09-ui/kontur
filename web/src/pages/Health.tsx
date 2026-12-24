/** Overnight signals against your own range, stress through the day, and what a scale or a cuff has measured. */
import { insights, vitalsOf, vitalTone, word, type Day, type DayRecords, type StressBin } from '@core'
import { useMemo, type CSSProperties } from 'react'
import { PeriodBar, Stat, usePeriod } from '../charts/Stats'
import { StressRiver, Timeline } from '../charts/Timeline'
import { DayBar, Fresh } from '../day'
import { date, dur, hourLabel, parts, time, useDay, useStore } from '../store'
import { C, Chev, Empty, Head, IcBreath, RangeTrack, TONE } from '../ui'
import { InsightList } from './Details'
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
      <section className="first"><Head title="Stress monitor"><a className="more" href="#stress">Details<Chev /></a></Head>{!s || !records ? records === undefined ? <div className="wait" /> : <p className="quiet">Kontur needs heart rate from the waking day to estimate stress.</p> : <a className="riverlink" href="#stress" aria-label="Open the stress timeline"><Now s={s} today={today} /><StressRiver bins={bins} r={records} d={d} /></a>}
        <a className="card act" href="#breathe"><IcBreath /><span><b>Two minutes of slow breathing</b><small>A ring to follow, with a gentle tap at every turn.</small></span><Chev /></a></section>
      {(w || bp) && <section><Head title="Body" /><ul className="list dash card">{w && <MetricRow k="weight" d={{ ...d, weight: d.weight ?? [...upto].reverse().find(q => q.weight !== null)?.weight ?? null }} i={i} today={false} />}{bp && <li><div><span><b>Blood pressure</b><small>{date(bp.dayStart, { day: 'numeric', month: 'long' })}</small></span><span /><span className="r"><b>{bp.bloodPressure!.systolic}/{bp.bloodPressure!.diastolic}<small>mmHg</small></b></span></div></li>}</ul></section>}
    </div></div></>
}
const Now = ({ s, today }: { s: NonNullable<Day['stress']>; today: boolean }) => { const v = today ? s.current : s.avg; return v === null ? null : <div className="now"><b>{Math.round(v)}</b><p><strong>{word.stress(v)}{word.stress(v) === 'Rested' ? '' : ' stress'} {today ? 'right now' : 'on average'}</strong><br />{s.high && `Highest ${Math.round(s.high.score)} at ${time(s.high.t)}`}{s.low && `, calmest ${Math.round(s.low.score)} at ${time(s.low.t)}`}</p></div> }

export function Stress({ records, bins }: { records: DayRecords | null | undefined; bins: StressBin[] }) {
  const { d, upto, today } = useDay(), p = usePeriod(), s = d?.stress, feed = useMemo(() => insights(upto, hourLabel).filter(q => q.area === 'stress' || q.metrics.includes('stress') || q.id === 'link-stress-sleep').slice(0, 3), [upto]); if (!d) return null
  const men = bins.filter(b => b.kind === 'low' || b.kind === 'moderate' || b.kind === 'high').length * 5
  return <><DayBar parent="health" /><header className="top"><h1>Stress</h1></header>
    {!s || !records ? records === undefined ? <div className="wait tall" /> : <Empty title="No stress estimate for this day" text="Kontur needs heart rate from the waking day. HRV during the day makes the estimate closer." action={<a className="btn" href="#settings-source">Check the source</a>} /> : <>
      <Now s={s} today={today} /><Timeline mode="stress" d={d} r={records} bins={bins} />
      <section><Head title="How the day was spent" /><div className="split">{([[s.restMin, 'At rest', C.calm, 'Heart rate near your resting level'], [men, 'Raised without movement', C.sleep, 'Concentration, emotion, caffeine or heat'], [s.activeMin, 'Physical', C.strain, 'Walking and training, not counted as stress']] as const).map(([v, n, c, t]) => <div key={n} style={{ '--c': c } as CSSProperties}><i /><b>{dur(v)}</b><strong>{n}</strong><span>{t}</span></div>)}</div></section></>}
    <section className="over-time"><Head title="Over time" /><PeriodBar p={p} /><Stat k="stress" title="Average stress" p={p} /></section>
    {feed.length > 0 && <section><Head title="Worth knowing" /><InsightList items={feed} /></section>}
    <section><Head title="About this estimate" /><p className="quiet">Your health apps do not share a stress measurement. Kontur estimates it every five minutes from two signals: how far heart rate sits above your resting rate and how far HRV drops below your usual level{records?.hrv.some(h => h.t > (d.sleep?.end ?? 0)) ? '' : ' (no daytime HRV was shared for this day, so only heart rate is used)'}. It cannot tell good excitement from worry.</p></section></>
}
