/** In-memory stand-in for mobile/src/db.ts with the same functions. `Same` fails to compile when the two drift apart. */
import type { DayFacts, DayRecords, RecordType, Track } from '../../core/index'
import type * as Real from '../../mobile/src/db'
import type { Rec } from '../../mobile/src/map'
import type { SQLiteDatabase } from '../../mobile/node_modules/expo-sqlite'
import { openNode } from './sqlnode'

export const mem = { kv: new Map<string, string>(), rec: new Map<string, Rec>(), facts: new Map<string, any>(), tracks: new Map<string, Track | null>() }
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x))

export const getKv = async (k: string) => mem.kv.get(k) ?? null
export const setKv = async (k: string, v: string | null) => { if (v === null) mem.kv.delete(k); else mem.kv.set(k, v) }
export const saveRecords = async (l: Rec[]) => l.forEach(r => mem.rec.set(r.id, copy(r)))
export const findRecords = async (ids: string[]) => ids.flatMap(i => mem.rec.get(i) ?? [])
export const removeRecords = async (ids: string[]) => ids.forEach(i => mem.rec.delete(i))
export const removeType = async (t: RecordType) => { for (const [k, r] of mem.rec) if (r.type === t) mem.rec.delete(k) }
export const recordsBetween = async (a: number, b: number) => [...mem.rec.values()].filter(r => r.end >= a && r.start < b)
export const recordsOf = async (t: RecordType) => [...mem.rec.values()].filter(r => r.type === t).sort((a, b) => b.start - a.start)
export const latest = async (): Promise<{ type: RecordType; at: number; source: string }[]> => []
export const firstRecordAt = async () => (mem.rec.size ? Math.min(...[...mem.rec.values()].map(r => r.end)) : null)
export const saveFacts = async (...l: DayFacts[]) => l.forEach(f => mem.facts.set(f.date, copy(f)))
export const allFacts = async (): Promise<DayFacts[]> => [...mem.facts.values()].sort((a, b) => a.dayStart - b.dayStart)
export const factsBetween = async (a: number, b: number): Promise<DayFacts[]> => (await allFacts()).filter(f => f.dayStart >= a && f.dayStart < b)
export const factsBefore = async (d: number, n: number): Promise<DayFacts[]> => [...mem.facts.values()].filter(f => f.dayStart < d).sort((a, b) => b.dayStart - a.dayStart).slice(0, n)
export const saveTrack = async (id: string, k: Track | null) => { mem.tracks.set(id, copy(k)) }
export const tracksOf = async (ids: string[]) => Object.fromEntries(ids.flatMap(i => (mem.tracks.has(i) ? [[i, mem.tracks.get(i)!]] : []))) as Record<string, Track | null>
export const trackIds = async () => new Set(mem.tracks.keys())
export const routesIn = async (days: DayRecords[]) => Object.fromEntries(days.flatMap(d => d.workouts.flatMap(w => { const k = mem.tracks.get(w.id); return k ? [[w.id, k] as const] : [] })))
export const keepTracks = async (ids: Set<string>) => { for (const i of [...mem.tracks.keys()]) if (!ids.has(i)) mem.tracks.delete(i) }
export const saveRaw = async (d: string, r: DayRecords) => setKv(`raw:${d}`, JSON.stringify(r))
export const loadRaw = async (d: string) => JSON.parse(mem.kv.get(`raw:${d}`) ?? 'null') as DayRecords | null
export const rawDates = async () => [...mem.kv.keys()].filter(k => k.startsWith('raw:')).map(k => k.slice(4)).sort()
export const pruneRaw = async (b: string) => { for (const k of [...mem.kv.keys()]) if (k.startsWith('raw:') && k < `raw:${b}`) mem.kv.delete(k) }
export const wipe = async () => { mem.kv.clear(); mem.rec.clear(); mem.facts.clear(); mem.tracks.clear() }

/** Notes and sessions from files have a database of their own, which stays when this one is emptied */
const files = new Map<string, SQLiteDatabase>()
export const openEncrypted = async (o: { name: string; tables: string }) => { const d = files.get(o.name) ?? openNode(o.tables); files.set(o.name, d); return d }

type Fits<T extends Omit<typeof Real, 'openEncrypted'>> = T
export type Same = Fits<typeof import('./memdb')>

/** A straight run of `km` kilometres north at a steady pace, one point every five seconds */
export function line(start: number, minutes: number, km: number, lat0 = 49.95, lon0 = 11.57) {
  const n = Math.floor((minutes * 60) / 5)
  return Array.from({ length: n + 1 }, (_, i) => ({ t: start + i * 5000, lat: lat0 + ((i / n) * km) / 111.195, lon: lon0, alt: 350 + 20 * Math.sin((i / n) * Math.PI) }))
}
