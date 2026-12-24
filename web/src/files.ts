/**
 * Reads the files you choose: single recordings, and the archive Strava sends on request. An archive can be
 * large and holds much more than activities, so only its index and the activity files of the last year are opened.
 */
import { parseActivities, parseRecording, toSession, type ImportedSession, type Listed, type Recording } from '@core'

/** Any file, read in pieces */
export interface Source { name: string; size: number; read(from: number, to: number): Promise<Uint8Array> }
export const fromBlob = (f: File): Source => ({ name: f.name, size: f.size, read: async (a, b) => new Uint8Array(await f.slice(a, b).arrayBuffer()) })

export async function inflate(b: Uint8Array, kind: 'gzip' | 'deflate-raw'): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream(kind))).arrayBuffer())
}

/* ---------- ZIP ---------- */

export interface Entry { name: string; method: number; packed: number; size: number; at: number }
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength), big = (v: DataView, p: number) => Number(v.getBigUint64(p, true))
/** The index stands at the end of a ZIP file. Archives over four gigabytes keep the real numbers in a second one. */
export async function entriesOf(f: Source): Promise<Entry[]> {
  const from = Math.max(0, f.size - 65_557), tail = await f.read(from, f.size), t = view(tail); let e = tail.length - 22
  while (e >= 0 && t.getUint32(e, true) !== 0x06054b50) e--
  if (e < 0) throw new Error('This ZIP file is not complete.')
  let n = t.getUint16(e + 10, true), size = t.getUint32(e + 12, true), at = t.getUint32(e + 16, true)
  if ((n === 0xffff || size === 0xffffffff || at === 0xffffffff) && e >= 20 && t.getUint32(e - 20, true) === 0x07064b50) { const p = big(t, e - 12), h = view(await f.read(p, p + 56)); n = big(h, 32); size = big(h, 40); at = big(h, 48) }
  const b = await f.read(at, at + size), v = view(b), out: Entry[] = []; let p = 0
  for (let i = 0; i < n && p + 46 <= b.length && v.getUint32(p, true) === 0x02014b50; i++) {
    const l = v.getUint16(p + 28, true), x = v.getUint16(p + 30, true), c = v.getUint16(p + 32, true), o: Entry = { name: new TextDecoder().decode(b.subarray(p + 46, p + 46 + l)), method: v.getUint16(p + 10, true), packed: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) }
    for (let q = p + 46 + l, end = q + x; q + 4 <= end; ) { const id = v.getUint16(q, true), len = v.getUint16(q + 2, true); if (id === 1) { let r = q + 4; for (const k of ['size', 'packed', 'at'] as const) if (o[k] === 0xffffffff && r + 8 <= end) { o[k] = big(v, r); r += 8 } } q += 4 + len }
    out.push(o); p += 46 + l + x + c
  }
  return out
}
const MOST = 80e6
export async function unpack(f: Source, e: Entry): Promise<Uint8Array> {
  if (e.packed > MOST || e.size > MOST * 2) throw new Error('This file is too large.')
  const h = view(await f.read(e.at, e.at + 30)); if (h.getUint32(0, true) !== 0x04034b50) throw new Error('This ZIP file is damaged.')
  const at = e.at + 30 + h.getUint16(26, true) + h.getUint16(28, true), b = await f.read(at, at + e.packed)
  if (e.method === 0) return b; if (e.method === 8) return inflate(b, 'deflate-raw'); throw new Error('This ZIP file uses a kind of packing Kontur does not know.')
}

/* ---------- From files to sessions ---------- */

/** `old` is older than Kontur looks back, `empty` holds no session, `broken` could not be read */
export interface Outcome { sessions: number; old: number; empty: number; broken: number; reason: string | null }
interface Todo { get(): Promise<Uint8Array>; more?: Listed; archive?: boolean }
const RECORD = /\.(fit|gpx|tcx)(\.gz)?$/i, HIDDEN = /(^|\/)(__MACOSX|routes)\//i

async function* todos(f: Source, since: number, o: Outcome): AsyncGenerator<Todo | number> {
  const top = await f.read(0, 4)
  if (!(top[0] === 0x50 && top[1] === 0x4b)) { yield 1; yield { get: () => f.read(0, f.size) }; return }
  const all = await entriesOf(f), csv = all.find(e => /(^|\/)activities\.csv$/i.test(e.name)), list = new Map<string, Listed>()
  if (csv) for (const l of parseActivities(new TextDecoder().decode(await unpack(f, csv)))) if (l.file) list.set(l.file.toLowerCase(), l)
  const L = all.filter(e => RECORD.test(e.name) && !HIDDEN.test(e.name)).map(e => ({ e, more: list.get(e.name.slice(Math.max(0, e.name.toLowerCase().lastIndexOf('activities/'))).toLowerCase()) }))
  // What the list already dates far back does not have to be opened. The time zone may shift it by a day.
  const fresh = L.filter(q => q.more?.at == null || q.more.at > since - 2 * 86_400_000); o.old += L.length - fresh.length; yield fresh.length
  for (const { e, more } of fresh) yield { get: () => unpack(f, e), more, archive: !!csv }
}
export interface Import { files: Source[]; /** Sessions that began earlier are left out */ since: number; onStep(done: number, all: number): void; keep(l: ImportedSession[]): Promise<void>; stop?: () => boolean }
export async function readSessions({ files, since, onStep, keep, stop }: Import): Promise<Outcome> {
  const o: Outcome = { sessions: 0, old: 0, empty: 0, broken: 0, reason: null }; let done = 0, all = 0, batch: ImportedSession[] = []
  const send = async () => { if (batch.length) { const l = batch; batch = []; await keep(l) } }
  const fail = (e: unknown) => { o.broken++; o.reason ??= e instanceof Error ? e.message : String(e) }
  for (const f of files) try {
    for await (const q of todos(f, since, o)) {
      if (typeof q === 'number') { all += q; onStep(done, all); continue }
      if (stop?.()) { await send(); return o }
      try {
        let b = await q.get(); if (b[0] === 0x1f && b[1] === 0x8b) b = await inflate(b, 'gzip')
        // Some files in the archive begin with blanks
        const l: Recording[] = parseRecording(b), good = l.filter(r => r.end - r.start >= 180_000)
        if (!good.length) o.empty++
        for (const r of good) { if (r.start < since) { o.old++; continue } batch.push(toSession(r, { ...(good.length === 1 && q.more ? { name: q.more.name, sport: q.more.sport, distanceKm: q.more.distanceKm } : {}), ...(q.archive ? { source: 'Strava' } : {}) })); o.sessions++ }
      } catch (e) { fail(e) }
      onStep(++done, all); if (batch.length >= 6) await send()
      // Lets the page draw in between
      if (done % 3 === 0) await new Promise(r => setTimeout(r))
    }
  } catch (e) { fail(e) }
  await send(); return o
}
