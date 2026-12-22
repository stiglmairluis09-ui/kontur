import { insights, mean, METRICS, nums, sleepInsights, strainFit, trend, type Day, type DayRecords, type Insight, type MetricKey, type StressBin } from '@core'
import { useMemo, useState } from 'react'
import { SleepStudio } from '../charts/SleepStudio'
import { Timeline } from '../charts/Timeline'
import { Balance, RANGES, TrendChart } from '../charts/Trend'
import { ZoneBar } from '../charts/Zones'
import { RingHero } from '../stage/Stage'
import type { RingKey } from '../stage/engine'
import { date, dur, full, grp, haptic, hourLabel, hub, parts, time, useRecords, useStore } from '../store'
import { Back, Bar, C, Delta, Empty, Head, RangeTrack, Seg, STAGE, TONE, useSize } from '../ui'
import { Sessions } from './Activity'
import { Cells } from './Home'

export function InsightList({ items }: { items: Insight[] }) {
  return <ul className="lines">{items.map(i => <li key={i.id}><div style={{ '--c': TONE[i.tone] } as React.CSSProperties}><i /><span><b>{i.title}</b><small>{i.text}</small></span></div></li>)}</ul>
}
function Hero({ k, d, wide }: { k: RingKey; d: Day | undefined; wide: boolean }) { return wide ? null : <RingHero d={d} focus={k} /> }

