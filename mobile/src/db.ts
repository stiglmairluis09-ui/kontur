/**
 * Encrypted local store (SQLCipher). The key is random, created on first start and kept in the
 * Android Keystore or the iOS Keychain. On iOS the file lives in the caches folder: it stays out of
 * iCloud backups, and if the system clears it, the days are calculated again from Apple Health or Google Health.
 */
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { Paths } from 'expo-file-system'
import * as SQLite from 'expo-sqlite'
import { Platform } from 'react-native'
import type { DayFacts, DayRecords, RecordType, Track } from '@core'
import type { Rec } from './map'

/**
 * Opens an encrypted file. A file that arrives without its key, for example from a backup of another
 * phone, can never be read again. It is replaced by an empty one instead of blocking the app.
 */
export async function openEncrypted(o: { name: string; key: string; dir?: string; keep: SecureStore.KeychainAccessibilityConstant; tables: string }) {
  let key = await SecureStore.getItemAsync(o.key)
  if (!key) {
    await SQLite.deleteDatabaseAsync(o.name, o.dir).catch(() => {})
    key = Array.from(await Crypto.getRandomBytesAsync(32), b => b.toString(16).padStart(2, '0')).join('')
    await SecureStore.setItemAsync(o.key, key, { keychainAccessible: o.keep })
  }
  const open = async () => {
    const d = await SQLite.openDatabaseAsync(o.name, undefined, o.dir)
    try { await d.execAsync(`PRAGMA key = "x'${key}'"; PRAGMA journal_mode = WAL; ${o.tables}`); return d } catch (e) { await d.closeAsync().catch(() => {}); throw e }
  }
  return open().catch(async e => { if (!/not a database|encrypted/i.test(String(e?.message ?? e))) throw e; await SQLite.deleteDatabaseAsync(o.name, o.dir); return open() })
}

