/** The part of expo-sqlite that Kontur uses, on Node's own SQLite. So the statements in the tests are the real ones. */
import { DatabaseSync } from 'node:sqlite'
import type { SQLiteDatabase } from '../../mobile/node_modules/expo-sqlite'

export function openNode(tables: string): SQLiteDatabase {
  const d = new DatabaseSync(':memory:'), flat = (p: unknown[]) => (Array.isArray(p[0]) ? p[0] : p) as (string | number | null)[]; d.exec(tables)
  return {
    execAsync: async (s: string) => { d.exec(s) }, runAsync: async (s: string, ...p: unknown[]) => { d.prepare(s).run(...flat(p)) },
    getAllAsync: async (s: string, ...p: unknown[]) => d.prepare(s).all(...flat(p)), getFirstAsync: async (s: string, ...p: unknown[]) => d.prepare(s).get(...flat(p)) ?? null, closeAsync: async () => { d.close() },
  } as unknown as SQLiteDatabase
}