/* ---------- Sleep ---------- */
export function Sleep({ wide }: { wide: boolean }) {
  const { days, settings } = useStore(), [i, setI] = useState(days.length - 1), idx = Math.min(i, days.length - 1), d = days[idx], r = useRecords(d?.date), [pick, setPick] = useState<'awake' | 'rem' | 'light' | 'deep' | null>(null)
  const s = d?.sleep, prev = days.slice(Math.max(0, idx - 30), idx), avg = (f: (q: Day) => number | null | undefined) => mean(nums(prev.map(f))), today = idx === days.length - 1
  const notes = useMemo(() => sleepInsights(days, idx), [days, idx])
  const session = r?.sleep.find(q => q.start === s?.start)
  return <><Bar title="Sleep"><span className="when">{today ? 'Last night' : `Night to ${date(d.dayStart, { weekday: 'short', day: 'numeric', month: 'short' })}`}</span></Bar>
    <Hero k="sleep" d={d} wide={wide} />
    <Nights days={days} i={idx} on={setI} />
    {!s ? <Empty title="No sleep recorded for this night" text={`Kontur reads your sleep from ${hub()}. Wear your watch overnight, or allow sleep for the app that records it.`} action={<a className="btn" href="#profile">Check permissions</a>} /> : <>
      <p className="lead">You were in bed from {time(s.start)} to {time(s.end)} and asleep for {dur(s.asleepMin)}. That is {Math.round((s.asleepMin / settings.goals.sleepMin) * 100)}% of your {dur(settings.goals.sleepMin)} goal.</p>
      <section><Head title="The night, minute by minute" />
        {session && r ? session.stages.length ? <SleepStudio s={session} hr={r.hr} hrv={r.hrv} rr={r.rr} pick={pick} onPick={setPick} typical={{ awake: avg(q => q.sleep?.awakeMin), rem: avg(q => q.sleep?.remMin), light: avg(q => q.sleep?.lightMin), deep: avg(q => q.sleep?.deepMin) }} /> : <Empty title="This source does not record sleep stages" text="Duration, heart rate and score are still available. A watch that records sleep stages adds the stage chart." /> : <div className="wait tall" />}
      </section>
      <section><Head title="What this night shows" />{notes.length ? <InsightList items={notes} /> : <p className="quiet">Nothing unusual. Every value sits close to your recent nights.</p>}</section>
      <section><Head title="How the score adds up" /><div className="score">{d.sleepParts.map(p => <div key={p.label}><span>{p.label}</span><b>{Math.round(p.value * 100)}</b><i><u style={{ width: `${p.value * 100}%`, background: C.sleep }} /></i><small>counts {Math.round((p.weight / d.sleepParts.reduce((a, q) => a + q.weight, 0)) * 100)}%</small></div>)}</div></section>
      <section><Head title="Need and debt" /><Need d={d} /></section>
      <section><Head title="Your body overnight" /><div className="quad">
        <Fact n="Average pulse" v={s.avgHr} u="bpm" a={avg(q => q.sleep?.avgHr)} low /><Fact n="Lowest pulse" v={s.minHr} u="bpm" a={avg(q => q.sleep?.minHr)} low sub={s.minHrAt ? `at ${time(s.minHrAt)}` : undefined} />
        <Fact n="HRV" v={s.hrv} u="ms" a={avg(q => q.sleep?.hrv)} /><Fact n="Respiratory rate" v={s.rr} u="/min" a={avg(q => q.sleep?.rr)} digits={1} flat /></div></section>
      <section><Head title="Timing" /><div className="quad">
        <Fact n="Bedtime" text={time(s.start)} sub={clockDiff(s.start - d.dayStart, avg(q => (q.sleep ? q.sleep.start - q.dayStart : null)))} /><Fact n="Woke up" text={time(s.end)} sub={clockDiff(s.end - d.dayStart, avg(q => (q.sleep ? q.sleep.end - q.dayStart : null)))} />
        <Fact n="Time to fall asleep" text={s.latencyMin === null ? '–' : `${Math.round(s.latencyMin)} min`} sub={avg(q => q.sleep?.latencyMin) !== null ? `Usually ${Math.round(avg(q => q.sleep?.latencyMin)!)} min` : undefined} /><Fact n="Continuity" text={`${Math.round(s.efficiency * 100)}%`} sub={s.awakenings !== null ? `${s.awakenings} times awake` : undefined} /></div></section>
    </>}
    <LongTerm days={days} keys={['sleepMin', 'deepMin', 'remMin', 'efficiency', 'sleepScore']} title="Sleep over time" />
  </>
}
const clockDiff = (v: number, a: number | null) => { if (a === null) return undefined; const m = Math.round((v - a) / 60_000); return Math.abs(m) < 8 ? 'At your usual time' : `${dur(Math.abs(m))} ${m > 0 ? 'later' : 'earlier'} than usual` }
function Fact({ n, v, u, a, digits = 0, sub, text, low, flat }: { n: string; v?: number | null; u?: string; a?: number | null; digits?: number; sub?: string; text?: string; low?: boolean; flat?: boolean }) {
  const df = v != null && a != null ? v - a : null, sm = df !== null && Math.abs(df) < (digits ? 0.15 : 1)
  return <div><span>{n}</span><b>{text ?? (v == null ? '–' : v.toFixed(digits))}{u && v != null && <small>{u}</small>}</b><em className={df === null || sm || flat ? '' : (df < 0) === !!low ? 'good' : 'watch'}>{[sub, df === null ? (v === null ? 'No reading' : '') : sm ? 'At your average' : `${Math.abs(df).toFixed(digits)} ${df > 0 ? 'above' : 'below'} average`].filter(Boolean).join(', ')}</em></div>
}
function Need({ d }: { d: Day }) {
  const s = d.sleep!, mx = Math.max(d.sleepNeedMin, s.asleepMin) * 1.06
  return <div className="need"><div className="needbar"><i style={{ width: `${(s.asleepMin / mx) * 100}%` }} /><u style={{ left: `${(d.sleepNeedMin / mx) * 100}%` }} /></div><p><b>{dur(s.asleepMin)}</b> asleep, <b>{dur(d.sleepNeedMin)}</b> needed. The need is your goal plus a little for the strain of the day before and for sleep you missed.</p><p>Sleep debt: <b>{d.sleepDebtMin < 15 ? 'none' : dur(d.sleepDebtMin)}</b>. {d.sleepDebtMin < 15 ? 'You are caught up.' : 'Older nights count less, so an extra half hour on a few evenings clears it.'}</p></div>
}
/** The last 14 nights as floating bars: position is time of day, length is time in bed */
function Nights({ days, i, on }: { days: Day[]; i: number; on: (i: number) => void }) {
  const [ref, W] = useSize<HTMLDivElement>(), [page, setPage] = useState(0), n = W > 560 ? 21 : 14, end = days.length - page * n, L = days.slice(Math.max(0, end - n), end), t = L.flatMap(d => (d.sleep ? [d.sleep.start - d.dayStart, d.sleep.end - d.dayStart] : [])), lo = Math.min(...t, -2 * 36e5), hi = Math.max(...t, 7 * 36e5), H = 84, y = (v: number) => 6 + ((v - lo) / (hi - lo)) * (H - 12)
  return <div className="nights" ref={ref}><button className="icon" aria-label="Earlier nights" disabled={end - n <= 0} onClick={() => { haptic(); setPage(page + 1) }}><Back /></button><div role="group" aria-label="Choose a night">{L.map((d, j) => { const k = Math.max(0, end - n) + j, s = d.sleep; return <button key={d.date} aria-pressed={k === i} aria-label={`${date(d.dayStart, { weekday: 'long', day: 'numeric', month: 'long' })}, ${s ? dur(s.asleepMin) : 'no data'}`} onClick={() => { haptic(); on(k) }}><span style={{ height: H }}>{s ? <i style={{ top: y(s.start - d.dayStart), height: y(s.end - d.dayStart) - y(s.start - d.dayStart), background: `linear-gradient(${STAGE.deep}, ${STAGE.light})` }} /> : <i className="no" />}</span><small>{date(d.dayStart, { weekday: 'narrow' })}</small></button> })}</div><button className="icon flip" aria-label="Later nights" disabled={page === 0} onClick={() => { haptic(); setPage(page - 1) }}><Back /></button></div>
}

