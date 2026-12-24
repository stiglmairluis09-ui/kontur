/** Behind the three rings: what shaped the score of this day, and how it develops over weeks and months. */
import { insights, mean, METRICS, nums, rangeText, sleepInsights, strainFit, strainFromLoad, strainParts, strainTop, type Day, type DayRecords, type Insight, type MetricKey, type StressBin } from '@core'
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { SleepStudio } from '../charts/SleepStudio'
import { Pair, PeriodBar, SleepHours, SleepStages, SleepTimes, Stat, usePeriod, ZoneMinutes } from '../charts/Stats'
import { Timeline } from '../charts/Timeline'
import { ZoneBar } from '../charts/Zones'
import { DayBar } from '../day'
import { RingHero } from '../stage/Stage'
import type { RingKey } from '../stage/engine'
import { date, dur, full, grp, hourLabel, hub, parts, swap, time, useDay, useStore } from '../store'
import { C, Chev, Delta, Empty, gap, Head, RangeTrack, recColor, SPORT, TONE } from '../ui'
import { titleOf } from './Activity'
import { FitBar, SHORT } from './Home'

export function InsightList({ items }: { items: Insight[] }) {
  return <ul className="lines">{items.map(i => <li key={i.id}><div style={{ '--c': TONE[i.tone] } as CSSProperties}><i /><span><b>{i.title}</b><small>{i.text}</small></span></div></li>)}</ul>
}

/* ---------- The frame all three share ---------- */

const TABS: [RingKey, string][] = [['sleep', 'Sleep'], ['recovery', 'Recovery'], ['strain', 'Strain']]
/** Ring on top, tabs to the other two. A swipe across the ring turns to the next one. */
function Deep({ k, d, children, over }: { k: RingKey; d: Day; children: ReactNode; over: ReactNode }) {
  const at = TABS.findIndex(t => t[0] === k), from = useRef<{ x: number; y: number } | null>(null)
  return <><DayBar parent="home" /><h1 className="vh">{TABS[at][1]}</h1>
    <div className="tabs" role="tablist" aria-label="Your three scores">{TABS.map(([t, l]) => <button key={t} role="tab" aria-selected={t === k} style={{ '--c': t === 'recovery' ? recColor(d.recovery) : C[t] } as CSSProperties} onClick={() => swap(t)}>{l}</button>)}</div>
    <div className="swipe" onPointerDown={e => { from.current = { x: e.clientX, y: e.clientY } }} onPointerUp={e => { const f = from.current; from.current = null; if (!f) return; const dx = e.clientX - f.x, t = TABS[at + (dx < 0 ? 1 : -1)]; if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(e.clientY - f.y) * 1.4 && t) swap(t[0]) }} onPointerCancel={() => { from.current = null }}><RingHero d={d} focus={k} /></div>
    <div className="cols"><div>{children}</div><div>{over}</div></div></>
}
function Over({ children }: { children: (p: ReturnType<typeof usePeriod>) => ReactNode }) { const p = usePeriod(); return <section className="over-time"><Head title="Over time" /><PeriodBar p={p} />{children(p)}</section> }
const Say = ({ children }: { children: ReactNode }) => <p className="lead">{children}</p>
/** One influence on a score: its value, where it lies, and what that means */
function Factor({ href, name, v, u, bar, children, right }: { href?: string; name: string; v: ReactNode; u?: string; bar: ReactNode; children: ReactNode; right?: ReactNode }) {
  const body = <><header><strong>{name}{href && <Chev />}</strong><b>{v}{u && <small>{u}</small>}</b></header>{bar}<p><span>{children}</span>{right && <span>{right}</span>}</p></>
  return <li>{href ? <a href={href}>{body}</a> : <div>{body}</div>}</li>
}
const Meter = ({ v, color, mark }: { v: number; color: string; mark?: number }) => <div className="meter"><i style={{ width: `${Math.min(100, Math.max(1.5, v * 100))}%`, background: color }} />{mark !== undefined && <u style={{ left: `${Math.min(100, mark * 100)}%` }} />}</div>
export function Fact({ n, v, u, a, digits = 0, text, sub, low, flat, near = digits ? 0.15 : 1 }: { n: string; v?: number | null; u?: string; a?: number | null; digits?: number; text?: string; sub?: string; low?: boolean; flat?: boolean; /** Differences below this are as usual */ near?: number }) {
  const df = v != null && a != null ? v - a : null, same = df !== null && Math.abs(df) < near
  return <div><span>{n}</span><b>{text ?? (v == null ? '–' : v.toFixed(digits))}{u && v != null && <small>{u}</small>}</b><em className={df === null || same || flat ? '' : (df < 0) === !!low ? 'good' : 'watch'}>{sub ?? (df === null ? (v === null ? 'No reading' : '') : same ? 'As usual' : `${Math.abs(df).toFixed(digits)} ${df > 0 ? 'above' : 'below'} usual`)}</em></div>
}

