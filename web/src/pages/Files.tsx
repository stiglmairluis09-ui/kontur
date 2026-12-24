/**
 * Runs from Strava. Its direct access is for paying developers only, but there are two free ways: on an iPhone Strava
 * hands new runs to Apple Health, and everyone may take their own activities along as files.
 */
import { useState } from 'react'
import { date, grp, haptic, hub, store, useStore } from '../store'
import { Bar, Head } from '../ui'

const n = (x: number, one: string, many = `${one}s`) => `${grp(x)} ${x === 1 ? one : many}`
export function Files() {
  const { phone, files: f, stored: s, status } = useStore(), [sure, setSure] = useState(false), o = f?.out, busy = !!f?.busy, kind = phone?.kind ?? 'google-health', apple = kind === 'apple-health' && !!phone?.lastSync
  const day = (t: number) => date(t, { day: 'numeric', month: 'short', year: 'numeric' })
  return <><Bar title="Runs from Strava" parent="more" />
    {!phone ? <p className="quiet">Strava hands out your own activities as files. The Kontur app on your phone reads them and joins them with your pulse, strain and sleep. This web page has no place to keep them.</p>
      : <div className="card pad srcbox"><b>{s?.count ? `${n(s.count, 'session')} from files` : 'Bring in your runs'}</b>
        <p>{s?.count && s.first && s.last ? `${s.routes === s.count ? 'All of them have a route' : `${grp(s.routes)} of them ${s.routes === 1 ? 'has' : 'have'} a route`}. ${s.count > 1 ? `From ${day(s.first)} to ${day(s.last)}.` : `From ${day(s.first)}.`}` : `Kontur takes route, pace, height and pulse from the files and joins them with the day in ${status && status.kind !== 'demo' ? hub() : 'your health app'}.`}</p>
        {busy && <div className="load" role="status"><p>{f!.all ? `Reading ${grp(Math.min(f!.done + 1, f!.all))} of ${n(f!.all, 'file')}` : 'Opening the file'}</p><i><u style={{ width: `${f!.all ? (f!.done / f!.all) * 100 : 2}%` }} /></i></div>}
        {!busy && o && <p className="msg" role="status">{o.added ? `${n(o.added, 'new session')} added.` : o.known ? 'Nothing new.' : 'No session found.'}{o.known ? ` ${n(o.known, 'was', 'were')} already there.` : ''}{o.old ? ` ${n(o.old, 'file is', 'files are')} older than a year and stayed out.` : ''}{o.empty ? ` ${n(o.empty, 'file holds', 'files hold')} no recording.` : ''}</p>}
        {!busy && o && o.broken > 0 && <p className="err" role="alert">{n(o.broken, 'file')} could not be read. {o.reason}</p>}{f?.error && <p className="err" role="alert">{f.error}</p>}
        <div className="row"><button className="btn main" disabled={busy} onClick={() => { haptic(); void store.chooseFiles() }}>{busy ? 'Reading' : s?.count ? 'Choose more files' : 'Choose files'}</button>{busy && <button className="btn" onClick={() => { haptic(); store.stopFiles() }}>Stop</button>}</div></div>}
    {kind !== 'health-connect' && <section><Head title="New runs, by themselves" /><ol className="how"><li>In the Strava app, open You, then the settings icon, Manage Apps and Devices and Health. Connect it, allow workouts and routes, and switch on Send to Health.</li>{!apple && <li>In the Google Health app, open Connections, then Apps and services and Apple Health. Allow at least workouts, workout routes and distance.</li>}<li>From then on Kontur finds your runs in {apple ? 'Apple Health' : 'Google Health'}, like everything else.</li></ol>
      <p className="note">Strava only passes on the route of runs you record with the Strava app itself. If a run arrives without its route, bring in its file.</p></section>}
    <section><Head title="All your activities at once" /><ol className="how"><li>Sign in on strava.com in your browser. The Strava app itself cannot export.</li><li>Open Settings, then My Account. Under Download your account choose Get Started, then Request download. The same page can also delete your account, so take only that step.</li><li>Strava sends you a link by email, usually within a few hours. Load the ZIP file onto this phone.</li><li>Choose the ZIP file here. You do not have to unpack it.</li></ol></section>
    <section><Head title="A single run" /><ol className="how"><li>Open the run on strava.com, tap the three dots and choose Export GPX.</li><li>Choose the file here, or share it and pick Kontur.</li></ol>
      <p className="note">GPX, TCX and FIT files from other apps and watches work as well. Kontur looks back twelve months. Of an archive it opens only the activities, not your messages, photos or profile, and nothing leaves this phone. <a className="link" href="https://support.strava.com/hc/en-us/articles/216918437" target="_blank" rel="noreferrer">How Strava explains the export</a></p></section>
    {phone && !!s?.count && <ul className="list card acts"><li><button className="danger" disabled={busy} onClick={() => (sure ? void store.forgetFiles().then(() => setSure(false)) : (haptic(), setSure(true)))}><span><b>{sure ? 'Tap again to remove them' : 'Remove sessions from files'}</b><small>What your watch recorded stays</small></span></button></li></ul>}</>
}
