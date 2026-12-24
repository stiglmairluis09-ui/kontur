import { beatsPerKm, bestName, course, hms, inSquare, isFoot, isImported, isRide, mean, mmss, nums, paceOf, sessionNotes, sessionsBefore, speedOf, strainFromLoad, zoneOf, type Course, type Day, type Sample, type Track, type WorkoutFacts } from '@core'
import { scaleLinear } from 'd3-scale'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Along } from '../charts/Along'
import { ZoneBar } from '../charts/Zones'
import { RouteGlyph, RouteMap, useStreets } from '../map/RouteMap'
import { date, dur, grp, haptic, hub, store, time, useMedia, useRecords, useStore } from '../store'
import { Bar, C, Empty, Expand, Head, Seg, SPORT, TONE, useSize, X, ZONE } from '../ui'
import { titleOf } from './Activity'

type Tint = 'pace' | 'hr' | 'alt'
/** One hue that only gets lighter, so brighter always means more */
const mix = (stops: [number, number, number][]) => (x: number) => { const p = Math.min(0.9999, Math.max(0, x)) * (stops.length - 1), i = Math.floor(p), f = p - i; return `rgb(${stops[i].map((v, j) => Math.round(v + (stops[i + 1][j] - v) * f)).join()})` }
const SPEED = mix([[38, 70, 178], [48, 128, 255], [104, 200, 255], [226, 250, 255]]), HEIGHT = mix([[62, 78, 30], [130, 170, 40], [196, 255, 61], [246, 255, 220]])
const LEVELS = 24, GLOW: Record<Tint, string> = { pace: '#3D8BFF', hr: '#FFC247', alt: '#C4FF3D' }

/** The GPS route of a session: loading, there, missing, or waiting for your consent */
function useTrack(d: Day | undefined, w: WorkoutFacts | undefined) {
  const { rev } = useStore(), [s, set] = useState<{ id: string; k: Track | null; busy: boolean; err: string | null } | null>(null), id = w?.id
  useEffect(() => { if (!d || !w || w.route !== 'yes') return; let on = true; store.track(d.date, w.id).then(k => on && set({ id: w.id, k, busy: false, err: null }), e => on && set({ id: w.id, k: null, busy: false, err: e instanceof Error ? e.message : 'The route could not be read.' })); return () => { on = false } }, [id, w?.route, rev])
  const ask = async () => { if (!d || !w) return; set({ id: w.id, k: null, busy: true, err: null }); try { const k = await store.track(d.date, w.id, true); set({ id: w.id, k, busy: false, err: k ? null : 'No route was shared.' }) } catch (e) { set({ id: w.id, k: null, busy: false, err: e instanceof Error ? e.message : 'The route could not be read.' }) } }
  const own = s && s.id === id ? s : null
  return { track: own?.k ?? null, loading: w?.route === 'yes' && !own, busy: !!own?.busy, err: own?.err ?? null, ask }
}