/* ---------- Sleep ---------- */

export function Sleep({ records: r }: { records: DayRecords | null | undefined }) {
  const { days } = useStore(), { d, i, today } = useDay(), [pick, setPick] = useState<'awake' | 'rem' | 'light' | 'deep' | null>(null), notes = useMemo(() => sleepInsights(days, i), [days, i]); if (!d) return null
  const s = d.sleep, prev = days.slice(Math.max(0, i - 30), i), avg = (f: (q: Day) => number | null | undefined) => mean(nums(prev.map(f))), session = r?.sleep.find(q => q.start === s?.start), part = (l: string) => d.sleepParts.find(p => p.label === l), tot = d.sleepParts.reduce((a, p) => a + p.weight, 0), counts = (l: string) => `counts ${Math.round(((part(l)?.weight ?? 0) / tot) * 100)}%`
  const over = <Over>{p => <><Stat k="sleepScore" title="Sleep score" p={p} /><SleepHours p={p} /><SleepStages p={p} /><SleepTimes p={p} /></>}</Over>
  return <Deep k="sleep" d={d} over={over}>
    {!s ? <Empty title={today ? 'Last night has not arrived yet' : 'No sleep recorded for this night'} text={`Kontur reads your sleep from ${hub()}. It appears here as soon as your watch has delivered it.`} action={<a className="btn" href="#settings-source">Check the source</a>} /> : <>
      <Say>{s.asleepMin >= d.sleepNeedMin - 10 ? `You slept ${dur(s.asleepMin)} and got all the sleep you needed.` : `You slept ${dur(s.asleepMin)}, ${dur(d.sleepNeedMin - s.asleepMin)} less than you needed.`}{d.sleepDebtMin >= 45 ? ` A sleep debt of ${dur(d.sleepDebtMin)} is left from the last nights.` : ''}</Say>
      <section><Head title="What shaped it" /><ul className="factors card">
        <Factor name="Hours of sleep" v={dur(s.asleepMin)} bar={<Meter v={s.asleepMin / d.sleepNeedMin} color={C.sleep} />} right={counts('Duration')}>{Math.round((s.asleepMin / d.sleepNeedMin) * 100)}% of the {dur(d.sleepNeedMin)} you needed</Factor>
        <Factor name="Continuity" href="#metric-efficiency" v={Math.round(s.efficiency * 100)} u="%" bar={<Meter v={s.efficiency} color={C.sleep} />} right={counts('Continuity')}>{s.awakenings !== null ? `Asleep in bed, ${s.awakenings} ${s.awakenings === 1 ? 'time' : 'times'} awake` : 'Share of the time in bed'}</Factor>
        {s.hasStages && <Factor name="Deep and REM sleep" v={dur(s.deepMin! + s.remMin!)} bar={<Meter v={(s.deepMin! + s.remMin!) / s.asleepMin / 0.6} color={C.sleep} mark={0.52 / 0.6} />} right={counts('Deep and REM')}>{Math.round(((s.deepMin! + s.remMin!) / s.asleepMin) * 100)}% of your sleep</Factor>}
        {s.latencyMin !== null && <Factor name="Falling asleep" v={Math.round(s.latencyMin)} u="min" bar={<Meter v={part('Falling asleep')?.value ?? 0} color={C.sleep} />} right={counts('Falling asleep')}>{avg(q => q.sleep?.latencyMin) !== null ? `usually ${Math.round(avg(q => q.sleep?.latencyMin)!)} min` : ''}</Factor>}</ul></section>
      <section><Head title="The night"><span className="when">{time(s.start)} to {time(s.end)}</span></Head>
        {session && r ? session.stages.length ? <SleepStudio s={session} hr={r.hr} hrv={r.hrv} rr={r.rr} pick={pick} onPick={setPick} typical={{ awake: avg(q => q.sleep?.awakeMin), rem: avg(q => q.sleep?.remMin), light: avg(q => q.sleep?.lightMin), deep: avg(q => q.sleep?.deepMin) }} /> : <p className="quiet">Your source records no sleep stages. Duration, heart rate and score are still there.</p> : <div className="wait tall" />}</section>
      <section><Head title="Your body overnight" /><div className="quad"><Fact n="Average pulse" v={s.avgHr} u="bpm" a={avg(q => q.sleep?.avgHr)} low /><Fact n="Lowest pulse" v={s.minHr} u="bpm" sub={s.minHrAt ? `at ${time(s.minHrAt)}` : undefined} /><Fact n="HRV" v={s.hrv} u="ms" a={avg(q => q.sleep?.hrv)} /><Fact n="Breathing" v={s.rr} u="/min" a={avg(q => q.sleep?.rr)} digits={1} flat /></div></section>
      {notes.length > 0 && <section><Head title="Worth knowing" /><InsightList items={notes} /></section>}
    </>}
  </Deep>
}

