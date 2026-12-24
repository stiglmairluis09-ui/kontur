/** Files on the phone: the page may read what you chose, in pieces, and nothing else */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const disk = vi.hoisted(() => new Map<string, Uint8Array>())
const dev = vi.hoisted(() => ({ pick: null as string[] | null, open: 0 }))
vi.mock('expo-file-system', () => {
  class File {
    constructor(public uri: string) {} get name() { return this.uri.split('/').pop() } get exists() { return disk.has(this.uri) } get size() { return disk.get(this.uri)?.length } delete() { disk.delete(this.uri) }
    open() { dev.open++; const b = disk.get(this.uri)!; return { offset: 0, async readBytes(n: number) { return b.slice(this.offset, this.offset + n) }, close() { dev.open-- } } }
    static async pickFileAsync() { return dev.pick ? { canceled: false, result: dev.pick.map(u => new File(u)) } : { canceled: true, result: null } }
  }
  return { File, FileMode: { ReadOnly: 'r' } }
})
import * as picked from '../mobile/src/picked'
const A = 'file:///private/var/mobile/Containers/Data/Application/X/', bytes = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 7) & 255), out = (s: string) => new Uint8Array(Buffer.from(s, 'base64'))
beforeEach(() => { disk.clear(); dev.pick = null })

describe('files from the phone', () => {
  it('hands out numbers, reads any piece and deletes its copy in the end', async () => {
    const u = `${A}tmp/app.kontur.health-Inbox/export.zip`; disk.set(u, bytes); dev.pick = [u]; const [f] = await picked.pick(); expect(f).toEqual({ file: expect.stringMatching(/^\d+$/), name: 'export.zip', size: 100_000 }); expect(JSON.stringify(f)).not.toContain('private')
    expect(out(await picked.read(f.file, 0, 20_000))).toEqual(bytes.slice(0, 20_000)); expect(out(await picked.read(f.file, 99_990, 100_000))).toEqual(bytes.slice(-10)); expect(out(await picked.read(f.file, 5, 5)).length).toBe(0); expect(dev.open).toBe(1)
    picked.drop([f.file, '999']); expect(dev.open).toBe(0); expect(disk.size).toBe(0); await expect(picked.read(f.file, 0, 1)).rejects.toThrow(/no longer open/)
  })
  it('never deletes an original', async () => {
    const own = ['content://com.android.externalstorage.documents/document/primary%3ADownload%2Fexport.zip', 'content://x.test/Inbox/a.zip', 'file:///storage/emulated/0/Download/export.zip']; for (const u of own) disk.set(u, bytes); dev.pick = own
    const l = await picked.pick(); expect(l.length).toBe(3); expect(out(await picked.read(l[0].file, 0, 9))).toEqual(bytes.slice(0, 9)); picked.drop(l.map(f => f.file)); expect(dev.open).toBe(0); expect([...disk.keys()]).toEqual(own)
  })
  it('refuses impossible pieces and more than a megabyte at a time', async () => { const u = `${A}Documents/Inbox/run.gpx`; disk.set(u, bytes); const f = picked.received(u)!; for (const [a, b] of [[-1, 5], [9, 3], [0, 2 ** 20 + 1], [NaN, 3]]) await expect(picked.read(f.file, a, b)).rejects.toThrow() })
  it('takes files from the inbox only', () => {
    for (const u of [`${A}Documents/Inbox/run.gpx`, `${A}tmp/x-Inbox/run.gpx`, 'file:///etc/passwd', `${A}Library/Caches/kontur.db`, `${A}Documents/Inbox/../../Library/kontur.db`, `${A}Documents/Inbox/..%2F..%2FLibrary%2Fkontur.db`]) disk.set(u, bytes)
    expect(picked.received(`${A}Documents/Inbox/run.gpx`)?.name).toBe('run.gpx'); expect(picked.received(`${A}tmp/x-Inbox/run.gpx`)).not.toBeNull(); for (const u of ['file:///etc/passwd', `${A}Library/Caches/kontur.db`, `${A}Documents/Inbox/../../Library/kontur.db`, `${A}Documents/Inbox/..%2F..%2FLibrary%2Fkontur.db`, `${A}Documents/Inbox/none.gpx`, 'https://x.test/Inbox/a.gpx', 'app.kontur.health://oauth']) expect(picked.received(u), u).toBeNull()
  })
  it('stays calm when nothing was chosen', async () => { expect(await picked.pick()).toEqual([]) })
})
