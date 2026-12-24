/** Which day you look at: the arrows in every header, the calendar behind them, and the state of the data. */
import { addDays, dayAt, dayStartOf, hasData, latestIndex } from '@core'
import { useState, type ReactNode } from 'react'
import { back, date, go, haptic, store, useDay, useStore } from './store'
import { Back, IcSync, recColor, Sheet } from './ui'

export const dayName = (t: number, now: number, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => (t === dayStartOf(now) ? 'Today' : t === addDays(dayStartOf(now), -1) ? 'Yesterday' : date(t, o))

/** Header of every page that shows one day: something on the left, the day in the middle, something on the right */
export function DayBar({ left, right, parent }: { left?: ReactNode; right?: ReactNode; parent?: string }) {
  const { days, now } = useStore(), { d, i } = useDay(), [cal, setCal] = useState(false); if (!d) return null
  const turn = (k: number) => { haptic(); store.pick(days[i + k].date) }, last = latestIndex(days)
  return <header className="daybar"><div>{parent ? <button className="icon" onClick={() => back(parent)} aria-label="Back"><Back /></button> : left}</div>
    <div className="day"><button className="icon" aria-label="Earlier day" disabled={i <= 0} onClick={() => turn(-1)}><Back /></button><button className="name" onClick={() => { haptic(); setCal(true) }} aria-label={`${date(d.dayStart)}. Open the calendar`}>{dayName(d.dayStart, now)}</button><button className="icon flip" aria-label="Later day" disabled={i >= last} onClick={() => turn(1)}><Back /></button></div>
    <div>{right}</div><Calendar open={cal} close={() => setCal(false)} /></header>
}

/** One month, every day with its recovery as a ring */
function Calendar({ open, close }: { open: boolean; close: () => void }) {
  const { days, now } = useStore(), { d } = useDay(), [m, setM] = useState<number | null>(null)
  const base = m ?? d?.dayStart ?? now, b = new Date(base), first = new Date(b.getFullYear(), b.getMonth(), 1), lead = (first.getDay() + 6) % 7, n = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate()
  const turn = (k: number) => { haptic(); setM(new Date(b.getFullYear(), b.getMonth() + k, 1).getTime()) }, shut = () => { setM(null); close() }
  const older = (days[0]?.dayStart ?? now) < first.getTime(), newer = new Date(b.getFullYear(), b.getMonth() + 1, 1).getTime() <= now
  return <Sheet open={open} close={shut} title={date(first.getTime(), { month: 'long', year: 'numeric' })}>
    <div className="cal"><div className="calnav"><button className="icon" aria-label="Earlier month" disabled={!older} onClick={() => turn(-1)}><Back /></button><button className="icon flip" aria-label="Later month" disabled={!newer} onClick={() => turn(1)}><Back /></button></div>
      <div className="grid">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => <small key={w}>{w}</small>)}{Array.from({ length: lead }, (_, i) => <span key={`l${i}`} />)}
        {Array.from({ length: n }, (_, i) => {
          const t = addDays(first.getTime(), i), q = dayAt(days, t), ok = hasData(q), v = q?.recovery ?? null
          return <button key={t} disabled={!ok} aria-current={q && q.date === d?.date ? 'date' : undefined} aria-label={`${date(t)}${v !== null ? `, recovery ${v}` : ''}`} onClick={() => { haptic(); store.pick(q!.date); shut() }}>
            <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18" />{v !== null && <circle cx="22" cy="22" r="18" pathLength={100} strokeDasharray={`${v} 100`} transform="rotate(-90 22 22)" style={{ stroke: recColor(v) }} />}</svg><b>{i + 1}</b></button> })}</div>
      <p className="note">Each ring is the recovery of that morning.</p></div>
  </Sheet>
}

export const ago = (ms: number) => (ms < 90_000 ? 'Now' : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : ms < 86_400_000 ? `${Math.floor(ms / 3_600_000)} h` : `${Math.floor(ms / 86_400_000)} d`)
/** How old the data is. A tap looks for something newer. */
export function Fresh() {
  const { status, now } = useStore(); if (!status) return null
  if (status.kind === 'demo') return <button className="fresh" onClick={() => go('settings-source')}>Sample</button>
  if (status.kind === 'file') return <button className="fresh" onClick={() => go('settings-source')}>Import</button>
  const run = status.sync === 'syncing', t = status.lastSync, text = run ? 'Updating' : status.sync === 'error' ? 'Retry' : t ? ago(now - t) : 'Update'
  return <button className={`fresh ${status.sync}`} disabled={run} onClick={() => { haptic(); void store.sync()?.catch(() => {}) }} aria-label={run ? 'Looking for new data' : `${t ? `Last updated ${ago(now - t)} ago. ` : ''}Look for new data`}><IcSync />{text}</button>
}