/* ---------- Recovery ---------- */

const PART: Record<Day['recoveryParts'][number]['key'], { k: MetricKey; up: string; down: string }> = {
  hrv: { k: 'hrv', up: 'A high HRV', down: 'A low HRV' }, rhr: { k: 'rhr', up: 'A low resting heart rate', down: 'A raised resting heart rate' }, sleep: { k: 'sleepScore', up: 'Good sleep', down: 'Your sleep' },
  rr: { k: 'rr', up: 'Steady breathing', down: 'An unusual breathing rate' }, temp: { k: 'temp', up: 'A normal skin temperature', down: 'An unusual skin temperature' },
}
const tell = (key: keyof typeof PART, d: Day) => { const { k } = PART[key], v = METRICS[k].get(d), b = d.base[k]?.mean, g = v !== null && b !== undefined ? gap(k, v, b) : null; return g?.dir ? `, ${g.text} ${g.dir > 0 ? 'above' : 'below'} usual` : '' }
export function Recovery() {
  const { d, today, upto } = useDay(), feed = useMemo(() => insights(upto, hourLabel).filter(q => q.area === 'recovery' && !q.id.startsWith('today')).slice(0, 3), [upto]); if (!d) return null
  const L = d.recoveryParts.map(p => ({ ...p, push: p.z * p.weight })).sort((a, b) => Math.abs(b.push) - Math.abs(a.push)), up = L.find(p => p.push > 0.08), down = L.find(p => p.push < -0.08)
  const over = <Over>{p => <><Stat k="recovery" p={p} /><Stat k="hrv" title="HRV" p={p} /><Stat k="rhr" p={p} /><Stat k="rr" p={p} /></>}</Over>
  return <Deep k="recovery" d={d} over={over}>
    {d.recovery === null ? <Empty title={today ? 'Last night has not arrived yet' : 'Recovery needs overnight signals'} text="Kontur compares HRV and resting heart rate with your own range. It needs at least one of them, and seven nights to learn what is normal for you." action={<a className="btn" href="#settings-source">Check the source</a>} /> : <>
      <Say>{!up && !down ? 'Every signal was close to what is usual for you.' : [up && `${PART[up.key].up} lifted it the most${tell(up.key, d)}.`, down && `${PART[down.key].down} held it back${tell(down.key, d)}.`].filter(Boolean).join(' ')}</Say>
      <section><Head title="What shaped it" /><ul className="factors card">{[...d.recoveryParts].sort((a, b) => b.weight - a.weight).map(q => { const { k } = PART[q.key], v = METRICS[k].get(d), [a, u] = parts(k, v); return <Factor key={q.key} href={q.key === 'sleep' ? '#sleep' : `#metric-${k}`} name={k === 'sleepScore' ? 'Sleep score' : SHORT(k)} v={a} u={u} bar={<RangeTrack k={k} d={d} color={q.z > 0.6 ? C.recovery : q.z < -0.6 ? C.alert : C.ink} />}><Delta k={k} v={v} avg={d.base[k]?.mean} /></Factor> })}</ul><p className="note">The lit part of each scale is your usual range. It moves with you.</p></section>
      {feed.length > 0 && <section><Head title="Worth knowing" /><InsightList items={feed} /></section>}</>}
  </Deep>
}