export function LongTerm({ days, keys, title }: { days: Day[]; keys: MetricKey[]; title: string }) {
  const [k, setK] = useState(keys[0]), [n, setN] = useState(30), t = trend(days, k, n), m = METRICS[k]
  return <section><Head title={title} />{keys.length > 1 && <div className="chips" role="radiogroup" aria-label="Measurement">{keys.map(q => <button key={q} role="radio" aria-checked={q === k} onClick={() => { haptic(); setK(q) }}>{METRICS[q].name === 'Heart rate variability' ? 'HRV' : METRICS[q].name}</button>)}</div>}
    <Seg label="Period" items={RANGES} value={n} on={setN} /><p className="say">{sayTrend(t, m.name, n)}</p><TrendChart days={days} k={k} range={n} onRange={setN} /></section>
}
export function sayTrend(t: ReturnType<typeof trend>, name: string, n: number) {
  if (t.pct === null) return `There are not enough days with ${name.toLowerCase()} to compare yet.`
  const per = RANGES.find(r => r[0] === n)?.[1] ?? `${n} days`, avg = full(t.metric, t.now)
  if (t.dir === 'steady') return `Steady at ${avg} on average. The ${Math.abs(t.pct).toFixed(1)}% difference is within your normal ups and downs.`
  return `${t.up ? 'Up' : 'Down'} ${Math.abs(t.pct).toFixed(1)}%, now ${avg} on average, ${n > 180 ? 'comparing the second half of the period with the first' : `compared with the ${per} before`}.${t.dir === 'better' ? ' That is the better direction for you.' : t.dir === 'worse' ? ' Worth keeping an eye on.' : ''}`
}

