import { addDays, dateKey, dayStartOf, effects, METRICS, MIN_DAYS, nameOf, ownTags, tagOf, TAGS, type Effect, type JournalDay, type MetricKey, type Tag } from '@core'
import { useMemo, useState } from 'react'
import { date, full, haptic, store, useStore } from '../store'
import { Back, Bar, C, Check, Head, Plus, Seg, useSize } from '../ui'

/** Until the afternoon the open question is yesterday, because its evening shaped the night */
export function openDay(now: number, j: JournalDay[]) { const t = dayStartOf(now), y = addDays(t, -1); return new Date(now).getHours() < 15 && !j.some(q => q.date === dateKey(y)) ? y : t }
const FEEL = ['Drained', 'Low', 'Okay', 'Good', 'Strong']
const blank = (d: string): JournalDay => ({ date: d, tags: [], feel: null })
/** Tags you use most, for quick notes from the start screen */
export function frequent(j: JournalDay[], n: number): Tag[] {
  const c = new Map<string, number>(); for (const d of j.slice(-60)) for (const t of d.tags) c.set(t, (c.get(t) ?? 0) + 1)
  const L = [...c.entries()].sort((a, b) => b[1] - a[1]).map(([id]): Tag => TAGS.find(t => t.id === id) ?? { id, name: nameOf(id), group: 'Your own' }); return [...L, ...TAGS.filter(t => !c.has(t.id))].slice(0, n)
}
export function TagChips({ tags, day, entry, none = false }: { tags: Tag[]; day: string; entry: JournalDay | undefined; none?: boolean }) {
  const e = entry ?? blank(day), put = (d: JournalDay) => { haptic(); void store.note(d) }
  return <div className="chips tags">{tags.map(t => { const on = e.tags.includes(t.id); return <button key={t.id} aria-pressed={on} onClick={() => put({ ...e, tags: on ? e.tags.filter(q => q !== t.id) : [...e.tags, t.id] })}>{on && <Check />}{t.name}</button> })}
    {none && <button className="none" aria-pressed={!!entry && !e.tags.length} onClick={() => put({ ...e, tags: [] })}>{entry && !e.tags.length && <Check />}None of these</button>}</div>
}