/* ---------- Strain ---------- */

export function Strain({ records, bins }: { records: DayRecords | null | undefined; bins: StressBin[] }) {
  const { settings } = useStore(), { d, today, upto } = useDay(), feed = useMemo(() => insights(upto, hourLabel).filter(q => q.area === 'strain').slice(0, 2), [upto]); if (!d) return null
  const over = <Over>{p => <><Stat k="strain" p={p} /><Pair p={p} title="Strain against recovery" /><ZoneMinutes p={p} /><Stat k="steps" p={p} goal={settings.goals.steps} /></>}</Over>, f = strainFit(d), t = d.target ? rangeText(d.target) : ''
  return <Deep k="strain" d={d} over={over}>
    {d.stale ? <Stale /> : d.strain === null ? <Empty title="Strain needs heart rate" text="Kontur adds up how long and how high your heart rate rises during the day." action={<a className="btn" href="#settings-source">Check the source</a>} /> : <>
      <Say>{f === 'within' ? `Inside your target strain of ${t}.` : f === 'above' ? `Past your target strain of ${t}.` : f === 'below' ? (today ? `Your target strain today is ${t}.` : `Below the target strain of ${t}.`) : 'Without recovery, Kontur cannot set a target strain.'}</Say><FitBar d={d} />
      <Origin d={d} />
      <section><Head title="How the day built up" />{records ? <Timeline mode="strain" d={d} r={records} bins={bins} /> : <div className="wait tall" />}</section>
      {d.zones && <section><Head title="Heart-rate zones" /><ZoneBar z={d.zones} maxHr={settings.maxHr} /><p className="note">Zones are shares of your maximum heart rate, set to {settings.maxHr} bpm. If that is not right for you, strain is not either. <a className="link" href="#settings-goals">Change it</a></p></section>}
      <section><Head title="In numbers" /><div className="quad"><Fact n="Steps" text={d.steps === null ? '–' : grp(d.steps)} sub={d.distanceKm !== null ? `${d.distanceKm.toFixed(1)} km` : undefined} /><Fact n="Active calories" text={d.activeKcal === null ? '–' : grp(d.activeKcal)} sub={d.totalKcal !== null ? `${grp(d.totalKcal)} in total` : undefined} /><Fact n="Average pulse" text={d.avgHr === null ? '–' : `${Math.round(d.avgHr)}`} u="bpm" sub="while awake" /><Fact n="Highest pulse" text={d.maxHr === null ? '–' : `${d.maxHr}`} u="bpm" sub={today ? 'so far' : 'that day'} /></div></section>
      {feed.length > 0 && <section><Head title="Worth knowing" /><InsightList items={feed} /></section>}</>}
  </Deep>
}

/** After an update that changed the formulas, until this day has had its turn */
export const Stale = () => <Empty title="This day is being calculated again" text="Strain and stress work differently since this version. Kontur goes through your older days with the next updates, newest first." />
/** Active and passive strain: every session on its own, then everything else */
function Origin({ d }: { d: Day }) {
  const p = strainParts(d), top = strainTop(d.strain); if (!p) return null
  const L = d.workouts.map((w, i) => ({ w, i, v: w.load === null ? null : Math.round(strainFromLoad(w.load)) }))
  return <section><Head title="Where it came from" /><ul className="factors card">
    {L.map(({ w, i, v }) => <Factor key={w.id} href={`#workout-${d.date}-${i}`} name={titleOf(w)} v={v ?? '–'} u={v === null ? undefined : '%'} bar={<Meter v={(v ?? 0) / top} color={SPORT(w.type)} />} right={w.avgHr ? `${Math.round(w.avgHr)} bpm on average` : 'No heart rate'}>{time(w.start)} to {time(w.end)}</Factor>)}
    <Factor name="Everyday movement" v={p.passive} u="%" bar={<Meter v={p.passive / top} color={C.strain} />} right={d.steps === null ? undefined : `${grp(d.steps)} steps${L.length ? ' in all' : ''}`}>{L.length ? 'Everything outside training' : 'No training on this day'}</Factor></ul>
    {L.length > 0 && <p className="note">Each value stands for itself. Strain climbs more slowly the higher it gets, so together they come to {d.strain}% and not to their sum.</p>}</section>
}

