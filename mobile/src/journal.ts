/**
 * What you note yourself, and your settings. Nothing can calculate them again, so they have an encrypted
 * file of their own: it stays when you change the source of your health data, and it moves with you to a
 * new iPhone.
 */
import * as SecureStore from 'expo-secure-store'
import type { SQLiteDatabase } from 'expo-sqlite'
import { parseJournal, type JournalDay } from '@core'
import { openEncrypted } from './db'

let opening: Promise<SQLiteDatabase> | null = null
const db = () => (opening ??= openEncrypted({ name: 'journal.db', key: 'kontur.journal.key', keep: SecureStore.AFTER_FIRST_UNLOCK, tables: 'CREATE TABLE IF NOT EXISTS days (date TEXT PRIMARY KEY NOT NULL, json TEXT NOT NULL); CREATE TABLE IF NOT EXISTS prefs (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL);' }).catch(e => { opening = null; throw e }))

export async function all(): Promise<JournalDay[]> { return parseJournal((await (await db()).getAllAsync<{ json: string }>('SELECT json FROM days ORDER BY date')).map(r => JSON.parse(r.json))) }
export async function save(day: JournalDay) { const [d] = parseJournal([day]); if (d) await (await db()).runAsync('INSERT INTO days (date, json) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET json = excluded.json', d.date, JSON.stringify(d)) }
/** Settings of the interface, as it wrote them */
export async function prefs() { return (await (await db()).getFirstAsync<{ v: string }>('SELECT v FROM prefs WHERE k = ?', 'ui'))?.v ?? null }
export async function savePrefs(v: string) { await (await db()).runAsync('INSERT INTO prefs (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'ui', v) }
export async function wipe() { await (await db()).execAsync('DELETE FROM days; DELETE FROM prefs; VACUUM;') }
