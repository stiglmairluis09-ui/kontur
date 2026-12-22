import { type MetricKey, type RecordType } from '@core'
import { useEffect, useMemo, useState } from 'react'
import { Activity } from './pages/Activity'
import { Metric, Recovery, Sleep, Strain, Stress } from './pages/Details'
import { Home } from './pages/Home'
import { Journal } from './pages/Journal'
import { Breathe, Plan } from './pages/Plan'
import { Profile } from './pages/Profile'
import { Session } from './pages/Session'
import { RingHero, StageHost, useStage, vitals } from './stage/Stage'
import type { RingKey } from './stage/engine'
import { go, haptic, hasNative, hub, isApple, isNative, onIphone, store, useBins, useMedia, useRecords, useRoute, useStore } from './store'
import { C, Chev, Empty, IcActivity, IcHome, IcJournal, IcPlan, IcProfile, Seg, Sheet } from './ui'

const NAV = [['home', 'Home', IcHome], ['plan', 'Plan', IcPlan], ['activity', 'Activity', IcActivity], ['journal', 'Journal', IcJournal], ['profile', 'Profile', IcProfile]] as const
const tabOf = (r: string) => (r === 'breathe' ? 'plan' : r.startsWith('workout') ? 'activity' : NAV.some(n => n[0] === r) ? r : 'home')
const RING = ['sleep', 'recovery', 'strain']

export function App() {
  const st = useStore(), route = useRoute(), wide = useMedia('(min-width:1080px)'), [sheet, setSheet] = useState(false)
  const d = st.days[st.days.length - 1], r = useRecords(d?.date), bins = useBins(d, r)
  const stress = [...bins].reverse().find(b => b.score !== null)?.score ?? null
  const data = useMemo(() => vitals(d, r, stress, st.settings.maxHr), [d, r, stress, st.settings.maxHr])
  useEffect(() => { void store.start() }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [route])
  const pane = wide && (route === 'home' || RING.includes(route) || route === 'stress' || route.startsWith('metric-'))
  const focus = RING.includes(route) ? (route as RingKey) : null
  const empty = !st.days.some(x => x.sleep || x.hrLast || x.steps !== null || x.hrv !== null || x.rhr !== null)
  const page = () => {
    if (route === 'profile') return <Profile onConnect={() => setSheet(true)} />
    if (empty) return <Welcome onConnect={() => setSheet(true)} />
    if (route === 'sleep') return <Sleep wide={wide} />
    if (route === 'recovery') return <Recovery wide={wide} records={r} />
    if (route === 'strain') return <Strain wide={wide} records={r} bins={bins} />
    if (route === 'stress') return <Stress records={r} bins={bins} />
    if (route.startsWith('metric-')) return <Metric key={route} k={route.slice(7) as MetricKey} records={r} bins={bins} />
    if (route.startsWith('workout-')) return <Session key={route} id={route.slice(8)} />
    if (route === 'plan') return <Plan records={r} />
    if (route === 'breathe') return <Breathe />
    if (route === 'activity') return <Activity />
    if (route === 'journal') return <Journal />
    return <Home wide={wide} bins={bins} records={r} onStatus={() => go('profile')} />
  }
  const tab = tabOf(route)
  return <div id="app" className={`${pane ? 'withpane' : ''} ${wide ? 'wide' : ''}`}>
    <StageHost data={data} className={pane ? 'inpane' : ''}>
      <Sweep />
      {pane && st.phase === 'ready' && <aside className="pane"><RingHero d={d} focus={focus} /></aside>}
      <main key={st.phase === 'ready' ? route : st.phase} className={`view ${st.phase}`}>
        {st.phase === 'ready' ? page() : st.phase === 'loading' ? <Loading p={st.progress} /> : <><header className="top"><h1>Kontur could not open your data</h1></header><Empty title={st.error ?? 'Unknown problem'} text="Your health data itself is untouched. Try again, or restart the app if this repeats." action={<button className="btn main" onClick={() => void store.start()}>Try again</button>} /></>}
      </main>
    </StageHost>
    <nav aria-label="Main">{NAV.map(([k, l, Ic]) => <a key={k} href={`#${k}`} aria-current={tab === k ? 'page' : undefined} onClick={() => haptic()}><Ic /><span>{l}</span></a>)}</nav>
    <Connect open={sheet} close={() => setSheet(false)} />
  </div>
}
function Welcome({ onConnect }: { onConnect: () => void }) {
  const { status } = useStore(), some = status?.types.some(t => t.granted), sync = status?.sync === 'syncing'
  return <><header className="top"><h1>{sync ? 'Reading your history' : some ? 'Waiting for your first data' : 'Let Kontur see how you are doing'}</h1></header>
    <Empty title={sync ? 'This can take a few minutes' : some ? `Nothing has arrived from ${hub()} yet` : 'Nothing is shared with Kontur yet'} text={sync ? 'The newest days arrive first. You can leave the app, the import continues next time.' : some ? isApple() ? 'Either no app has written data yet, or reading is switched off. Apple does not tell Kontur which. Check it under Settings, Health, Data Access & Devices, Kontur. Kontur needs one night for sleep and about seven nights to learn what is normal for you.' : status?.kind === 'google-health' ? 'Open the Google Health app so that your tracker can deliver its data, then check again.' : 'Open the app of your watch or ring and switch on sharing with Health Connect. Kontur needs one night for sleep and about seven nights to learn what is normal for you.' : '' + `Allow access to sleep, heart rate and activity in ${onIphone() ? 'Apple Health or Google Health' : hub()}. Everything stays on this phone.`}
      action={sync ? undefined : <div className="row"><button className="btn main" onClick={some ? () => void store.sync() : onConnect}>{some ? 'Check again' : onIphone() ? 'Connect your health data' : `Connect ${hub()}`}</button><button className="btn" onClick={() => void store.sample()}>Look around with sample data</button></div>} />
    {status?.error && <p className="err" role="alert">{status.error}</p>}</>
}
function Sweep() { const { status, rev } = useStore(), { engine } = useStage(); useEffect(() => { if (status?.sync === 'syncing') engine?.sweep() }, [status?.sync, rev]); return null }
/** The three rings draw themselves while the days are read */
function Loading({ p }: { p: number }) {
  return <div className="loading" role="status"><svg viewBox="0 0 200 184" aria-hidden="true">{([['sleep', 60, 60], ['recovery', 140, 60], ['strain', 100, 129]] as const).map(([k, x, y], i) => <g key={k} transform={`rotate(-90 ${x} ${y})`} stroke={C[k]}><circle cx={x} cy={y} r="48" opacity=".2" /><circle cx={x} cy={y} r="48" pathLength="1" strokeDasharray={`${Math.min(1, Math.max(0.02, p * 3 - i))} 1`} strokeWidth="3" strokeLinecap="round" /></g>)}</svg><p>Reading your days</p></div>
}