let keepMetric: MetricKey = 'recovery'
export function Journal() {
  const { days, journal, now } = useStore(), [t, setT] = useState(() => openDay(now, journal)), today = dayStartOf(now), key = dateKey(t), by = useMemo(() => new Map(journal.map(j => [j.date, j])), [journal]), entry = by.get(key), [add, setAdd] = useState(''), own = useMemo(() => ownTags(journal), [journal])
  const end = Math.min(addDays(t, 3), today), week = Array.from({ length: 7 }, (_, i) => addDays(end, i - 6)), name = t === today ? 'today' : t === addDays(today, -1) ? 'yesterday' : `on ${date(t, { weekday: 'long' })}`
  const save = (d: JournalDay) => { haptic(); void store.note(d) }, e = entry ?? blank(key), groups = ['Evening', 'Body and mind'] as const
  const addOwn = () => { const n = add.trim(); if (!n) return; const g = tagOf(n.slice(0, 32)), known = TAGS.find(q => q.name.toLowerCase() === n.toLowerCase()); setAdd(''); save({ ...e, tags: [...new Set([...e.tags, (known ?? g).id])] }) }
  return <><Bar title="Journal" parent="more" /><header className="top"><h1>What was {name === 'today' ? 'today' : name === 'yesterday' ? 'yesterday' : name.slice(3)} like?</h1></header><div className="cols"><div>
    <div className="days"><button className="icon" aria-label="Earlier days" onClick={() => { haptic(); setT(addDays(t, -7)) }}><Back /></button>{week.map(d => { const j = by.get(dateKey(d)); return <button key={d} aria-pressed={d === t} aria-label={`${date(d)}${j ? ', noted' : ''}`} onClick={() => { haptic(); setT(d) }}><small>{date(d, { weekday: 'narrow' })}</small><b>{new Date(d).getDate()}</b><i className={j ? 'on' : ''} /></button> })}<button className="icon flip" aria-label="Later days" disabled={t >= today} onClick={() => { haptic(); setT(Math.min(today, addDays(t, 7))) }}><Back /></button></div>
    <h3 className="cap">How did you feel?</h3>
    <div className="feel" role="radiogroup" aria-label="How did you feel?">{FEEL.map((l, i) => <button key={l} role="radio" aria-checked={e.feel === i + 1} onClick={() => save({ ...e, feel: e.feel === i + 1 ? null : i + 1 })}><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" /><circle className="arc" cx="20" cy="20" r="16" pathLength={100} strokeDasharray={`${(i + 1) * 20} 100`} transform="rotate(-90 20 20)" /></svg><span>{l}</span></button>)}</div>
    {groups.map(g => <div key={g}><h3 className="cap">{g}</h3><TagChips tags={TAGS.filter(q => q.group === g)} day={key} entry={entry} /></div>)}
    <h3 className="cap">Your own</h3>{own.length > 0 && <TagChips tags={own} day={key} entry={entry} />}
    <form className="addtag" onSubmit={ev => { ev.preventDefault(); addOwn() }}><input id="own-tag" value={add} maxLength={32} placeholder="Add something, like magnesium" onChange={ev => setAdd(ev.target.value)} aria-label="Add your own" enterKeyHint="done" /><button className="icon" aria-label="Add" disabled={!add.trim()}><Plus /></button></form>
    <p className="note" role="status">{entry ? 'Saved on this device.' : <>Nothing noted yet. <button className="link" onClick={() => save(blank(key))}>None of this applied</button></>}</p>
    </div><Effects days={days} journal={journal} /></div></>
}

function Effects({ days, journal }: { days: ReturnType<typeof useStore>['days']; journal: JournalDay[] }) {
  const [m, setM] = useState<MetricKey>(keepMetric), [open, setOpen] = useState<string | null>(null), { list, waiting } = useMemo(() => effects(days, journal, m), [days, journal, m]), clear = list.filter(e => e.clear), rest = list.filter(e => !e.clear), [all, setAll] = useState(false); keepMetric = m
  const mx = Math.max(1, ...clear.map(e => Math.max(Math.abs(e.low), Math.abs(e.high))), ...(all || !clear.length ? rest.map(e => Math.max(Math.abs(e.low), Math.abs(e.high))) : []))
  const word = { recovery: 'recovery', hrv: 'HRV', sleepScore: 'sleep score' }[m as string] ?? METRICS[m].name.toLowerCase()
  return <section className="effects"><Head title="What it does to you" /><p className="quiet">The difference in your {word} the morning after, compared with days without it.</p>
    <Seg label="Measured by" items={[['recovery', 'Recovery'], ['hrv', 'HRV'], ['sleepScore', 'Sleep']]} value={m} on={v => { setM(v); setOpen(null) }} />
    {!list.length ? <p className="quiet">Kontur needs about two weeks of days before it can compare anything. Until then, note what you do.</p> : <>
      <p className="axis" aria-hidden="true"><span>lower</span><span>higher</span></p>
      {clear.length > 0 ? <ul className="eff">{clear.map(e => <Row key={e.factor.id} e={e} mx={mx} open={open === e.factor.id} on={() => { haptic(); setOpen(open === e.factor.id ? null : e.factor.id) }} days={days} />)}</ul> : <p className="say">Nothing stands out clearly yet.</p>}
      {rest.length > 0 && (all || !clear.length ? <><h3 className="cap">Too close to call</h3><ul className="eff">{rest.map(e => <Row key={e.factor.id} e={e} mx={mx} open={open === e.factor.id} on={() => { haptic(); setOpen(open === e.factor.id ? null : e.factor.id) }} days={days} />)}</ul></> : <button className="link" onClick={() => { haptic(); setAll(true) }}>Show {rest.length} more without a clear difference</button>)}</>}
    {waiting.length > 0 && <><h3 className="cap">Still collecting</h3><ul className="wait2">{waiting.map(w => <li key={w.factor.id}><span>{w.factor.name}</span><i>{Array.from({ length: MIN_DAYS }, (_, i) => <u key={i} className={i < w.have ? 'on' : ''} />)}</i><small>{w.have} of {MIN_DAYS} days</small></li>)}</ul></>}
    <p className="note">Dots show the average difference, lines the range it most likely lies in. A difference counts as clear only when chance is an unlikely explanation. It shows what goes together in your data, not what causes what, and it is no medical advice. Items marked “automatic” come from your measurements.</p></section>
}
function Row({ e, mx, open, on, days }: { e: Effect; mx: number; open: boolean; on: () => void; days: ReturnType<typeof useStore>['days'] }) {
  const [ref, W] = useSize<HTMLSpanElement>(), good = METRICS[e.metric].good * Math.sign(e.diff), c = !e.clear ? '#7F86A0' : good > 0 ? C.recovery : good < 0 ? C.alert : C.calm, x = (v: number) => W / 2 + (v / mx) * (W / 2 - 8), f = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(Math.abs(v) < 10 && e.metric === 'hrv' ? 1 : 0)}`
  const last = e.factor.on.slice(-57, -1)
  return <li><button aria-expanded={open} onClick={on}><span><b>{e.factor.name}</b><small>{e.factor.auto ? 'Automatic, ' : ''}{e.n} days</small></span>
    <span ref={ref} className="ival" aria-hidden="true">{W > 0 && <svg width={W} height="30"><line x1={W / 2} x2={W / 2} y1="0" y2="30" stroke="rgba(176,188,255,.35)" /><line x1={x(e.low)} x2={x(e.high)} y1="15" y2="15" stroke={c} strokeWidth="3" strokeLinecap="round" opacity=".45" /><circle cx={x(e.diff)} cy="15" r="6" fill={c} /></svg>}</span>
    <strong style={{ color: e.clear ? undefined : 'var(--ink2)' }}>{f(e.diff)}{METRICS[e.metric].unit && <small>{METRICS[e.metric].unit}</small>}</strong></button>
    {open && <div className="more2"><p>{METRICS[e.metric].name} averaged <b>{full(e.metric, e.withMean)}</b> after {e.n} days with it and <b>{full(e.metric, e.withoutMean)}</b> after {e.without} days without. The difference most likely lies between {f(e.low)} and {f(e.high)}. {e.factor.auto ? `${e.factor.about}.` : ''}</p>
      <div className="code" role="img" aria-label={`${last.filter(Boolean).length} of the last ${last.length} days`}>{last.map((v, i) => <i key={i} className={v ? 'on' : v === null ? 'na' : ''} style={v ? { background: c } : undefined} title={date(days[days.length - 1 - last.length + i]?.dayStart ?? 0, { day: 'numeric', month: 'short' })} />)}</div><small>The last eight weeks, today on the right</small></div>}</li>
}
