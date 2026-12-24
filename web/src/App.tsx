import { hasData, type MetricKey } from '@core'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Activity } from './pages/Activity'
import { Art, ConnectSheet, Welcome } from './pages/Connect'
import { Metric, Recovery, Sleep, Strain } from './pages/Details'
import { Health, Stress } from './pages/Health'
import { Home } from './pages/Home'
import { Journal } from './pages/Journal'
import { More, Settings } from './pages/More'
import { Breathe, Plan } from './pages/Plan'
import { Session } from './pages/Session'
import { Week } from './pages/Week'
import { StageHost, useStage, vitals } from './stage/Stage'
import { haptic, scrollOf, store, useBins, useDay, useMedia, useRecords, useRoute, useStore } from './store'
import { Chev, Empty, IcActivity, IcBreath, IcHealth, IcHome, IcJournal, IcMore, IcPlan, IcSync, Plus, Sheet } from './ui'

const LEFT = [['home', 'Home', IcHome], ['health', 'Health', IcHealth]] as const, RIGHT = [['activity', 'Activity', IcActivity], ['more', 'More', IcMore]] as const
const tabOf = (r: string) => (r === 'stress' || r === 'breathe' ? 'health' : r.startsWith('workout') ? 'activity' : r.startsWith('settings') || r === 'journal' ? 'more' : ['health', 'activity', 'more'].includes(r) ? r : 'home')

export function App() {
  const st = useStore(), route = useRoute(), wide = useMedia('(min-width:1080px)'), [sheet, setSheet] = useState(false), [plus, setPlus] = useState(false)
  const { d } = useDay(), r = useRecords(d?.date), bins = useBins(d, r), stress = [...bins].reverse().find(b => b.score !== null)?.score ?? null
  const data = useMemo(() => vitals(d, r, stress, st.settings.maxHr), [d, r, stress, st.settings.maxHr]), ready = st.phase === 'ready', empty = !st.days.some(hasData), tab = tabOf(route)
  useEffect(() => { void store.start() }, [])
  useLayoutEffect(() => { window.scrollTo(0, scrollOf(route)) }, [route])
  const page = () => {
    if (route.startsWith('settings-')) return <Settings page={route.slice(9)} onConnect={() => setSheet(true)} />
    if (route === 'more') return <More />
    if (empty) return <Welcome />
    if (route === 'sleep') return <Sleep records={r} />
    if (route === 'recovery') return <Recovery />
    if (route === 'strain') return <Strain records={r} bins={bins} />
    if (route === 'health') return <Health records={r} bins={bins} />
    if (route === 'stress') return <Stress records={r} bins={bins} />
    if (route.startsWith('metric-')) return <Metric key={route} k={route.slice(7) as MetricKey} records={r} bins={bins} />
    if (route.startsWith('workout-')) return <Session key={route} id={route.slice(8)} />
    if (route === 'activity') return <Activity />
    if (route === 'plan') return <Plan />
    if (route === 'breathe') return <Breathe />
    if (route === 'journal') return <Journal />
    if (route === 'week') return <Week />
    return <Home bins={bins} records={r} />
  }
  const link = ([k, l, Ic]: (typeof LEFT)[number] | (typeof RIGHT)[number]) => <a key={k} href={`#${k}`} aria-current={tab === k ? 'page' : undefined} onClick={() => { haptic(); if (route === k) window.scrollTo({ top: 0, behavior: 'smooth' }) }}><Ic /><span>{l}</span></a>
  return <div id="app" className={wide ? 'wide' : ''}>
    <StageHost data={data}><Sweep />
      <main key={ready ? route : st.phase} className={`view ${st.phase}`}>
        {ready ? page() : st.phase === 'loading' ? <div className="loading" role="status"><Art p={st.progress} /><p>Reading your days</p></div> : <><header className="top"><h1>Kontur could not open your data</h1></header><Empty title={st.error ?? 'Unknown problem'} text="Your health data itself is untouched. Try again, or restart the app if this repeats." action={<button className="btn main" onClick={() => void store.start()}>Try again</button>} /></>}
      </main></StageHost>
    {ready && (!empty || route === 'more' || route.startsWith('settings')) && <nav aria-label="Main">{LEFT.map(link)}<button className="plus" aria-label="Quick actions" aria-expanded={plus} onClick={() => { haptic('soft'); setPlus(true) }}><Plus /></button>{RIGHT.map(link)}</nav>}
    <Quick open={plus} close={() => setPlus(false)} /><ConnectSheet open={sheet} close={() => setSheet(false)} />
  </div>
}
/** What you may want to do right now, from every page */
function Quick({ open, close }: { open: boolean; close: () => void }) {
  const { status } = useStore(), run = status?.sync === 'syncing'
  return <Sheet open={open} close={close} title="What would you like to do?"><ul className="list quick">
    {([['journal', IcJournal, 'Note something', 'Late meal, sauna, a bad day: see what it does to you'], ['plan', IcPlan, 'Plan tonight', 'Bedtime, alarm and the training that still fits'], ['breathe', IcBreath, 'Breathe slowly', 'Two minutes to settle down'], ['settings-strava', IcActivity, 'Bring in a run', 'From Strava, or any GPX, TCX or FIT file']] as const).map(([k, Ic, a, b]) => <li key={k}><a href={`#${k}`} onClick={() => { haptic(); close() }}><span className="ico"><Ic /></span><span><b>{a}</b><small>{b}</small></span><Chev /></a></li>)}
    <li><button disabled={run} onClick={() => { haptic(); void store.sync()?.catch(() => {}); close() }}><span className="ico"><IcSync /></span><span><b>{run ? 'Updating' : 'Update now'}</b><small>Look for new data from your watch</small></span></button></li></ul></Sheet>
}
function Sweep() { const { status, rev } = useStore(), { engine } = useStage(); useEffect(() => { if (status?.sync === 'syncing') engine?.sweep() }, [status?.sync, rev]); return null }
