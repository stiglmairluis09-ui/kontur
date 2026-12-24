import { addDays, expectNight, lastStart, MIN, nextStep, plannedStrain, rangeText, strainTop, TAXING, word, type Day, type NightPlan, type Option } from '@core'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Dial } from '../charts/Dial'
import { back, date, dur, haptic, reduced, store, time, usePlan, useRecords, useStore } from '../store'
import { Bar, C, Chev, Empty, Head, Seg, SPORT, SportIcon } from '../ui'

export function Plan() {
  const { days, settings, now } = useStore(), { plan, free, options } = usePlan(), d = days[days.length - 1], records = useRecords(d?.date), [bedSet, setBed] = useState<number | null>(null)
  useEffect(() => { setBed(null) }, [plan?.morning, plan?.wake])
  if (!plan || !d) return null
  if (!days.slice(-21).some(q => q.sleep)) return <><Bar title="Tonight" /><Empty title="Planning needs a few nights" text="Kontur works out your bedtime from how you usually sleep. Wear your watch for a few nights, or allow access to sleep." action={<a className="btn" href="#settings-source">Check permissions</a>} />{options.length > 0 && <Training d={d} options={options} plan={plan} now={now} />}</>
  const bed = bedSet ?? plan.bed, x = expectNight(days, plan, bed, plan.wake), key = free ? 'free' : 'work', left = (plan.bed - now) / 3_600_000, evening = left < 5
  const setWake = (t: number) => store.settings({ wake: { ...settings.wake, [key]: Math.round((t - plan.morning) / MIN) } }), step = (k: number) => { haptic(); setWake(plan.wake + k * MIN) }
  const o = options[0], s = o && plannedStrain(d, o.perMin, 0), last = o && s?.reach && s.fit !== 'above' ? lastStart(plan, Math.max(20, s.reach[0])) : null
  const next = nextStep(d, plan, options, now)?.kind, title = left < 0.25 ? 'Time to put the phone away' : next === 'enough' ? 'You did more than enough, tonight is for recovery' : next === 'light' ? 'Keep it light and go to bed early' : next === 'train' ? 'There is still room for training today' : evening ? 'The day is done, now sleep well' : 'In balance so far, now protect your night'
  const train = <Training key="t" d={d} options={options} plan={plan} now={now} />
  return <><Bar title="Tonight" /><header className="top"><h1>{title}</h1></header><div className="cols"><div className="stay">
    <Dial now={now} plan={plan} bed={bed} wake={plan.wake} onBed={setBed} onWake={setWake} last={d.sleep} r={records} rest={d.rhr ?? d.base.rhr?.mean ?? 60} maxHr={settings.maxHr} train={last} label={bedSet === null ? 'Lights out' : 'If you go to bed at'} />
    <p className="legend"><span><i style={{ background: C.sleep }} />Tonight</span>{last !== null && last > now && <span><i className="dots" style={{ '--c': C.strain } as React.CSSProperties} />Training fits until {time(last)}</span>}<span><i className="thin" style={{ background: C.sleep }} />Last night and today, inside</span></p>
    <div className="wake"><span><b>Alarm on {date(plan.morning, { weekday: 'short' })}</b><small>{settings.wake[key] === null ? `Your usual time on ${free ? 'weekends' : 'workdays'}` : <>Set by you for {free ? 'weekends' : 'workdays'}. <button className="link" onClick={() => { haptic(); store.settings({ wake: { ...settings.wake, [key]: null } }) }}>Use your usual time</button></>}</small></span><div><button aria-label="Five minutes earlier" onClick={() => step(-5)}>−</button><output>{time(plan.wake)}</output><button aria-label="Five minutes later" onClick={() => step(5)}>+</button></div></div>
    <dl className="stats s2"><div><dt>Asleep, about</dt><dd>{dur(x.asleepMin)}</dd></div><div><dt>Of the sleep you need</dt><dd>{Math.round(x.share * 100)}<small>%</small></dd></div><div><dt>In bed</dt><dd>{dur((plan.wake - bed) / MIN)}</dd></div><div><dt>Likely sleep score</dt><dd>{x.score}<small>{word.sleep(x.score).toLowerCase()}</small></dd></div></dl>
    {bedSet !== null && Math.abs(bedSet - plan.bed) >= 5 * MIN && <p className="say">{bedSet > plan.bed ? `Going to bed ${dur((bedSet - plan.bed) / MIN)} later costs you about ${dur(Math.max(0, plan.needMin - x.asleepMin))} of the sleep you need.` : `${dur((plan.bed - bedSet) / MIN)} earlier than needed. That helps to catch up on missed sleep.`} <button className="link" onClick={() => { haptic(); setBed(null) }}>Back to {time(plan.bed)}</button></p>}
    </div><div>{!evening && train}
    <Why plan={plan} />
    <section><Head title="Wind down" /><a className="card1" href="#breathe"><Rings /><span><b>Two minutes of slow breathing</b><small>A ring to follow, with a gentle tap at every turn. Many people find it easier to settle afterwards.</small></span><Chev /></a></section>
    {evening && train}</div></div>
  </>
}

