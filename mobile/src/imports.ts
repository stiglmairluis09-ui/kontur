/**
 * Sessions from files you chose, for example from Strava's archive. No health source can deliver them again,
 * so they live next to your notes and stay when the source changes. The sources ask this module to join them
 * with every day they read or calculate.
 */
import { addDays, CALC, dayStartOf, emptyDay, joinDay, mean, mergeSessions, nums, patchDay, routesOf, sameSession, summarizeDay, type DayFacts, type DayRecords, type ImportedSession, type Track } from '@core'
import * as db from './db'
import { notes } from './journal'

const DAY = 86_400_000
type Row = { json: string; track: string | null }
const parse = (r: Row): ImportedSession => ({ ...JSON.parse(r.json), track: r.track ? JSON.parse(r.track) : null })
export async function between(a: number, b: number) { return (await (await notes()).getAllAsync<Row>('SELECT json, track FROM sessions WHERE start >= ? AND start < ? ORDER BY start', a, b)).map(parse) }

let changes = 0
/** Counts up whenever sessions come or go. A day that was calculated in between is not up to date yet. */
export const revision = () => changes
/** Stores sessions. One that is already there is completed, not doubled. Remembers which days have changed. */
export async function add(list: ImportedSession[]): Promise<{ added: number; known: number }> {
  changes++; const d = await notes(); let added = 0, known = 0; const days: number[] = []
  for (const s of list) {
    const old = (await between(s.start - DAY, s.end)).find(o => o.id === s.id || sameSession(o, s)), { track, ...rest } = old ? mergeSessions(old, s) : s
    if (old) { known++; days.push(dayStartOf(old.start)) } else added++
    await d.runAsync('INSERT INTO sessions (id, start, end, json, track) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET start = excluded.start, end = excluded.end, json = excluded.json, track = excluded.track', rest.id, rest.start, rest.end, JSON.stringify(rest), track ? JSON.stringify(track) : null)
    days.push(dayStartOf(rest.start))
  }
  changes++; await redo(days); return { added, known }
}
export async function summary() {
  const r = await (await notes()).getFirstAsync<{ n: number; k: number; a: number | null; b: number | null }>('SELECT COUNT(*) AS n, COUNT(track) AS k, MIN(start) AS a, MAX(start) AS b FROM sessions')
  return { count: r?.n ?? 0, routes: r?.k ?? 0, first: r?.a ?? null, last: r?.b ?? null }
}
export async function forget() { changes++; const d = await notes(), l = await d.getAllAsync<{ start: number }>('SELECT start FROM sessions'); await d.execAsync('DELETE FROM sessions;'); await redo(l.map(r => dayStartOf(r.start))) }

/* ---------- For the health sources ---------- */

/** Days with their imported sessions, and the routes that belong to them */
export async function join(days: DayRecords[]): Promise<{ days: DayRecords[]; routes: Record<string, Track | null> }> {
  if (!days.length) return { days, routes: {} }
  const t = days.map(d => d.dayStart), l = await between(Math.min(...t), Math.max(...days.map(d => d.dayEnd)))
  return l.length ? { days: days.map(d => joinDay(d, l)), routes: routesOf(l) } : { days, routes: {} }
}
export const joined = async (d: DayRecords) => (await join([d])).days[0]
export async function trackOf(id: string): Promise<Track | null | undefined> { const r = await (await notes()).getFirstAsync<{ track: string | null }>('SELECT track FROM sessions WHERE id = ?', id); return r ? (r.track ? JSON.parse(r.track) : null) : undefined }

export const present = (r: Record<string, Track | null>) => Object.fromEntries(Object.entries(r).filter((e): e is [string, Track] => e[1] !== null))

/** Days that have to be read again, because sessions were added or removed. Kept until it has happened. */
export async function open(): Promise<number[]> { return JSON.parse((await db.getKv('redo')) ?? '[]') }
export async function redo(days: number[]) { const l = [...new Set([...(await open()), ...days])].sort((a, b) => b - a); await db.setKv('redo', l.length ? JSON.stringify(l) : null) }
export async function finished(from: number, to = Infinity) { const l = (await open()).filter(d => d < from || d >= to); await db.setKv('redo', l.length ? JSON.stringify(l) : null) }

/** Puts the sessions into stored days without reading them again. That takes a moment instead of minutes. */
export async function patch(days: number[], maxHr: number): Promise<void> {
  if (!days.length) return
  const a = Math.min(...days), have = await db.factsBetween(addDays(a, -21), addDays(Math.max(...days), 1)), by = new Map(have.map(f => [f.dayStart, f])), l = await between(a, addDays(Math.max(...days), 1)), now = Date.now(), out: DayFacts[] = []
  for (const d of days) {
    const rest = mean(nums(have.filter(f => f.dayStart < d).slice(-21).map(f => f.rhr))), old = by.get(d) ?? { ...summarizeDay(emptyDay(d), { rhr: null, hrv: null, maxHr }, now), v: CALC }
    out.push(patchDay(old, l, rest, maxHr))
  }
  await db.saveFacts(...out)
}
