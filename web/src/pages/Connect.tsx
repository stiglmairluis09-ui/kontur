/** Where the data comes from: the first screen, the choice of a source, and what to say while data is missing. */
import { RECORD_TYPES } from '@core'
import { useState, type ReactNode } from 'react'
import { dayName } from '../day'
import { haptic, hub, isNative, onIphone, store, useDay, useStore } from '../store'
import { C, Chev, Sheet } from '../ui'

/** One tap: Google shows your accounts, or the phone shows its own sheet. Nothing to type. */
function Sources({ done, extra }: { done?: () => void; extra?: ReactNode }) {
  const { phone, status } = useStore(), [busy, setBusy] = useState(''), [err, setErr] = useState<string | null>(null), [id, setId] = useState(''), ready = !!phone?.google?.ready
  const run = async (what: string, f: () => Promise<unknown>) => {
    setBusy(what); setErr(null); haptic()
    try { await f(); haptic('success'); done?.() } catch (e) { const m = e instanceof Error ? e.message : 'That did not work.'; if (!/cancelled/i.test(m)) setErr(m) }
    setBusy('')
  }
  const all = [...RECORD_TYPES], fault = err && <p className="err" role="alert">{err}</p>
  if (!phone) return <><p>A web page cannot reach your health data. The Kontur app on your phone can. Here you can look around with sample data or open a file exported from the app.</p><div className="stackrow">{done && <button className="btn main" onClick={done}>Keep looking around</button>}{extra}</div></>
  return <>{onIphone() ? <>
    <p>Choose the Google account that your Fitbit, Pixel Watch or Google Health app uses. Google asks for your consent, then your data appears here.</p>
    {!ready && <div className="form"><label><span>Client ID of your Google project<small>This copy of Kontur was built without one. Paste it once, Kontur remembers it.</small></span><input id="google-client" value={id} onChange={e => setId(e.target.value)} placeholder="…apps.googleusercontent.com" autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="url" /></label></div>}
    {fault}<div className="stackrow"><button className="btn main" disabled={!!busy || (!ready && !id.trim())} onClick={() => void run('google', () => store.connect('google', id.trim() ? { clientId: id.trim() } : {}))}>{busy === 'google' ? 'Waiting for Google' : status?.google?.signedIn ? 'Choose another Google account' : 'Continue with Google'}</button>
      <button className="btn" disabled={!!busy} onClick={() => void run('phone', () => store.connect('phone', { types: all }))}>{busy === 'phone' ? 'Waiting for Apple Health' : 'Use Apple Health instead'}</button>{extra}</div></>
  : <><p>Kontur reads what your watch and apps already store in Health Connect. Fitbit and Pixel Watch data arrives there too, when the Google Health app is allowed to write to it.</p>
    {phone.available === 'not-installed' && <p className="err">Health Connect is not installed on this phone. Install it from Google Play, then come back.</p>}{phone.available === 'needs-update' && <p className="err">Health Connect needs an update before Kontur can read from it.</p>}{phone.available === 'unsupported' && <p className="err">This Android version does not support Health Connect. Android 9 or later is needed.</p>}
    {fault}<div className="stackrow"><button className="btn main" disabled={!!busy} onClick={() => void run('phone', () => (phone.available === 'yes' ? store.connect('phone', { types: all }) : store.phone!.call({ type: 'openHealthApp' })))}>{phone.available === 'yes' ? 'Connect Health Connect' : 'Open Health Connect'}</button>{extra}</div></>}
    <p className="note">Everything stays on this phone. Kontur has no server, and it cannot change anything in your health data.</p></>
}
export function ConnectSheet({ open, close }: { open: boolean; close: () => void }) { return <Sheet open={open} close={close} title="Connect your data"><Sources done={close} /></Sheet> }

/* ---------- Without data ---------- */

