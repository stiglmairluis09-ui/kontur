/** Encrypted files on the phone and the map tile loader, against fakes of the Expo modules */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const x = vi.hoisted(() => ({ keys: new Map<string, string>(), disk: new Map<string, { key: string; days: Map<string, string> }>(), files: new Map<string, Uint8Array>(), net: [] as string[], live: 0, most: 0, status: 200, index: true, agent: [] as string[], where: [] as (string | undefined)[] }))
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK: 1, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 2, getItemAsync: async (k: string) => x.keys.get(k) ?? null, setItemAsync: async (k: string, v: string) => { x.keys.set(k, v) } }))
vi.mock('expo-crypto', () => ({ getRandomBytesAsync: async (n: number) => crypto.getRandomValues(new Uint8Array(n)) }))
vi.mock('expo-sqlite', () => ({
  deleteDatabaseAsync: async (n: string) => { if (!x.disk.delete(n)) throw new Error('not found') },
  openDatabaseAsync: async (n: string, _: unknown, dir?: string) => {
    x.where.push(dir); let key = ''
    const f = () => { let d = x.disk.get(n); if (!d) x.disk.set(n, (d = { key, days: new Map() })); if (d.key !== key) throw new Error('file is not a database'); return d }
    return { closeAsync: async () => {}, execAsync: async (s: string) => { key = /key = "x'(\w+)'"/.exec(s)?.[1] ?? key; const d = f(); if (/DELETE FROM days/.test(s)) d.days.clear() }, runAsync: async (_s: string, a: string, b: string) => { f().days.set(a, b) }, getAllAsync: async () => [...f().days].sort().map(([, json]) => ({ json })) }
  },
}))
vi.mock('expo-file-system', () => {
  class File { constructor(public d: Directory, public name: string) {} get exists() { return x.files.has(this.name) } get size() { return x.files.get(this.name)?.length ?? 0 } get lastModified() { return 1 } async write(b: Uint8Array) { x.files.set(this.name, b) } async base64() { return Buffer.from(x.files.get(this.name)!).toString('base64') } delete() { x.files.delete(this.name) } }
  class Directory { constructor(..._: unknown[]) {} exists = true; create() {} list() { return [...x.files.keys()].map(n => new File(this, n)) } delete() { x.files.clear() } }
  return { File, Directory, Paths: { cache: { uri: 'file:///caches/' } } }
})
vi.mock('expo/fetch', () => ({ fetch: async (u: string, o: any) => {
  x.net.push(u); x.agent.push(o.headers['User-Agent']); if (u.endsWith('/planet')) return x.index ? { ok: true, json: async () => ({ tiles: ['https://tiles.openfreemap.org/planet/20261201_pt/{z}/{x}/{y}.pbf'] }) } : { ok: false, json: async () => ({}) }
  x.live++; x.most = Math.max(x.most, x.live); await new Promise(r => setTimeout(r, 3)); x.live--; return { ok: x.status < 300, status: x.status, bytes: async () => new Uint8Array([1, 2, 3]) }
} }))
const fresh = async () => { vi.resetModules(); return { journal: await import('../mobile/src/journal'), tiles: await import('../mobile/src/tiles') } }
beforeEach(() => { x.keys.clear(); x.disk.clear(); x.files.clear(); Object.assign(x, { net: [], agent: [], where: [], live: 0, most: 0, status: 200, index: true }) })