export function Session({ id }: { id: string }) {
  const { days, settings } = useStore(), wide = useMedia('(min-width:1080px)'), day = id.slice(0, 10), i = +id.slice(11), d = days.find(q => q.date === day), w = d?.workouts[i], r = useRecords(d?.date), { track: k, loading, busy, err, ask } = useTrack(d, w)
  const [t, setT] = useState<number | null>(null), [touch, setTouch] = useState(false), square = useMemo(() => (k ? inSquare(k) : null), [k]), c = useMemo(() => (k && w ? course(k, w.distanceKm) : null), [k, w]), hr = useMemo(() => (r && w ? r.hr.filter(h => h.t >= w.start && h.t <= w.end) : []), [r, w]), rest = d?.rhr ?? d?.base.rhr?.mean ?? 60
  const notes = useMemo(() => (d && w ? sessionNotes(days, d, w) : []), [days, d, w]), [more, setMore] = useState(false)
  if (!d || !w) return <><Bar title="Session" parent="activity" /><Empty title="This session is no longer available" text="It may have been deleted in the app that recorded it." action={<a className="btn" href="#activity">All sessions</a>} /></>
  const foot = isFoot(w.type), ride = isRide(w.type), p = paceOf(w), v = speedOf(w), cadence = w.steps && w.movingSec > 300 ? w.steps / (w.movingSec / 60) : null
  const stats: [string, React.ReactNode][] = [
    ...(w.distanceKm ? [['Distance', <>{w.distanceKm.toFixed(2)}<small>km</small></>] as [string, React.ReactNode]] : []),
    [c ? 'Moving time' : 'Time', hms(w.movingSec)],
    ...(ride && v ? [['Speed', <>{v.toFixed(1)}<small>km/h</small></>] as [string, React.ReactNode]] : foot && p ? [['Pace', <>{mmss(p)}<small>/km</small></>] as [string, React.ReactNode]] : []),
    ...(w.avgHr ? [['Average pulse', <>{Math.round(w.avgHr)}<small>bpm</small></>] as [string, React.ReactNode]] : []),
    ...(w.maxHr ? [['Highest pulse', <>{w.maxHr}<small>bpm</small></>] as [string, React.ReactNode]] : []),
    ...(w.climbM != null ? [['Climbed', <>{grp(w.climbM)}<small>m</small></>] as [string, React.ReactNode]] : []),
    ...(cadence ? [['Cadence', <>{Math.round(cadence)}<small>/min</small></>] as [string, React.ReactNode]] : []),
    ...(w.kcal ? [['Active calories', grp(w.kcal)] as [string, React.ReactNode]] : []),
    ...(w.load ? [['Strain', <>{Math.round(strainFromLoad(w.load))}<small>%</small></>] as [string, React.ReactNode]] : []),
  ]
  const best = Object.entries(w.best)
  return <div className="session"><Bar title={titleOf(w)} parent="activity"><span className="when">{date(w.start, { weekday: 'short', day: 'numeric', month: 'short' })}</span></Bar>
    {k && c ? <Route k={k} c={c} hr={hr} rest={rest} maxHr={settings.maxHr} ride={ride} t={t} onT={setT} height={wide ? 460 : 336} /> : loading ? <div className="map wait" style={{ height: 336 }} />
      : w.route === 'ask' || err ? <div className="noroute"><p>{err ?? 'Your phone keeps the route of this session private until you allow it.'}</p>{w.route === 'ask' && <button className="btn" disabled={busy} onClick={() => void ask()}>{busy ? 'Waiting' : 'Show the route'}</button>}</div> : <NoRoute w={w} />}
    <div className="two"><dl className={`stats ${stats.length > 4 ? 's3' : 's2'}`}>{stats.slice(0, stats.length > 9 ? 9 : stats.length).map(([l, q]) => <div key={l}><dt>{l}</dt><dd>{q}</dd></div>)}</dl>
    {notes.length > 0 && <section><Head title="What stands out" /><ul className="notes">{notes.slice(0, more ? 9 : 4).map(n => <li key={n.id} style={{ '--c': TONE[n.tone] } as React.CSSProperties}><i /><div><b>{n.title}</b><p>{n.text}</p></div></li>)}</ul>{notes.length > 4 && !more && <button className="link" onClick={() => { haptic(); setMore(true) }}>Show {notes.length - 4} more</button>}</section>}</div>
    <div className="two">
      <section className="wideleft">{r === undefined || loading ? <div className="wait tall" /> : hr.length || c ? <Along start={w.start} end={w.end} hr={hr} k={k} c={c} rest={rest} maxHr={settings.maxHr} ride={ride} t={t} onT={setT} onTouch={setTouch} /> : <><Head title="Along the way" /><p className="quiet">No heart rate was recorded during this session.</p></>}</section>
      <div>{w.load !== null && <section><Head title="Intensity" /><ZoneBar z={w.zones} maxHr={settings.maxHr} />{w.drop !== null && w.drop >= 5 && <p className="note">Heart rate one minute after the end: {w.drop} bpm lower.</p>}</section>}
      {w.splits.length > 1 && <section><Head title={ride ? 'Every five kilometres' : 'Kilometre by kilometre'} /><Splits w={w} ride={ride} /></section>}</div>
    </div>
    {best.length > 0 && <section><Head title="Fastest stretches" /><dl className="stats s3">{best.map(([km, sec]) => <div key={km}><dt>{bestName(km)}</dt><dd>{hms(sec)}</dd></div>)}</dl></section>}
    <Others days={days} w={w} />
    {touch && t !== null && k && square && w.shape && <div className="peek" aria-hidden="true"><RouteGlyph shape={w.shape} color={SPORT(w.type)} at={square[k.t.reduce((a, q, j) => (Math.abs(q - t) < Math.abs(k.t[a] - t) ? j : a), 0)]} /></div>}
    <p className="note">{isImported(w.id) || w.also ? `From ${w.source === 'Strava' ? 'your Strava export' : 'a file you brought in'}, ${time(w.start)} to ${time(w.end)}.${w.also ? ` Joined with the session in ${hub()}.` : ''}` : `Recorded by ${w.source} from ${time(w.start)} to ${time(w.end)}. Kontur reads it from ${hub()}.`}</p></div>
}

