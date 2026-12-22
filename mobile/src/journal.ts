/**
 * What you note yourself. Nothing can calculate it again, so it has an encrypted file of its own: it
 * stays when you change the source of your health data, and it moves with you to a new iPhone.
 */
import * as SecureStore from 'expo-secure-store'
import type { SQLiteDatabase } from 'expo-sqlite'
import { parseJournal, type JournalDay } from '@core'
import { openEncrypted } from './db'

let opening: Promise<SQLiteDatabase> | null = null
const db = () => (opening ??= openEncrypted({ name: 'journal.db', key: 'kontur.journal.key', keep: SecureStore.AFTER_FIRST_UNLOCK, tables: 'CREATE TABLE IF NOT EXISTS days (date TEXT PRIMARY KEY NOT NULL, json TEXT NOT NULL);' }).catch(e => { opening = null; throw e }))

export async function all(): Promise<JournalDay[]> { return parseJournal((await (await db()).getAllAsync<{ json: string }>('SELECT json FROM days ORDER BY date')).map(r => JSON.parse(r.json))) }
export async function save(day: JournalDay) { const [d] = parseJournal([day]); if (d) await (await db()).runAsync('INSERT INTO days (date, json) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET json = excluded.json', d.date, JSON.stringify(d)) }
export async function wipe() { await (await db()).execAsync('DELETE FROM days; VACUUM;') }