describe('journal on the phone', () => {
  it('keeps entries across a restart and replaces the entry of a day', async () => {
    let { journal } = await fresh(); await journal.save({ date: '2026-12-21', tags: ['sauna'], feel: 4 }); await journal.save({ date: '2026-12-20', tags: [], feel: null }); await journal.save({ date: '2026-12-21', tags: [], feel: 2 })
    ;({ journal } = await fresh()); expect(await journal.all()).toEqual([{ date: '2026-12-20', tags: [], feel: null }, { date: '2026-12-21', tags: [], feel: 2 }]); expect(x.where.every(d => d === undefined)).toBe(true)
  })
  it('starts again when a backup brings the file without its key', async () => { let { journal } = await fresh(); await journal.save({ date: '2026-12-21', tags: [], feel: 4 }); x.keys.clear(); ({ journal } = await fresh()); expect(await journal.all()).toEqual([]); await journal.save({ date: '2026-12-22', tags: [], feel: 1 }); expect((await journal.all()).length).toBe(1) })
  it('ignores invalid entries and deletes on request', async () => { const { journal } = await fresh(); await journal.save({ date: 'x', tags: [], feel: null }); expect(await journal.all()).toEqual([]); await journal.save({ date: '2026-12-22', tags: [], feel: 1 }); await journal.wipe(); expect(await journal.all()).toEqual([]) })
})
describe('map tiles on the phone', () => {
  it('looks up the address once, loads four at a time and keeps what it has', async () => {
    const { tiles } = await fresh(), all = await Promise.all(Array.from({ length: 12 }, (_, i) => tiles.tile(14, 8000 + i, 5000))); expect(all.every(t => t === 'AQID')).toBe(true); expect(x.most).toBe(4); expect(x.net.filter(u => u.endsWith('/planet')).length).toBe(1); expect(x.net).toContain('https://tiles.openfreemap.org/planet/20261201_pt/14/8003/5000.pbf'); expect(new Set(x.agent)).toEqual(new Set(['Kontur/0.2 (app.kontur.health)']))
    const n = x.net.length; expect(await tiles.tile(14, 8003, 5000)).toBe('AQID'); expect(x.net.length).toBe(n); tiles.wipe(); expect(x.files.size).toBe(0)
  })
  it('returns nothing for empty places and refuses impossible ones', async () => { const { tiles } = await fresh(); x.status = 404; expect(await tiles.tile(14, 1, 1)).toBeNull(); x.net = []; for (const [z, a, b] of [[15, 1, 1], [3, 8, 0], [14, -1, 0], [14, 1.5, 0]]) expect(await tiles.tile(z, a, b)).toBeNull(); expect(x.net).toEqual([]) })
  it('tries again after the server failed', async () => { const { tiles } = await fresh(); x.index = false; await expect(tiles.tile(14, 1, 1)).rejects.toThrow(/did not answer/); x.index = true; x.status = 503; await expect(tiles.tile(14, 1, 1)).rejects.toThrow(/503/); x.status = 200; expect(await tiles.tile(14, 1, 1)).toBe('AQID') })
})
describe('messages between the page and the app', () => {
  it('carry every field of a request and match answers by number', async () => {
    const { NativeSource } = await import('../core/bridge'), sent: any[] = [], h = globalThis as any; h.ReactNativeWebView = { postMessage: (s: string) => sent.push(JSON.parse(s)) }; h.KonturHost = { platform: 'ios' }
    const s = new NativeSource(), ready = s.init(); await vi.waitFor(() => expect(sent.length).toBe(1)); h.KonturReceive({ id: sent[0].id, ok: true, data: { kind: 'apple-health' } }); await vi.waitFor(() => expect(sent.length).toBe(2)); h.KonturReceive({ id: sent[1].id, ok: true, data: [] }); await ready; expect(s.kind).toBe('apple-health')
    const a = s.track('2026-12-22', 'ABC', true), b = s.journal(); expect(sent[2]).toEqual({ type: 'track', date: '2026-12-22', session: 'ABC', ask: true, id: sent[2].id }); h.KonturReceive({ id: sent[3].id, ok: true, data: [1] }); h.KonturReceive({ id: sent[2].id, ok: false, error: 'no' }); expect(await b).toEqual([1]); await expect(a).rejects.toThrow('no')
    delete h.ReactNativeWebView; delete h.KonturHost
  })
})