/** Says why a session that covered ground has no map, and what to do about it */
function NoRoute({ w }: { w: WorkoutFacts }) {
  const { status } = useStore(), google = status?.kind === 'google-health'
  if (!store.phone || !w.distanceKm || w.distanceKm < 0.5 || !(isFoot(w.type) || isRide(w.type)) || /indoor|treadmill/i.test(w.type) || Date.now() - w.end < 120_000) return null
  const shut = google && status?.google?.signedIn && status.google.routes === false
  return <div className="noroute"><p>{shut ? 'Kontur may not read routes from Google Health. Choose your account again and tick the box for location.' : `${hub()} has no route for this session. If you recorded it with Strava, you can bring the route in.`}</p><a className="btn" href={shut ? '#settings-source' : '#settings-strava'}>{shut ? 'Open data source' : 'Bring in from Strava'}</a></div>
}

function Route({ k, c, hr, rest, maxHr, ride, t, onT, height }: { k: Track; c: Course; hr: Sample[]; rest: number; maxHr: number; ride: boolean; t: number | null; onT: (t: number | null) => void; height: number }) {
  const [tint, setTint] = useState<Tint>('pace'), [full, setFull] = useState(false), { can, on } = useStreets(), [problem, setProblem] = useState<string | null>(null), [attempt, setAttempt] = useState(0), dlg = useRef<HTMLDialogElement>(null), { status } = useStore(), [vh, setVh] = useState(innerHeight)
  const speed = useMemo(() => c.v.map((_, i) => { const q = nums(c.v.slice(Math.max(0, i - 4), i + 5)); return q.length ? q.reduce((a, b) => a + b, 0) / q.length : 0 }), [c])
  const range = useMemo(() => { const s = [...speed].filter(q => q > 0).sort((a, b) => a - b); return [s[Math.floor(s.length * 0.05)] ?? 0, s[Math.floor(s.length * 0.95)] ?? 1] }, [speed])
  const colors = useMemo(() => {
    const step = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * LEVELS) / LEVELS
    if (tint === 'alt' && c.alt) { const a = Math.min(...c.alt), b = Math.max(...c.alt); return c.alt.map(q => HEIGHT(step((q - a) / Math.max(8, b - a)))) }
    if (tint === 'hr' && hr.length) { let j = 0; return k.t.map(q => { while (j < hr.length - 1 && Math.abs(hr[j + 1].t - q) <= Math.abs(hr[j].t - q)) j++; const z = zoneOf(hr[j].v, maxHr); return Math.abs(hr[j].t - q) > 120_000 || !z ? '#66708F' : ZONE[z - 1] }) }
    return speed.map(q => (q ? SPEED(step((q - range[0]) / (range[1] - range[0] || 1))) : '#3A4259'))
  }, [tint, c, hr, speed, range])
  const i = t === null ? null : k.t.reduce((a, q, j) => (Math.abs(q - t) < Math.abs(k.t[a] - t) ? j : a), 0), pick = (j: number | null) => onT(j === null ? null : k.t[j])
  useEffect(() => { const e = dlg.current; if (!e) return; if (full && !e.open) { setVh(innerHeight); e.showModal() } if (!full && e.open) e.close() }, [full])
  useEffect(() => { const f = () => setVh(innerHeight); addEventListener('resize', f); return () => removeEventListener('resize', f) }, [])
  useEffect(() => { if (!full) return; void store.phone?.call({ type: 'swipe', back: false }).catch(() => {}); return () => { void store.phone?.call({ type: 'swipe', back: true }).catch(() => {}) } }, [full])
  const say = (q: number) => (ride ? `${(q * 3.6).toFixed(0)}` : mmss(1000 / Math.max(0.3, q))), alt = c.alt
  const scale = <p className="scale">{tint === 'pace' ? <><span>{say(range[0])}</span><i style={{ background: `linear-gradient(90deg,${[0, .33, .66, 1].map(SPEED).join()})` }} /><span>{say(range[1])} {ride ? 'km/h' : '/km'}</span></> : tint === 'alt' && alt ? <><span>{Math.round(Math.min(...alt))}</span><i style={{ background: `linear-gradient(90deg,${[0, .33, .66, 1].map(HEIGHT).join()})` }} /><span>{Math.round(Math.max(...alt))} m</span></> : <><span>Easy</span><i style={{ background: `linear-gradient(90deg,${ZONE.map((z, j) => `${z} ${j * 20}% ${(j + 1) * 20}%`).join()})` }} /><span>Hard</span></>}</p>
  const tools = <Seg className="mini" label="Colour the route by" items={[['pace', ride ? 'Speed' : 'Pace'], ...(hr.length ? [['hr', 'Heart rate'] as [Tint, string]] : []), ...(alt ? [['alt', 'Height'] as [Tint, string]] : [])]} value={tint} on={setTint} />
  const credit = on && can ? <small className="credit">{status?.kind !== 'demo' && <><a href="https://openmaptiles.org" target="_blank" rel="noreferrer">© OpenMapTiles</a> </>}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap{status?.kind === 'demo' && ' contributors'}</a></small> : null
  const ask = can && !on && <div className="streets"><p>Show streets and paths around your route? Kontur then loads map data for this area from OpenFreeMap. Their server sees which area you look at, but not your route or your health data.</p><button className="btn" onClick={() => { haptic(); store.settings({ streets: true }) }}>Show streets</button></div>
  return <div className="routebox">
    <div className="mapwrap"><RouteMap k={k} c={c} colors={colors} glow={GLOW[tint]} cursor={i} onCursor={pick} height={height} unitKm={1} attempt={attempt} onProblem={setProblem} onOpen={() => { haptic(); setFull(true) }} />
      <button className="icon expand" aria-label="Open the map in full size" onClick={() => { haptic(); setFull(true) }}><Expand /></button>{scale}{credit}</div>
    <div className="maptools">{tools}</div>
    {!full && ask}
    {problem && <p className="note">Not all streets could be loaded. {/network|offline|connection/i.test(problem) ? 'Check your internet connection.' : problem} <button className="link" onClick={() => { haptic(); setAttempt(attempt + 1) }}>Try again</button></p>}
    <dialog ref={dlg} className="mapdlg" onClose={() => setFull(false)} aria-label="Map">{full && <><RouteMap k={k} c={c} colors={colors} glow={GLOW[tint]} cursor={i} onCursor={pick} height={vh} full unitKm={1} attempt={attempt} onRetry={() => { haptic(); setAttempt(attempt + 1) }} /><button className="icon" aria-label="Close" onClick={() => setFull(false)}><X /></button><div className="maptools">{tools}{scale}</div>{credit}{ask}
      {i !== null && <dl className="float"><div><dt>{(c.d[i] / 1000).toFixed(2)}<small>km</small></dt><dd>after {mmss((k.t[i] - k.t[0]) / 1000)}</dd></div><div><dt>{speed[i] ? say(speed[i]) : '–'}<small>{ride ? 'km/h' : '/km'}</small></dt><dd>{ride ? 'Speed' : 'Pace'}</dd></div>{alt && <div><dt>{Math.round(alt[i])}<small>m</small></dt><dd>Height</dd></div>}</dl>}</>}</dialog>
  </div>
}