/* ---------- One measurement ---------- */

const TYPE: Partial<Record<MetricKey, string>> = { hr: 'HeartRate', hrv: 'HeartRateVariabilityRmssd', rhr: 'RestingHeartRate', rr: 'RespiratoryRate', steps: 'Steps', activeKcal: 'ActiveCaloriesBurned', totalKcal: 'TotalCaloriesBurned', spo2: 'OxygenSaturation', temp: 'SkinTemperature', activeMin: 'HeartRate', load: 'HeartRate', stress: 'HeartRate', nightStress: 'HeartRate', weight: 'Weight', sleepMin: 'SleepSession', deepMin: 'SleepSession', remMin: 'SleepSession', efficiency: 'SleepSession', sleepScore: 'SleepSession' }
export function Metric({ k, records, bins }: { k: MetricKey; records: DayRecords | null | undefined; bins: StressBin[] }) {
  const { status, settings } = useStore(), { d, upto } = useDay(), p = usePeriod(), feed = useMemo(() => insights(upto, hourLabel).filter(q => q.metrics.includes(k)).slice(0, 3), [upto, k]), m = METRICS[k]
  if (!m || !d) return <><DayBar parent="home" /><Empty title="This measurement does not exist" text="Go back to the start screen and choose one there." /></>
  const v = m.get(d), [a, u] = parts(k, v), src = status?.types.find(t => t.type === TYPE[k]), goal = k in settings.goals ? settings.goals[k as keyof typeof settings.goals] : undefined, vital = ['hrv', 'rhr', 'rr', 'spo2', 'temp'].includes(k)
  return <><DayBar parent="home" /><header className="top"><h1>{m.name}</h1></header><div className="cols"><div>
    {v === null ? <Empty title="No reading for this day" text={`This needs ${m.needs.toLowerCase()} from ${hub()}. Either it is not shared, or none of your devices records it.`} action={<a className="btn" href="#settings-source">Check the source</a>} /> : <div className="bignow"><b>{a}{u && <small>{u}</small>}</b><p>{goal ? <span className="delta">{Math.round((v / goal) * 100)}% of your goal of {full(k, goal)}</span> : <Delta k={k} v={v} avg={d.base[k]?.mean} />}</p>{vital && <RangeTrack k={k} d={d} color={C.ink} />}</div>}
    </div><div><PeriodBar p={p} /><Stat k={k} title={SHORT(k)} p={p} goal={goal} H={220} /></div></div>
    {(k === 'activeMin' || k === 'load' || k === 'hr') && records && d.strain !== null && <section><Head title="This day" /><Timeline mode="strain" d={d} r={records} bins={bins} /></section>}
    {feed.length > 0 && <section><Head title="Worth knowing" /><InsightList items={feed} /></section>}
    <section><Head title="About" /><p className="quiet">{m.about}{k === 'hrv' && status?.hrv ? (status.hrv === 'sdnn' ? ' Apple Health measures it as SDNN, so the number cannot be compared with RMSSD values from other apps.' : ' Measured as RMSSD.') : ''}</p>
      <p className="note">{src?.granted ? `From ${src.source ?? hub()}${src.lastAt ? `, last reading ${date(src.lastAt, { day: 'numeric', month: 'short' })} at ${time(src.lastAt)}` : ''}.` : 'No source is connected for this measurement.'}{status?.kind === 'google-health' && TYPE[k] === 'HeartRate' ? ' Google Health delivers one average per minute.' : ''}{k === 'load' || k === 'activeMin' ? ' Calculated from heart rate.' : ''}</p></section></>
}
