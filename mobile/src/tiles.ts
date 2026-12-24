/**
 * Streets and paths around a route, from openfreemap.org (© OpenMapTiles, data from OpenStreetMap).
 * The page asks for them only after you switched them on. The server learns which area you look at,
 * never the route itself.
 */
import { fetch } from 'expo/fetch'
import { Directory, File, Paths } from 'expo-file-system'

const INDEX = 'https://tiles.openfreemap.org/planet', MOST = 400, WHO = { 'User-Agent': 'Kontur/0.4 (app.kontur.health)' }
const dir = () => new Directory(Paths.cache, 'tiles')
let template: Promise<string> | null = null, tidy = false

/** The address contains the date of the map data, so it has to be looked up */
const address = () => (template ??= fetch(INDEX, { headers: WHO }).then(async r => {
  const u = r.ok ? ((await r.json()) as { tiles?: string[] }).tiles?.[0] : null
  if (!u || !/^https:\/\/tiles\.openfreemap\.org\/.*\{z\}.*\{x\}.*\{y\}/.test(u)) throw new Error('The map server did not answer.')
  return u
}).catch(e => { template = null; throw e }))

/** The project asks apps to load at most four tiles at the same time */
let free = 4; const queue: (() => void)[] = []
async function inTurn<T>(f: () => Promise<T>) { if (free) free--; else await new Promise<void>(ok => queue.push(ok)); try { return await f() } finally { const n = queue.shift(); if (n) n(); else free++ } }

/** One vector tile as base64, or null where the map is empty */
export async function tile(z: number, x: number, y: number): Promise<string | null> {
  if (![z, x, y].every(n => Number.isInteger(n) && n >= 0) || z > 14 || x >= 2 ** z || y >= 2 ** z) return null
  const d = dir(); d.create({ intermediates: true, idempotent: true })
  const f = new File(d, `${z}-${x}-${y}.pbf`); if (f.exists && f.size) return f.base64()
  const url = (await address()).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))
  const b = await inTurn(async () => {
    const r = await fetch(url, { headers: WHO }); if (r.status === 204 || r.status === 404) return null
    if (!r.ok) throw new Error(`The map server answered ${r.status}.`)
    return r.bytes()
  })
  if (!b?.length) return null
  await f.write(b); if (!tidy) { tidy = true; prune() }
  return f.base64()
}
/** Once per start: keeps the newest tiles, a few megabytes */
function prune() { const l = dir().list().filter((f): f is File => f instanceof File).sort((a, b) => (b.lastModified ?? 0) - (a.lastModified ?? 0)); for (const f of l.slice(MOST)) f.delete() }
export function wipe() { const d = dir(); if (d.exists) d.delete() }
