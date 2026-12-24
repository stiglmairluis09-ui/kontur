import { addDays, bestEfforts, bestName, daysWithin, dayStartOf, hms, isFoot, isRide, mean, mmss, nums, paceOf, speedOf, type Day, type WorkoutFacts } from '@core'
import { useMemo, useState } from 'react'
import { RouteGlyph } from '../map/RouteMap'
import { date, dur, go, grp, haptic, hub, time, useRecords, useStore } from '../store'
import { Arrow, Back, Empty, Head, Seg, SPORT, SportIcon, useSize } from '../ui'

/** Monday of the week a day belongs to */
const monday = (t: number) => addDays(t, -((new Date(t).getDay() + 6) % 7))
const minutes = (w: WorkoutFacts) => (w.end - w.start) / 60_000
export function titleOf(w: WorkoutFacts) { const h = new Date(w.start).getHours(), t = w.type; return `${h < 5 ? 'Night' : h < 11 ? 'Morning' : h < 14 ? 'Midday' : h < 18 ? 'Afternoon' : 'Evening'} ${t === 'HIIT' ? t : t.toLowerCase()}` }
/** The one figure that says most about a session, and what goes with it */
export function headline(w: WorkoutFacts): { a: string; au: string; b: string } {
  const p = paceOf(w), v = speedOf(w)
  if (w.distanceKm && w.distanceKm > 0.3) return { a: w.distanceKm.toFixed(w.distanceKm < 10 ? 2 : 1), au: 'km', b: isRide(w.type) && v ? `${v.toFixed(1)} km/h` : isFoot(w.type) && p ? `${mmss(p)} /km` : hms(w.movingSec) }
  return { a: String(Math.round(minutes(w))), au: 'min', b: w.avgHr ? `${Math.round(w.avgHr)} bpm` : '' }
}

