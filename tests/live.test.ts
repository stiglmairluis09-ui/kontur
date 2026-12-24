/** Asks the real map server whether its tiles still look the way Kontur reads them. Runs on GitHub only, with LIVE=1. */
import { describe, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => new Map<string, Uint8Array>())
vi.mock('expo-file-system', () => {
  class File { constructor(_: unknown, public name: string) {} get exists() { return files.has(this.name) } get size() { return files.get(this.name)?.length ?? 0 } async write(b: Uint8Array) { files.set(this.name, b) } async base64() { return Buffer.from(files.get(this.name)!).toString('base64') } delete() {} }
  return { File, Directory: class { exists = true; create() {} list() { return [] } delete() {} }, Paths: { cache: {} } }
})
vi.mock('expo/fetch', () => ({ fetch: async (u: string, o: any) => { const r = await fetch(u, o); return { ok: r.ok, status: r.status, json: () => r.json(), bytes: async () => new Uint8Array(await r.arrayBuffer()) } } }))
import { boxOf, decodeTile, gridX, gridY, tilesFor, type Ground } from '../web/src/map/geo'
import { inflate } from '../web/src/files'
import { tile } from '../mobile/src/tiles'

describe.skipIf(!process.env.LIVE)('OpenFreeMap today', () => {
  const get = async (z: number, lat: number, lon: number): Promise<Ground> => { const s = 4096 * 2 ** (14 - z), x = Math.floor(gridX(lon) / s), y = Math.floor(gridY(lat) / s); let b = new Uint8Array(Buffer.from((await tile(z, x, y))!, 'base64')); if (b[0] === 0x1f) b = new Uint8Array(await inflate(b, 'gzip')); return decodeTile(b, z, x, y) }
  it('delivers streets with names, houses, water and places', async () => {
    const g = await get(14, 48.1372, 11.5756), n = (l?: unknown[]) => l?.length ?? 0; expect(g.box).toEqual(boxOf(tilesFor([gridX(11.5756), gridY(48.1372), gridX(11.5756), gridY(48.1372)])[0]))
    expect(n(g.lines.road1) + n(g.lines.road2)).toBeGreaterThan(50); expect(n(g.lines.road3)).toBeGreaterThan(20); expect(n(g.fills.building)).toBeGreaterThan(100); expect(g.streets!.filter(s => /stra(ß|ss)e|platz|weg/i.test(s.name)).length).toBeGreaterThan(20); expect(g.labels.length).toBeGreaterThan(0)
  }, 40_000)
  it('delivers the coarse layer for moving the map', async () => { const g = await get(11, 48.1372, 11.5756); expect(g.lines.road0!.length).toBeGreaterThan(20); expect(g.fills.water!.length).toBeGreaterThan(0); expect(g.labels.length).toBeGreaterThan(3) }, 40_000)
})