/** Each split against the average pace of the whole session: right is faster, left is slower */
function Splits({ w, ride }: { w: WorkoutFacts; ride: boolean }) {
  const avg = w.movingSec / (w.distanceKm || 1), L = w.splits.map((s, i) => ({ ...s, i, per: s.sec / s.km })), full = L.filter(s => s.km > (ride ? 4 : 0.8)), mx = Math.max(8, ...L.map(s => Math.abs(s.per - avg))), top = full.reduce((a, s) => (s.per < a.per ? s : a), full[0] ?? L[0])
  return <div className="splits"><div className="head"><span>km</span><span>slower</span><span>faster</span><span>{ride ? 'km/h' : 'Pace'}</span><span>bpm</span><span>m</span></div>
    {L.map(s => { const q = (avg - s.per) / mx, best = s.i === top.i; return <div key={s.i} className={best ? 'best' : ''}><span>{ride ? Math.min((s.i + 1) * 5, Math.round(w.distanceKm ?? 0)) : s.km > 0.95 ? s.i + 1 : (s.i + s.km).toFixed(1)}</span><span className="off"><i style={q >= 0 ? { left: '50%', width: `${q * 50}%`, background: best ? C.calm : C.strain } : { right: '50%', width: `${-q * 50}%`, background: '#66708F' }} /></span><b>{ride ? (3600 / s.per).toFixed(1) : mmss(s.per)}</b><span>{s.hr ? Math.round(s.hr) : '–'}</span><span>{s.up === null ? '–' : s.up > 0 ? `+${s.up}` : s.up < 0 ? `−${-s.up}` : '0'}</span></div> })}
    <p className="note">The middle is your average of {ride ? `${(3600 / avg).toFixed(1)} km/h` : `${mmss(avg)} per kilometre`}.{!ride && w.splits[w.splits.length - 1].km < 0.95 ? ' The last split is shorter.' : ''}</p></div>
}