/* ---------- Recovery ---------- */
const PART: Record<Day['recoveryParts'][number]['key'], { k: MetricKey; name: string; up: string; down: string; mid: string }> = {
  hrv: { k: 'hrv', name: 'HRV', up: 'Above your usual level, which usually goes with good recovery.', down: 'Below your usual level. This is common after hard training, short sleep or a stressful day.', mid: 'Where it usually is for you.' },
  rhr: { k: 'rhr', name: 'Resting heart rate', up: 'Lower than usual, which goes with a well recovered night.', down: 'Higher than usual. Your heart worked more at rest than it normally does.', mid: 'Where it usually is for you.' },
  sleep: { k: 'sleepScore', name: 'Sleep', up: 'Last night gave recovery a good base.', down: 'Last night left recovery with less to work with.', mid: 'An ordinary night for you.' },
  rr: { k: 'rr', name: 'Respiratory rate', up: 'Steady, as it is on most nights.', down: 'Different from your usual rate, which is rare. Watch whether it repeats.', mid: 'Steady, as it is on most nights.' },
  temp: { k: 'temp', name: 'Skin temperature', up: 'Close to your usual.', down: 'Further from your usual than normal. A warm room can do this too.', mid: 'Close to your usual.' },
}
export function Recovery({ wide, records }: { wide: boolean; records: DayRecords | null | undefined }) {
  const { days } = useStore(), d = days[days.length - 1], y = days[days.length - 2]
  const feed = useMemo(() => insights(days, hourLabel).filter(i => i.area === 'recovery').slice(0, 4), [days])
  const t = trend(days, 'recovery', 7), quick: string[] = []
  if (d?.rhr != null && y?.rhr != null && d.rhr !== y.rhr) quick.push(`Your resting heart rate is ${d.rhr < y.rhr ? 'lower' : 'higher'} than yesterday, ${d.rhr} instead of ${y.rhr} bpm.`)
  if (t.dir === 'better') quick.push('Your recovery is trending upward this week.')
  return <><Bar title="Recovery"><span className="when">This morning</span></Bar><Hero k="recovery" d={d} wide={wide} />
    {!d || d.recovery === null ? <Empty title="Recovery needs overnight signals" text="Kontur compares HRV and resting heart rate with your own range. Allow at least one of them, and wear your watch for seven nights so it can learn what is normal for you." action={<a className="btn" href="#profile">Check permissions</a>} /> : <>
      {quick.length > 0 && <p className="lead">{quick.join(' ')}</p>}
      <section><Head title="What shaped it" /><p className="quiet">Each marker is this morning. The lit zone is your own normal range, which moves with you.</p>
        <div className="parts">{[...d.recoveryParts].sort((a, b) => b.weight - a.weight).map(p => { const q = PART[p.key], v = METRICS[q.k].get(d), [a, u] = parts(q.k, v), w = p.z > 0.6 ? q.up : p.z < -0.6 ? q.down : q.mid; return <a key={p.key} href={p.key === 'sleep' ? '#sleep' : `#metric-${q.k}`}><header><strong>{q.name}</strong><b>{a}<small>{u}</small></b></header><RangeTrack k={q.k} d={d} color={p.z > 0.6 ? C.recovery : p.z < -0.6 ? C.alert : C.ink} /><p>{w} <Delta k={q.k} v={v} avg={d.base[q.k]?.mean} label="from average" /></p></a> })}</div></section>
      {feed.length > 0 && <section><Head title="What your data says" /><InsightList items={feed} /></section>}
    </>}
    <LongTerm days={days} keys={['recovery', 'hrv', 'rhr', 'rr', 'temp', 'spo2']} title="Recovery over time" />
    <section><Head title="Also measured overnight" /><Cells d={d} days={days} r={records} keys={['spo2', 'temp']} /></section></>
}