function Why({ plan }: { plan: NightPlan }) {
  const L = plan.parts.filter(p => p.min > 0), COL = [C.sleep, C.strain, C.alert, '#66708F'], tot = L.reduce((a, p) => a + p.min, 0), diff = plan.usualBed === null ? null : Math.round((plan.bed - addDays(plan.morning, 0)) / MIN - plan.usualBed)
  return <section><Head title="Why this bedtime" /><div className="stack" aria-hidden="true">{plan.parts.map((p, i) => p.min > 0 && <i key={p.label} style={{ flexGrow: p.min, background: COL[i] }} />)}</div>
    <ul className="sum">{plan.parts.map((p, i) => p.min > 0 && <li key={p.label}><i style={{ background: COL[i] }} /><span>{p.label}</span><b>{dur(p.min)}</b></li>)}<li className="total"><i /><span>In bed</span><b>{dur(tot)}</b></li></ul>
    <p className="note">{diff === null ? '' : Math.abs(diff) < 15 ? 'That is close to your usual bedtime. ' : `That is ${dur(Math.abs(diff))} ${diff < 0 ? 'earlier' : 'later'} than your usual bedtime. `}Lying awake is what you usually needed over the last three weeks. You change the sleep goal under More.</p></section>
}

let keep: { id: string; min: number | null; effort: Effort } = { id: '', min: null, effort: 'usual' }
type Effort = 'easy' | 'usual' | 'hard'
/** Tries a session before you do it: what it would add to today, and whether that fits */
function Training({ d, options, plan, now }: { d: Day; options: Option[]; plan: NightPlan; now: number }) {
  const [id, setId] = useState(options.some(o => o.id === keep.id) ? keep.id : options[0]?.id ?? ''), o = options.find(q => q.id === id) ?? options[0], [effort, setEffort] = useState<Effort>(keep.effort)
  const rate = !o ? 0 : effort === 'easy' ? o.easy * (o.from === 'you' ? 0.86 : 1) : effort === 'hard' ? o.hard * (o.from === 'you' ? 1.12 : 1) : o.perMin, base = o && d.strain !== null ? plannedStrain(d, rate, 0) : null
  const start = !o ? 30 : base?.reach && base.reach[1] >= 10 ? Math.min(o.usualMin, Math.max(10, base.reach[1])) : o.usualMin, [min, setMin] = useState<number | null>(keep.id === id ? keep.min : null), m = min ?? start; keep = { id, min, effort }
  if (d.strain === null || !o) return <section><Head title="Try a session" /><p className="quiet">Kontur needs heart rate from today to say what still fits. Allow heart rate for the app that records it.</p></section>
  const p = plannedStrain(d, rate, m), t = d.target, top = strainTop(p.strain, d.strain, t?.[1]), at = (v: number) => `${(v / top) * 100}%`, late = lastStart(plan, m), tooLate = o.perMin > TAXING && now > late, noun = o.from === 'you' ? o.name.toLowerCase() : `${o.name.toLowerCase()} session`, reach = p.reach && p.reach[1] >= 5 ? p.reach : null
  return <section className="try"><Head title="Try a session" /><p className="quiet">See what it would do to today before you do it.</p>
    <div className="chips" role="radiogroup" aria-label={o.from === 'you' ? 'Sport' : 'Intensity'}>{options.map(q => <button key={q.id} role="radio" aria-checked={q.id === o.id} onClick={() => { haptic(); setId(q.id); setMin(null) }}>{q.from === 'you' && <SportIcon type={q.name} s={18} />}{q.name}</button>)}</div>
    {o.from === 'you' && <Seg label="Effort" items={[['easy', 'Easier'], ['usual', 'As usual'], ['hard', 'Harder']]} value={effort} on={setEffort} />}
    <label className="mins"><span>Duration <output>{dur(m)}</output></span><input id="try-min" type="range" min="5" max="150" step="5" value={m} onChange={e => { if (+e.target.value !== m) haptic(); setMin(+e.target.value) }} /></label>
    <div className="gauge" role="img" aria-label={`Strain would go from ${d.strain}% to ${p.strain}%${t ? `, today’s target is ${rangeText(t)}` : ''}`} style={{ '--c': SPORT(o.name) } as React.CSSProperties}>{t && <i className="band" style={{ left: at(t[0]), width: at(t[1] - t[0]) }}><small>Target {rangeText(t)}</small></i>}<i className="now" style={{ width: at(d.strain) }} /><i className="add" style={{ left: at(d.strain), width: at(Math.max(1, p.strain - d.strain)) }} /><b style={{ left: `${Math.min(93, Math.max(7, (p.strain / top) * 100))}%` }}>{p.strain}%</b></div>
    <p className="say"><strong>{p.fit === 'within' ? 'That fits today.' : p.fit === 'above' ? 'That is more than your recovery suggests.' : p.fit === 'below' ? 'That leaves you below today’s target.' : 'Your target is not known yet.'}</strong> Strain would go from {d.strain}% to about {p.strain}%. {reach ? (reach[0] > 0 ? `Between ${dur(reach[0])} and ${dur(reach[1])} would fit.` : p.fit === 'above' ? `Up to ${dur(reach[1])} would fit.` : '') : d.target && d.strain > d.target[1] ? 'You are already above today’s target.' : 'You are close to the top of today’s target.'}{tooLate ? ` It would end less than three hours before bed, which can make it harder to fall asleep.` : o.perMin > TAXING && late - now < 6 * 3_600_000 ? ` Start before ${time(late)} to leave three hours before bed.` : ''}</p>
    <p className="note">{o.from === 'you' ? `Based on your last ${o.n} sessions of this kind${o.bpm ? `, usually at ${o.bpm[0] === o.bpm[1] ? o.bpm[0] : `${o.bpm[0]} to ${o.bpm[1]}`} bpm on average` : ''}.` : `A ${noun} means ${o.bpm![0]} to ${o.bpm![1]} bpm for you. Once you have recorded a few sessions, Kontur uses those instead.`}</p></section>
}

