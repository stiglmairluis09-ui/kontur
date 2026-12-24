/**
 * Files you chose, or opened with Kontur from another app. The page only gets a number for each file and
 * reads it in pieces, because an archive can be larger than the memory it may use.
 */
import { File, FileMode, type FileHandle } from 'expo-file-system'
import type { PickedFile } from '@core'

const held = new Map<string, { file: File; open: FileHandle | null }>(), PIECE = 1 << 20
/** Where iOS puts the copies it makes for Kontur. Android hands over the original instead, which must never be deleted. */
const INBOX = /^file:\/\/\/(?!.*(?:%2f|\/\.\.)).+\/[^/]*Inbox\/[^/]+$/i
let next = 1
function hold(f: File): PickedFile { const file = String(next++); held.set(file, { file: f, open: null }); return { file, name: f.name, size: f.size ?? 0 } }

export async function pick(): Promise<PickedFile[]> { const r = await File.pickFileAsync({ multipleFiles: true }); return r.canceled ? [] : r.result.map(hold) }
/** A file that another app hands over. Any address outside of Kontur's own inbox is ignored. */
export function received(url: string): PickedFile | null {
  if (!INBOX.test(url)) return null
  try { const f = new File(url); return f.exists ? hold(f) : null } catch { return null }
}
function text(b: Uint8Array) { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192) as unknown as number[]); return btoa(s) }
/** Bytes from `from` to before `to`, as base64. At most a megabyte at a time. */
export async function read(id: string, from: number, to: number): Promise<string> {
  const h = held.get(id); if (!h || !(from >= 0) || !(to >= from) || to - from > PIECE) throw new Error('This file is no longer open.')
  h.open ??= h.file.open(FileMode.ReadOnly); h.open.offset = from
  return text(await h.open.readBytes(to - from))
}
/** Closes files and deletes Kontur's copies. The originals stay where they are. */
export function drop(ids: string[]) { for (const id of ids) { const h = held.get(id); held.delete(id); try { h?.open?.close(); if (h && INBOX.test(h.file.uri) && h.file.exists) h.file.delete() } catch { /* the system clears its inbox itself */ } } }