let opening: Promise<SQLite.SQLiteDatabase> | null = null
const db = () => (opening ??= openEncrypted({
  name: 'kontur.db', key: 'kontur.db.key', keep: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY, dir: Platform.OS === 'ios' ? decodeURI(Paths.cache.uri.replace(/^file:\/\//, '')) : undefined,
  tables: `
    CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY NOT NULL, type TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, source TEXT NOT NULL, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS by_end ON records (end); CREATE INDEX IF NOT EXISTS by_type ON records (type, end);
    CREATE TABLE IF NOT EXISTS facts (date TEXT PRIMARY KEY NOT NULL, day_start INTEGER NOT NULL, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS tracks (id TEXT PRIMARY KEY NOT NULL, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL);`,
}).catch(e => { opening = null; throw e }))

export async function getKv(k: string) { return (await (await db()).getFirstAsync<{ v: string }>('SELECT v FROM kv WHERE k = ?', k))?.v ?? null }
export async function setKv(k: string, v: string | null) { const d = await db(); if (v === null) await d.runAsync('DELETE FROM kv WHERE k = ?', k); else await d.runAsync('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, v) }

export async function saveRecords(recs: Rec[]) {
  if (!recs.length) return
  const d = await db()
  // Not the "exclusive" variant: that opens a second connection, which would lack the encryption key
  await d.withTransactionAsync(async () => {
    const s = await d.prepareAsync('INSERT INTO records (id, type, start, end, source, data) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET type = excluded.type, start = excluded.start, end = excluded.end, source = excluded.source, data = excluded.data')
    try { for (const r of recs) await s.executeAsync(r.id, r.type, r.start, r.end, r.source, JSON.stringify(r.data)) } finally { await s.finalizeAsync() }
  })
}
type Row = Omit<Rec, 'data'> & { data: string }
const parse = (r: Row): Rec => ({ ...r, data: JSON.parse(r.data) })
export async function findRecords(ids: string[]) { const d = await db(), out: Rec[] = []; for (const id of ids) { const r = await d.getFirstAsync<Row>('SELECT * FROM records WHERE id = ?', id); if (r) out.push(parse(r)) } return out }
export async function removeRecords(ids: string[]) { const d = await db(); for (const id of ids) await d.runAsync('DELETE FROM records WHERE id = ?', id) }
export async function removeType(t: RecordType) { await (await db()).runAsync('DELETE FROM records WHERE type = ?', t) }
export async function recordsBetween(a: number, b: number) { return (await (await db()).getAllAsync<Row>('SELECT * FROM records WHERE end >= ? AND start < ?', a, b)).map(parse) }
export async function recordsOf(t: RecordType) { return (await (await db()).getAllAsync<Row>('SELECT * FROM records WHERE type = ? ORDER BY start DESC', t)).map(parse) }
export async function latest() { return (await db()).getAllAsync<{ type: RecordType; at: number; source: string }>('SELECT type, MAX(end) AS at, source FROM records GROUP BY type') }
export async function firstRecordAt() { return (await (await db()).getFirstAsync<{ a: number | null }>('SELECT MIN(end) AS a FROM records'))?.a ?? null }

export async function saveFacts(...list: DayFacts[]) {
  if (!list.length) return
  const d = await db(), sql = 'INSERT INTO facts (date, day_start, json) VALUES (?, ?, ?) ON CONFLICT(date) DO UPDATE SET json = excluded.json, day_start = excluded.day_start'
  if (list.length === 1) { const [f] = list; await d.runAsync(sql, f.date, f.dayStart, JSON.stringify(f)); return }
  await d.withTransactionAsync(async () => {
    const s = await d.prepareAsync(sql)
    try { for (const f of list) await s.executeAsync(f.date, f.dayStart, JSON.stringify(f)) } finally { await s.finalizeAsync() }
  })
}
export async function allFacts() { return (await (await db()).getAllAsync<{ json: string }>('SELECT json FROM facts ORDER BY day_start')).map(r => JSON.parse(r.json) as DayFacts) }
export async function factsBetween(a: number, b: number) { return (await (await db()).getAllAsync<{ json: string }>('SELECT json FROM facts WHERE day_start >= ? AND day_start < ? ORDER BY day_start', a, b)).map(r => JSON.parse(r.json) as DayFacts) }
export async function factsBefore(dayStart: number, n: number) { return (await (await db()).getAllAsync<{ json: string }>('SELECT json FROM facts WHERE day_start < ? ORDER BY day_start DESC LIMIT ?', dayStart, n)).map(r => JSON.parse(r.json) as DayFacts) }

/* GPS routes by session. `null` means that the session has none, a missing entry that nobody has looked yet. */
export async function saveTrack(id: string, k: Track | null) { await (await db()).runAsync('INSERT INTO tracks (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json', id, JSON.stringify(k)) }
export async function tracksOf(ids: string[]) { const d = await db(), out: Record<string, Track | null> = {}; for (const id of ids) { const r = await d.getFirstAsync<{ json: string }>('SELECT json FROM tracks WHERE id = ?', id); if (r) out[id] = JSON.parse(r.json) } return out }
export async function trackIds() { return new Set((await (await db()).getAllAsync<{ id: string }>('SELECT id FROM tracks')).map(r => r.id)) }
/** The routes that belong to some days, for the export */
export async function routesIn(days: DayRecords[]) { const l = await tracksOf(days.flatMap(d => d.workouts.map(w => w.id))); return Object.fromEntries(Object.entries(l).filter((e): e is [string, Track] => e[1] !== null)) }
/** Forgets the routes of sessions that no longer exist */
export async function keepTracks(ids: Set<string>) { const d = await db(); for (const id of await trackIds()) if (!ids.has(id)) await d.runAsync('DELETE FROM tracks WHERE id = ?', id) }

/** Whole days as received, for sources that can only be read online */
export async function saveRaw(date: string, r: DayRecords) { await setKv(`raw:${date}`, JSON.stringify(r)) }
export async function loadRaw(date: string) { const v = await getKv(`raw:${date}`); return v ? (JSON.parse(v) as DayRecords) : null }
export async function rawDates() { return (await (await db()).getAllAsync<{ k: string }>("SELECT k FROM kv WHERE k >= 'raw:' AND k < 'raw;' ORDER BY k")).map(r => r.k.slice(4)) }
export async function pruneRaw(before: string) { await (await db()).runAsync("DELETE FROM kv WHERE k >= 'raw:' AND k < ?", `raw:${before}`) }

/** Deletes every record, result, route and sync position. */
export async function wipe() { const d = await db(); await d.execAsync('DELETE FROM records; DELETE FROM facts; DELETE FROM tracks; DELETE FROM kv; VACUUM;') }