const GROUPS: { title: string; why: string; types: RecordType[]; need?: boolean }[] = [
  { title: 'Sleep', why: 'Sleep sessions with stages and their exact times. Needed for the sleep score and the night chart.', types: ['SleepSession'], need: true },
  { title: 'Heart', why: 'Heart rate, resting heart rate and HRV. Needed for recovery, strain and the stress estimate.', types: ['HeartRate', 'RestingHeartRate', 'HeartRateVariabilityRmssd'], need: true },
  { title: 'Movement', why: 'Steps, distance, calories and training sessions with their routes.', types: ['Steps', 'Distance', 'ActiveCaloriesBurned', 'TotalCaloriesBurned', 'ExerciseSession'] },
  { title: 'Overnight signals', why: 'Breathing, blood oxygen and temperature. They make recovery more precise.', types: ['RespiratoryRate', 'OxygenSaturation', 'BodyTemperature', 'SkinTemperature'] },
  { title: 'Body', why: 'Weight and blood pressure, shown in your profile.', types: ['BloodPressure', 'Weight'] },
]
const GOOGLE_STEPS = ['Open console.cloud.google.com in a browser and create a project.', 'Search for “Google Health API” and enable it.', 'Under Google Auth Platform, Audience: choose External and add your own Google address as a test user.', 'Under Data access, add four read-only Google Health scopes: sleep, activity and fitness, health metrics, and location for the routes of your runs and rides.', 'Under Clients, create a client of type iOS with the bundle ID app.kontur.health. Copy its client ID.']
function Connect({ open, close }: { open: boolean; close: () => void }) {
  const { status } = useStore(), native = isNative(status?.kind), phone = onIphone(), [src, setSrc] = useState<'apple' | 'google' | null>(null), google = phone && (src ?? (status?.kind === 'google-health' ? 'google' : 'apple')) === 'google', here = google ? 'Google Health' : phone ? 'Apple Health' : hub()
  const [on, setOn] = useState(() => GROUPS.map(() => true)), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false), [cid, setCid] = useState<string | null>(null), id = cid ?? status?.google?.clientId ?? ''
  const go2 = async (f: () => Promise<unknown>) => { setBusy(true); setErr(null); try { await f(); close() } catch (e) { setErr(e instanceof Error ? e.message : `${here} did not answer.`) } setBusy(false) }
  return <Sheet open={open} close={close} title={native || hasNative() ? (phone ? 'Connect your health data' : `Connect ${here}`) : 'Connect your health data'}>
    {native && phone && <Seg label="Source" items={[['apple', 'Apple Health'], ['google', 'Google Health']]} value={google ? 'google' : 'apple'} on={v => { setSrc(v); setErr(null) }} />}
    {native && google ? <>
      <p>For Fitbit, Pixel Watch and everything else you see in the Google Health app. Kontur reads it straight from your Google account and stores it only on this phone. It cannot change anything there.</p>
      <div className="form gform"><label><span>Client ID</span><input id="google-client" value={id} onChange={e => setCid(e.target.value)} placeholder="…apps.googleusercontent.com" autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="url" /></label></div>
      <details><summary>How to get a client ID<Chev /></summary><p>Google lets you read your own data through a free project of your own. You set it up once, best on a computer.</p><ol className="steps">{GOOGLE_STEPS.map(s => <li key={s}>{s}</li>)}</ol><p>While the project is in testing, Google ends the sign-in after seven days. If you set it to “In production” under Audience, it normally lasts. Google then warns that the app is not verified. That app is yours.</p></details>
      {status?.kind === 'apple-health' && status.lastSync && <p className="note">Kontur uses one source at a time. Switching starts your history again from Google Health.</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row"><button className="btn main" disabled={busy || !id.trim()} onClick={() => void go2(() => store.google(id))}>{busy ? 'Waiting for Google' : 'Sign in with Google'}</button></div></>
    : <><p>Kontur reads what your watch and apps already store in {here} on your phone. It never writes there and sends nothing to a server.</p>
    <ul className="types">{GROUPS.map((g, i) => <li key={g.title}><label><span><b>{g.title}</b><small>{g.why}</small></span><input type="checkbox" role="switch" id={`grp-${i}`} checked={on[i]} onChange={e => { haptic(); setOn(on.map((v, j) => (j === i ? e.target.checked : v))) }} /></label></li>)}</ul>
    {!native && hasNative() ? <div className="row"><button className="btn main" onClick={() => { close(); void store.own() }}>Switch to my own data</button></div> : native ? <>
      {status!.available === 'not-installed' && <p className="err">Health Connect is not installed on this phone. Install it from Google Play, then come back.</p>}{status!.available === 'needs-update' && <p className="err">Health Connect needs an update before Kontur can read from it.</p>}{status!.available === 'unsupported' && <p className="err">{phone ? 'Apple Health is not available on this device.' : 'This Android version does not support Health Connect. Android 9 or later is needed.'}</p>}{phone && status!.available === 'yes' && <p className="note">iPhone shows its own list next. Switch on what you want to share there. Apple asks only once, later changes are made in Settings, Health, Data Access & Devices.</p>}{!phone && <p className="note">Fitbit and Pixel Watch data arrives here too, when the Google Health app is allowed to write to Health Connect.</p>}{err && <p className="err" role="alert">{err}</p>}
      <div className="row"><button className="btn main" disabled={busy || !on.some(Boolean)} onClick={() => (status!.available === 'yes' ? void go2(() => store.grant(GROUPS.flatMap((g, i) => (on[i] ? g.types : [])), true)) : void store.native()!.call({ type: 'openHealthApp' }))}>{status!.available === 'yes' ? `Continue to ${here}` : `Open ${here}`}</button></div></>
      : <><p className="err">A web page cannot reach your health data. The Kontur app can: Health Connect on Android, Apple Health or Google Health on iPhone. In the browser you can use sample data or import a file exported from the app.</p><div className="row"><button className="btn main" onClick={close}>Keep looking around</button></div></>}</>}
  </Sheet>
}