/* ---------- Strain ---------- */
export function Fit({ d }: { d: Day }) {
  if (d.strain === null || !d.target) return null
  const f = strainFit(d), [a, b] = d.target
  return <div className="fit"><div className="fitbar"><i style={{ left: `${a}%`, width: `${b - a}%` }} /><u style={{ left: `${d.strain}%` }} /></div><p><strong>{f === 'within' ? 'Strain fits your recovery' : f === 'above' ? 'More than your recovery suggests' : 'Room for more'}</strong> {f === 'within' ? `At ${d.strain} you are inside today’s range of ${a} to ${b}.` : f === 'above' ? `At ${d.strain} you are ${d.strain - b} past today’s range of ${a} to ${b}. Tomorrow’s recovery will show how you handled it.` : `At ${d.strain} you are ${a - d.strain} below today’s range of ${a} to ${b}.`}</p></div>
}
export function Strain({ wide, records, bins }: { wide: boolean; records: DayRecords | null | undefined; bins: StressBin[] }) {
  const { days, settings } = useStore(), d = days[days.length - 1], [m, setM] = useState<'days' | 'weeks'>('days')
  return <><Bar title="Strain"><span className="when">Today so far</span></Bar><Hero k="strain" d={d} wide={wide} />
    {!d || d.strain === null ? <Empty title="Strain needs heart rate" text="Kontur adds up how long and how high your heart rate rises during the day. Allow heart rate for the app that records it." action={<a className="btn" href="#profile">Check permissions</a>} /> : <>
      <Fit d={d} />
      <section><Head title="How the day built up" />{records ? <Timeline mode="strain" d={d} r={records} bins={bins} /> : <div className="wait tall" />}</section>
      <section><Head title="Intensity" />{d.zones && <ZoneBar z={d.zones} rest={d.rhr ?? d.base.rhr?.mean ?? 60} maxHr={settings.maxHr} />}<p className="note">Zones follow your heart-rate reserve, from your resting rate to a maximum of {settings.maxHr} bpm.</p></section>
      <section><Head title="In numbers" /><div className="quad six"><Fact n="Training load" text={`${Math.round(d.load!)}`} sub={`${Math.round(d.workoutLoad ?? 0)} from sessions`} /><Fact n="Active minutes" text={`${d.activeMin}`} /><Fact n="Steps" text={d.steps === null ? '–' : grp(d.steps)} sub={d.distanceKm !== null ? `${d.distanceKm.toFixed(1)} km` : undefined} /><Fact n="Active calories" text={d.activeKcal === null ? '–' : grp(d.activeKcal)} sub={d.totalKcal !== null ? `${grp(d.totalKcal)} in total` : undefined} /><Fact n="Average heart rate" text={d.avgHr === null ? '–' : `${Math.round(d.avgHr)}`} sub="while awake" /><Fact n="Highest heart rate" text={d.maxHr === null ? '–' : `${d.maxHr}`} sub="today" /></div></section></>}
    <section><Head title="Sessions" /><Sessions days={days.slice(-7)} limit={4} /></section>
    <section><Head title="Strain against recovery" /><Seg label="Group by" items={[['days', '14 days'], ['weeks', '12 weeks']]} value={m} on={setM} /><Balance days={days} mode={m} /></section></>
}

/* ---------- Stress ---------- */
export function Stress({ records, bins }: { records: DayRecords | null | undefined; bins: StressBin[] }) {
  const { days } = useStore(), d = days[days.length - 1], s = d?.stress
  const feed = useMemo(() => insights(days, hourLabel).filter(i => i.area === 'stress' || i.metrics.includes('stress') || i.id === 'link-stress-sleep').slice(0, 3), [days])
  return <><Bar title="Stress"><span className="when">Today</span></Bar>
    {!s || !records ? records === undefined ? <div className="wait tall" /> : <Empty title="No stress estimate yet" text="Kontur needs heart rate from the waking day. HRV during the day makes the estimate closer." action={<a className="btn" href="#profile">Check permissions</a>} /> : <>
      <div className="bignow"><b>{Math.round(s.current!)}</b><p>right now. Average today {Math.round(s.avg!)}, highest {Math.round(s.high!.score)} at {time(s.high!.t)}, calmest {Math.round(s.low!.score)} at {time(s.low!.t)}.</p></div>
      <Timeline mode="stress" d={d} r={records} bins={bins} />
      <section><Head title="Three kinds of activation" /><div className="split">{(() => { const tot = s.restMin + s.activeMin + bins.filter(b => b.score !== null && b.kind !== 'rest').length * 5 || 1, men = bins.filter(b => b.kind === 'low' || b.kind === 'moderate' || b.kind === 'high').length * 5; return [[s.restMin, 'At rest', C.calm, 'Heart rate near your resting level.'], [men, 'Raised without movement', C.sleep, 'Could be concentration, emotion, caffeine or heat.'], [s.activeMin, 'Physical', C.strain, 'Walking and training. Not counted as stress.']].map(([v, n, c, t]) => <div key={n as string} style={{ flexGrow: Math.max(0.18, (v as number) / tot), '--c': c } as React.CSSProperties}><i /><b>{dur(v as number)}</b><strong>{n}</strong><span>{t}</span></div>) })()}</div></section>
      {feed.length > 0 && <section><Head title="Your pattern" /><InsightList items={feed} /></section>}
      <section><Head title="About this estimate" /><p className="quiet">Your health apps do not share a stress measurement. Kontur estimates it every five minutes from two signals: how far heart rate sits above your resting rate and how far HRV drops below your usual level{records.hrv.some(h => h.t > (d.sleep?.end ?? 0)) ? '' : ' (no daytime HRV was shared today, so only heart rate is used)'}. It cannot tell good excitement from worry.</p></section></>}
    <LongTerm days={days} keys={['stress']} title="Stress over time" /></>
}