/** Pace against pulse for runs, walks and rides. For everything else, the strain of the last sessions. */
function Others({ days, w }: { days: Day[]; w: WorkoutFacts }) {
  const [ref, W] = useSize<HTMLDivElement>(), prev = sessionsBefore(days, w, 24), per = (isFoot(w.type) || isRide(w.type)) && !!paceOf(w) && !!w.avgHr, ride = isRide(w.type), H = 210, name = w.type.toLowerCase()
  const pts = per ? prev.filter(q => q.avgHr && paceOf(q)) : []
  if (per && pts.length >= 5) {
    const all = [...pts, w], sp = all.map(q => speedOf(q)!), hh = all.map(q => q.avgHr!), x = scaleLinear([Math.min(...hh) - 2, Math.max(...hh) + 2], [4, Math.max(5, W - 44)]), y = scaleLinear([Math.min(...sp) * 0.985, Math.max(...sp) * 1.015], [H - 30, 14])
    const ticks = ride ? y.ticks(3).map(q => ({ y: y(q), l: q.toFixed(0) })) : (() => { const a = 3600 / y.domain()[1], b = 3600 / y.domain()[0], st = [5, 10, 15, 20, 30, 60].find(s => (b - a) / s <= 4) ?? 60, o = []; for (let s = Math.ceil(a / st) * st; s <= b; s += st) o.push({ y: y(3600 / s), l: mmss(s) }); return o })()
    const mine = beatsPerKm(w)!, lines = [0.92, 1, 1.08].map(f => mine * f)
    return <section><Head title={`Against your last ${pts.length} ${name}s`} /><p className="quiet">Further up is faster, further left takes fewer heartbeats. Along each dotted line a kilometre costs the same number of beats.</p>
      <div ref={ref} className="others">{W > 0 && <svg width={W} height={H} role="img" aria-label={`Pace against heart rate for ${pts.length + 1} ${name}s`}><defs><clipPath id="oth"><rect x="0" y="6" width={W - 40} height={H - 34} /></clipPath></defs>
        {ticks.map(q => <g key={q.l}><line className="lane" x1="0" x2={W - 40} y1={q.y} y2={q.y} /><text className="lanel" x={W} y={q.y + 4} textAnchor="end">{q.l}</text></g>)}
        <g clipPath="url(#oth)">{lines.map(b => { const [a, z] = x.domain(); return <path key={b} d={`M${x(a)} ${y((a * 60) / b)}L${x(z)} ${y((z * 60) / b)}`} stroke={C.ink3} strokeWidth="1" strokeDasharray="1 6" strokeLinecap="round" /> })}</g>
        {pts.map((q, i) => <circle key={q.id} cx={x(q.avgHr!)} cy={y(speedOf(q)!)} r="4.500" fill={C.strain} opacity={0.25 + 0.6 * (i / pts.length)} />)}
        <circle cx={x(w.avgHr!)} cy={y(speedOf(w)!)} r="13" fill={SPORT(w.type)} opacity=".22" /><circle cx={x(w.avgHr!)} cy={y(speedOf(w)!)} r="6.500" fill="#fff" />
        {x.ticks(Math.max(2, Math.floor(W / 76))).map(q => <text key={q} className="tick" x={Math.max(14, x(q))} y={H - 8} textAnchor="middle">{q}{q === x.ticks(Math.max(2, Math.floor(W / 76)))[0] ? ' bpm' : ''}</text>)}</svg>}</div>
      <p className="note"><i className="k" style={{ background: '#fff' }} />This {name}<i className="k" style={{ background: C.strain }} />Earlier ones, the brighter the more recent. {ride ? 'Speed in km/h.' : 'Pace in minutes per kilometre.'}</p></section>
  }
  const L = [...prev.slice(-11), w].flatMap(q => (q.load === null ? [] : [{ id: q.id, start: q.start, v: strainFromLoad(q.load) }])); if (L.length < 4) return null
  const mx = Math.max(...L.map(q => q.v)), avg = mean(L.slice(0, -1).map(q => q.v))!
  return <section><Head title={`Your last ${L.length} ${/(run|ride|walk|hike|swim)$/.test(name) ? `${name}s` : `${name} sessions`}`} /><p className="quiet">Strain per session, in per cent. This one came to {Math.round(strainFromLoad(w.load ?? 0))}%, the ones before to {Math.round(avg)}% on average.</p><div className="loads" role="img" aria-label={L.map(q => `${date(q.start, { day: 'numeric', month: 'short' })}: ${Math.round(q.v)} per cent`).join(', ')}>{L.map(q => <div key={q.id} className={q.id === w.id ? 'on' : ''}><span>{Math.round(q.v)}</span><i style={{ height: `${(q.v / mx) * 100}%`, background: q.id === w.id ? SPORT(w.type) : undefined }} /></div>)}</div></section>
}