const ART = [['sleep', 45, 0.82], ['recovery', 120, 0.7], ['strain', 195, 0.55]] as const
export function Art({ p }: { p?: number }) { return <svg className="art3" viewBox="0 0 240 92" aria-hidden="true">{ART.map(([k, x, f], i) => { const v = p === undefined ? f : Math.min(1, Math.max(0.02, p * 3 - i)); return <g key={k} stroke={C[k]} transform={`rotate(-90 ${x} 46)`}><circle cx={x} cy="46" r="32" opacity=".2" /><circle cx={x} cy="46" r="32" pathLength={100} strokeDasharray={`${v * 100} 100`} strokeWidth="6" strokeLinecap="round" /><circle cx={x} cy="46" r="26" pathLength={100} strokeDasharray={`${v * 88} 100`} opacity=".5" /><circle cx={x} cy="46" r="22" pathLength={100} strokeDasharray={`${v * 74} 100`} opacity=".28" /></g> })}</svg> }
export function Welcome() {
  const { status } = useStore(), some = status?.types.some(t => t.granted), sync = status?.sync === 'syncing' && some, goog = status?.kind === 'google-health', ended = goog && !status.google?.signedIn
  const sample = <button className="btn plain" onClick={() => { haptic(); void store.sample() }}>Look around with sample data</button>
  if (sync) return <div className="welcome"><Art p={status.progress ? status.progress.done / status.progress.total : 0.3} /><h1>Reading your days</h1><p>Last night comes first. Older days follow while you already look around.</p></div>
  if (some && !ended) return <div className="welcome"><Art /><h1>Nothing has arrived yet</h1><p>{goog ? 'Open the Google Health app once so that your tracker can deliver its data. Then check again here.' : status?.kind === 'apple-health' ? 'Either no app has written data to Apple Health yet, or reading is switched off. You find the switches in Settings, Health, Data Access & Devices, Kontur.' : 'Open the app of your watch or ring and switch on sharing with Health Connect. Then check again here.'}</p>{status?.error && <p className="err" role="alert">{status.error}</p>}
    <div className="stackrow"><button className="btn main" onClick={() => { haptic(); void store.sync()?.catch(() => {}) }}>Check again</button></div><details><summary>Use another source<Chev /></summary><Sources extra={sample} /></details></div>
  return <div className="welcome"><Art /><h1>How rested are you today?</h1><Sources extra={sample} /></div>
}

/* ---------- One line above the day when something is missing ---------- */

export function Notice() {
  const { status, at, now } = useStore(), { d, today } = useDay(), [busy, setBusy] = useState(false); if (!status || !d || !isNative(status.kind)) return null
  const goog = status.kind === 'google-health', app = goog ? 'Open the Google Health app once so that your tracker can deliver it.' : `${hub()} has nothing newer.`, again = async (f: () => Promise<unknown> | undefined) => { setBusy(true); haptic(); try { await f() } catch { /* the state says what happened */ } setBusy(false) }
  if (goog && !status.google?.signedIn) return <div className="notice"><p><b>Google ended the sign-in</b>Your days are still here. Choose your account again to receive new ones.</p><button className="btn main" disabled={busy} onClick={() => void again(() => store.connect('google'))}>{busy ? 'Waiting for Google' : 'Choose account'}</button></div>
  if (status.progress) { const { done, total } = status.progress; return <div className="notice slim" role="status"><p>Reading your history, {done} of {total} days</p><i><u style={{ width: `${(done / total) * 100}%` }} /></i></div> }
  if (status.sync === 'syncing') return null
  if (status.error) return <div className="notice slim"><p role="alert">{status.error}</p></div>
  if (at) return null
  if (!today) return <div className="notice slim"><p>Nothing from today has arrived yet, so you see {dayName(d.dayStart, now) === 'Yesterday' ? 'yesterday' : dayName(d.dayStart, now, { weekday: 'long' })}. {app}</p></div>
  return !d.sleep && new Date(now).getHours() < 14 ? <div className="notice slim"><p>Last night has not arrived yet. {app}</p></div> : null
}