/* ---------- One measurement ---------- */
export function Metric({ k, records, bins }: { k: MetricKey; records: DayRecords | null | undefined; bins: StressBin[] }) {
  const { days, status } = useStore(), d = days[days.length - 1], m = METRICS[k]
  const feed = useMemo(() => insights(days, hourLabel).filter(i => i.metrics.includes(k)).slice(0, 3), [days, k])
  if (!m || !d) return <><Bar title="Not found" /><Empty title="This measurement does not exist" text="Go back to the overview and choose one there." /></>
  const v = k === 'hr' ? d.hrLast?.v ?? null : m.get(d), [a, u] = parts(k, v), b = d.base[k], whole = k === 'hrv' || k === 'rhr' || k === 'rr' || k === 'spo2' || k === 'temp'
  const type = ({ hr: 'HeartRate', hrv: 'HeartRateVariabilityRmssd', rhr: 'RestingHeartRate', rr: 'RespiratoryRate', steps: 'Steps', activeKcal: 'ActiveCaloriesBurned', totalKcal: 'TotalCaloriesBurned', spo2: 'OxygenSaturation', temp: 'SkinTemperature', activeMin: 'HeartRate', load: 'HeartRate', weight: 'Weight' } as Partial<Record<MetricKey, string>>)[k], src = status?.types.find(t => t.type === type)
  return <><Bar title={m.name} />
    {v === null ? <Empty title={`No ${m.name.toLowerCase()} today`} text={`This needs ${m.needs.toLowerCase()} from ${hub()}. Either the permission is off, or none of your connected apps records it.`} action={<a className="btn" href="#profile">Check permissions</a>} /> : <div className="bignow"><b>{a}{u && <small>{u}</small>}</b><p>{k === 'hr' ? `measured at ${time(d.hrLast!.t)}. ` : ''}{m.about}{k === 'hrv' && status?.hrv ? (status.hrv === 'sdnn' ? ' Apple Health measures it as SDNN, so the number cannot be compared with RMSSD values from other apps.' : ' Measured as RMSSD.') : ''}</p></div>}
    {whole && b && v !== null && <section><Head title="Against your own range" /><RangeTrack k={k} d={d} color={C.ink} /></section>}
    {(k === 'hr' || k === 'activeMin' || k === 'load') && records && d.strain !== null && <section><Head title="Today" /><Timeline mode="strain" d={d} r={records} bins={bins} /></section>}
    {feed.length > 0 && <section><Head title="What your data says" /><InsightList items={feed} /></section>}
    <LongTerm days={days} keys={[k]} title="Over time" />
    <section><Head title="Where it comes from" /><p className="quiet">{src?.granted ? `${src.source ?? hub()}${src.lastAt ? `, last reading ${date(src.lastAt, { day: 'numeric', month: 'short' })} at ${time(src.lastAt)}` : ''}.` : 'No source is connected for this measurement.'}{status?.kind === 'google-health' && type === 'HeartRate' ? ' Google Health delivers one average per minute.' : ''}{k === 'load' || k === 'activeMin' ? ' Kontur calculates this from heart rate.' : ''}</p></section></>
}