/* ---------- Breathing ---------- */

const Rings = ({ k = 1 }: { k?: number }) => <svg className="breath" viewBox="-60 -60 120 120" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <circle key={i} r={(12 + i * 5.500) * k} />)}</svg>
const PATTERNS: { id: string; name: string; steps: [string, number][] }[] = [{ id: 'calm', name: '4 in, 6 out', steps: [['Breathe in', 4], ['Breathe out', 6]] }, { id: 'box', name: 'Box', steps: [['Breathe in', 4], ['Hold', 4], ['Breathe out', 4], ['Hold', 4]] }, { id: 'long', name: '4, 7, 8', steps: [['Breathe in', 4], ['Hold', 7], ['Breathe out', 8]] }]
const TOTAL = 120
export function Breathe() {
  const [id, setId] = useState('calm'), [run, setRun] = useState(false), [t, setT] = useState(0), p = PATTERNS.find(q => q.id === id)!, len = p.steps.reduce((a, s) => a + s[1], 0), done = t >= TOTAL, seen = useRef(-1)
  useEffect(() => {
    if (!run) return
    let raf = 0; const t0 = performance.now() - (t < TOTAL ? t * 1000 : 0), f = (n: number) => { const s = (n - t0) / 1000; setT(s); if (s < TOTAL) raf = requestAnimationFrame(f); else { setRun(false); haptic('success') } }
    raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf)
  }, [run])
  let q = t % len, i = 0; while (q >= p.steps[i][1]) { q -= p.steps[i][1]; i++ }
  const [name, secs] = p.steps[i], x = q / secs, e = 0.5 - Math.cos(Math.PI * x) / 2, full = name === 'Breathe in' ? e : name === 'Breathe out' ? 1 - e : p.steps[i - 1]?.[0] === 'Breathe in' ? 1 : 0, gap = reduced() ? 4 : run ? 1.9 + 5 * full : 3.4
  const phase = Math.floor(t / len) * 10 + i; useEffect(() => { if (run && seen.current !== phase) { seen.current = phase; haptic('soft') } }, [phase, run])
  const rings = useMemo(() => Array.from({ length: 16 }, (_, j) => j), [])
  return <><Bar title="Slow breathing" parent="health" />
    <Seg label="Rhythm" items={PATTERNS.map(q => [q.id, q.name])} value={id} on={v => { setId(v); setT(0); setRun(false) }} />
    <button className="breathe" onClick={() => { haptic('soft'); if (done) setT(0); setRun(!run) }} aria-label={run ? 'Pause' : 'Start'}>
      <svg viewBox="-170 -170 340 340" aria-hidden="true">{rings.map(j => <circle key={j} r={58 + j * gap} style={{ opacity: 0.95 - j * 0.052 }} />)}{t > 0 && <circle className="prog" r="166" pathLength={100} strokeDasharray={`${Math.min(100, (t / TOTAL) * 100)} 100`} transform="rotate(-90)" />}</svg>
      <span><b>{done && !run ? 'Done' : run ? name : t > 0 ? 'Paused' : 'Start'}</b><small>{done && !run ? 'Two minutes' : run ? Math.ceil(secs - q) : `${Math.ceil((TOTAL - t) / 60)} min`}</small></span></button>
    <p className="quiet">Breathe through your nose and let the ring set the pace. If it feels uncomfortable, stop and breathe normally.</p>
    {done && !run && <div className="row"><button className="btn main" onClick={() => back('health')}>Done</button></div>}</>
}