let keepWeek = 0, keepSport = 'all', keepView: 'time' | 'steps' | 'strain' = 'time'
export function Activity() {
  const { days, settings, now } = useStore(), [back, setBack] = useState(keepWeek), [sport, setSport] = useState(keepSport), [view, setView] = useState(keepView); keepWeek = back; keepSport = sport; keepView = view
  const first = addDays(monday(dayStartOf(now)), -7 * back), week = useMemo(() => Array.from({ length: 7 }, (_, i) => { const t = addDays(first, i); return { t, day: days.find(d => d.dayStart === t) ?? null } }), [days, first])
  const oldest = days[0]?.dayStart ?? now, all = week.flatMap(q => (q.day ? q.day.workouts.map((w, i) => ({ w, i, d: q.day! })) : [])), list = all.filter(q => sport === 'all' || q.w.type === sport).reverse(), kinds = [...new Set(all.map(q => q.w.type))]
  const usual = useMemo(() => { const by = new Map<number, number>(), a = addDays(monday(dayStartOf(now)), -7 * 8); for (const d of days) if (d.dayStart >= a && d.dayStart < monday(dayStartOf(now))) by.set(monday(d.dayStart), (by.get(monday(d.dayStart)) ?? 0) + d.workouts.reduce((s, w) => s + minutes(w), 0)); return by.size >= 3 ? mean([...by.values()]) : null }, [days])
  const total = all.reduce((s, q) => s + minutes(q.w), 0), sum = (f: (d: Day) => number | null) => nums(week.map(q => q.day && f(q.day))).reduce((a, b) => a + b, 0), dist = all.reduce((s, q) => s + (q.w.distanceKm ?? 0), 0), up = all.reduce((s, q) => s + (q.w.climbM ?? 0), 0)
  const open = !back && usual !== null && total < usual, move = (n: number) => { haptic(); setBack(Math.max(0, back + n)); setSport('all') }
  const top = list.find(q => q.w.shape)
  if (!days.some(d => d.workouts.length || d.steps !== null)) return <><header className="top"><h1>Activity</h1></header><Empty title="No activity yet" text={`Kontur shows sessions and steps from ${hub()}. Record one with your watch, or allow access to exercise.`} action={<a className="btn" href="#settings-source">Check permissions</a>} /></>
  return <>
    <header className="weekbar"><button className="icon" aria-label="Earlier week" disabled={addDays(first, -1) < oldest} onClick={() => move(1)}><Back /></button><h1>{back === 0 ? 'This week' : back === 1 ? 'Last week' : `${date(first, { day: 'numeric', month: 'short' })} to ${date(addDays(first, 6), { day: 'numeric', month: 'short' })}`}</h1><button className="icon flip" aria-label="Later week" disabled={!back} onClick={() => move(-1)}><Back /></button></header><div className="cols"><div className="stay">
    <div className="weeksum"><p className="huge">{total >= 60 ? <>{Math.floor(total / 60)}<small>h</small> {String(Math.round(total % 60)).padStart(2, '0')}<small>min</small></> : <>{Math.round(total)}<small>min</small></>}</p>
      <p className="quiet">{usual === null ? 'of training' : open ? `of training, ${dur(usual - total)} to go until your usual week` : Math.abs(total - usual) < 12 ? 'of training, just like your usual week' : `of training, ${dur(Math.abs(total - usual))} ${total > usual ? 'more' : 'less'} than your usual week`}</p></div>
    <Seg label="Show" items={[['time', 'Training'], ['steps', 'Steps'], ['strain', 'Strain']]} value={view} on={setView} />
    <Week week={week} view={view} goal={settings.goals.steps} now={now} />
    <dl className="stats s3"><div><dt>Sessions</dt><dd>{all.length}</dd></div><div><dt>{view === 'steps' ? 'Steps a day' : dist > 0 ? 'Distance' : 'Active minutes'}</dt><dd>{view === 'steps' ? grp(sum(d => d.steps) / Math.max(1, week.filter(q => q.day?.steps != null).length)) : dist > 0 ? <>{dist.toFixed(dist < 100 ? 1 : 0)}<small>km</small></> : grp(sum(d => d.activeMin))}</dd></div><div><dt>{up > 0 ? 'Climbed' : 'Active calories'}</dt><dd>{up > 0 ? <>{grp(up)}<small>m</small></> : grp(sum(d => d.activeKcal))}</dd></div></dl></div>

    <div><section><Head title="Sessions" />
      {kinds.length > 1 && <div className="chips" role="radiogroup" aria-label="Sport">{['all', ...kinds].map(k => <button key={k} role="radio" aria-checked={k === sport} onClick={() => { haptic(); setSport(k) }}>{k === 'all' ? 'All' : <><SportIcon type={k} s={18} />{k}</>}</button>)}</div>}
      {!list.length && <p className="quiet">{back ? 'You recorded no session in this week.' : 'No session yet this week.'}</p>}
      {list.length > 0 && <ul className="rows">{list.map(q => (q === top ? <li key={q.w.id} className="top1"><Lead {...q} /></li> : <Row key={q.w.id} {...q} />))}</ul>}</section>
    <Volume days={days} back={back} on={n => { haptic(); setBack(n); setSport('all'); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />
    <Bests days={days} /></div></div>
  </>
}

/** One week as seven columns. Training is stacked by session, steps carry the goal line. */
function Week({ week, view, goal, now }: { week: { t: number; day: Day | null }[]; view: 'time' | 'steps' | 'strain'; goal: number; now: number }) {
  const val = (d: Day | null) => (!d ? 0 : view === 'time' ? d.workouts.reduce((s, w) => s + minutes(w), 0) : view === 'steps' ? d.steps ?? 0 : d.strain ?? 0), mx = view === 'strain' ? 100 : Math.max(view === 'steps' ? goal * 1.1 : 60, ...week.map(q => val(q.day)))
  return <div className={`week ${view}`} role="img" aria-label={week.map(q => `${date(q.t, { weekday: 'long' })}: ${view === 'time' ? `${Math.round(val(q.day))} minutes` : view === 'steps' ? `${grp(val(q.day))} steps` : `strain ${val(q.day)}`}`).join(', ')}>
    {view === 'steps' && <u style={{ bottom: `calc(26px + (100% - 50px) * ${goal / mx})` }}><small>Goal {grp(goal)}</small></u>}
    {week.map(q => { const v = val(q.day), today = dayStartOf(now) === q.t; return <div key={q.t} className={`${today ? 'today' : ''} ${q.t > now ? 'later' : ''}`}>
      <span>{v ? (view === 'steps' ? (v / 1000).toFixed(1) + 'k' : Math.round(v)) : ''}</span>
      <i style={{ height: `calc((100% - 50px) * ${v / mx})` }} className={view === 'steps' && v >= goal ? 'hit' : ''}>{view === 'time' && q.day?.workouts.map(w => <b key={w.id} style={{ flexGrow: minutes(w), background: SPORT(w.type) }} />)}</i>
      <small>{date(q.t, { weekday: 'short' })}</small></div> })}
  </div>
}
interface Item { w: WorkoutFacts; i: number; d: Day }
const when = (w: WorkoutFacts) => `${date(w.start, { weekday: 'long' })}, ${time(w.start)}`
function Lead({ w, i, d }: Item) {
  const h = headline(w)
  return <button className="lead2" onClick={() => go(`workout-${d.date}-${i}`)} style={{ '--c': SPORT(w.type) } as React.CSSProperties}>
    <span className="art"><RouteGlyph shape={w.shape!} color={SPORT(w.type)} /></span>
    <span className="who"><SportIcon type={w.type} /><span><strong>{titleOf(w)}</strong><small>{when(w)}</small></span></span>
    <span className="nums"><span><b>{h.a}<small>{h.au}</small></b><small>Distance</small></span><span><b>{hms(w.movingSec)}</b><small>Time</small></span><span><b>{h.b.split(' ')[0]}<small>{h.b.split(' ')[1]}</small></b><small>{isRide(w.type) ? 'Speed' : 'Pace'}</small></span></span>
  </button>
}
function Row({ w, i, d }: Item) {
  const h = headline(w), r = useRecords(w.shape ? undefined : d.date), hr = r?.hr.filter(q => q.t >= w.start && q.t < w.end) ?? []
  return <li><button onClick={() => go(`workout-${d.date}-${i}`)}>
    <span className="art">{w.shape ? <RouteGlyph shape={w.shape} color={SPORT(w.type)} /> : <Beat hr={hr} color={SPORT(w.type)} />}</span>
    <span><strong>{titleOf(w)}</strong><small>{when(w)}</small></span>
    <span className="r"><b>{h.a}<small>{h.au}</small></b><small>{h.b}</small></span></button></li>
}
/** Heart rate of an indoor session as a small mirrored shape */
function Beat({ hr, color }: { hr: { t: number; v: number }[]; color: string }) {
  if (hr.length < 6) return <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 32h48" stroke={color} strokeWidth="2" opacity=".5" /></svg>
  const n = 13, k = hr.length / n, v = Array.from({ length: n }, (_, i) => { const q = hr.slice(Math.floor(i * k), Math.floor((i + 1) * k)); return q.reduce((a, b) => a + b.v, 0) / q.length }), lo = Math.min(...v) - 8, hi = Math.max(...v)
  return <svg viewBox="0 0 64 64" aria-hidden="true">{v.map((q, i) => { const l = 5 + ((q - lo) / (hi - lo)) * 20; return <line key={i} x1={8 + i * 4} x2={8 + i * 4} y1={32 - l} y2={32 + l} stroke={color} strokeWidth="2.400" strokeLinecap="round" /> })}</svg>
}
/** Hours of training in the last twelve weeks, by sport. A tap opens that week above. */
function Volume({ days, back, on }: { days: Day[]; back: number; on: (n: number) => void }) {
  const { now } = useStore(), [ref, W] = useSize<HTMLDivElement>(), H = 168, foot = 24, start = monday(dayStartOf(now))
  const all = useMemo(() => Array.from({ length: 24 }, (_, i) => { const n = 23 - i, a = addDays(start, -7 * n), by = new Map<string, number>(); for (const w of daysWithin(days, a, addDays(a, 6)).flatMap(d => d.workouts)) by.set(w.type, (by.get(w.type) ?? 0) + minutes(w)); return { n, a, by, min: [...by.values()].reduce((s, v) => s + v, 0) } }), [days, start])
  const L = all.slice(12), hi = Math.max(...L.map(q => q.min)); if (!hi) return null
  const full = L.slice(0, -1), avg = mean(full.map(q => q.min)) ?? 0, old = days[0].dayStart <= all[0].a ? mean(all.slice(0, 12).map(q => q.min)) : null, kinds = [...L.reduce((m, q) => { q.by.forEach((v, k) => m.set(k, (m.get(k) ?? 0) + v)); return m }, new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]).map(q => q[0]), cw = W / 12, y = (v: number) => ((H - foot - 22) * v) / hi, diff = old === null ? 0 : avg - old
  const short = (m: number) => `${Math.floor(Math.round(m) / 60)}:${String(Math.round(m) % 60).padStart(2, '0')}`
  return <section><Head title="Twelve weeks" /><div className="statcard"><header className="stat"><div><h3>Training a week</h3><p><span className="delta">{old === null || Math.abs(diff) < 5 ? <em>{old === null ? 'Hours of training, by sport' : 'The same as in the twelve weeks before'}</em> : <><Arrow up={diff > 0} />{dur(Math.abs(diff))} <em>vs the twelve weeks before</em></>}</span></p></div><div className="val"><b>{dur(avg)}</b><span>average</span></div></header>
    <div ref={ref} className="vol" style={{ height: H }}>{W > 0 && L.map((q, i) => { let b = 0; const d = new Date(q.a), first = i > 0 && d.getDate() <= 7; return <button key={q.n} aria-pressed={q.n === back} style={{ left: i * cw, width: cw }} aria-label={`Week from ${date(q.a, { day: 'numeric', month: 'long' })}: ${dur(q.min)} of training`} onClick={() => on(q.n)}><svg width={cw} height={H} aria-hidden="true">
      {kinds.map(k => { const v = q.by.get(k); if (!v) return null; const y1 = H - foot - y(b); b += v; const h = y(v); return <rect key={k} x={cw / 2 - Math.min(10, cw * 0.34)} width={Math.min(20, cw * 0.68)} y={y1 - h} height={Math.max(2, h - 1.5)} rx="3" fill={SPORT(k)} /> })}
      {q.min > 0 && (cw > 26 || i % 2 === 1) && <text className="vtag sm" x={cw / 2} y={H - foot - y(q.min) - 6} textAnchor="middle">{short(q.min)}</text>}{!q.min && <circle cx={cw / 2} cy={H - foot - 5} r="2" className="none" />}
      <text className="tick" x={cw / 2} y={H - 6} textAnchor="middle">{first || !i ? date(q.a, { month: 'short' }).slice(0, 3) : ''}</text></svg></button> })}</div>
    <ul className="legend2">{kinds.slice(0, 6).map(k => <li key={k}><i style={{ '--c': SPORT(k) } as React.CSSProperties} />{k}</li>)}</ul></div></section>
}
function Bests({ days }: { days: Day[] }) {
  const run = useMemo(() => bestEfforts(days, 'run'), [days]), ride = useMemo(() => bestEfforts(days, 'ride'), [days]); if (!run.length && !ride.length) return null
  const L = [...run.map(q => ({ ...q, k: 'Run' })), ...(run.length < 3 ? ride.map(q => ({ ...q, k: 'Ride' })) : [])]
  return <section><Head title="Your best times" /><ul className="bests">{L.map(q => <li key={q.k + q.km}><button onClick={() => go(`workout-${q.day.date}-${q.i}`)}><small>{q.k === 'Ride' ? 'Ride, ' : ''}{bestName(q.km)}</small><b>{hms(q.sec)}</b><small>{date(q.day.dayStart, { day: 'numeric', month: 'short' })}</small></button></li>)}</ul><p className="note">The fastest stretch of each length inside any {run.length ? 'run' : 'ride'} with GPS that Kontur can see.</p></section>
}
/** Short list for the strain page */
export function Sessions({ days, limit }: { days: Day[]; limit: number }) {
  const L = [...days].reverse().flatMap(d => [...d.workouts].reverse().map(w => ({ d, w, i: d.workouts.indexOf(w) }))).slice(0, limit)
  return L.length ? <ul className="rows">{L.map(q => <Row key={q.w.id} {...q} />)}</ul> : <p className="quiet">No training sessions in this period.</p>
}
