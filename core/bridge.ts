/** Message protocol between the web UI and the React Native shell, and the web side of it. */
import { onlyCurrent } from './analyze'
import type { ImportedSession } from './recording'
import type { DayFacts, DayRecords, HealthSource, JournalDay, RecordType, SourceKind, SourceStatus, Track } from './types'

export type Request =
  /** Everything the first screen needs, in one answer. `ready` follows once it is painted, then the splash screen goes. */
  | { type: 'boot' } | { type: 'ready' }
  | { type: 'facts' } | { type: 'records'; date: string } | { type: 'sync' }
  | { type: 'permissions'; types: RecordType[] } | { type: 'openHealthApp' } | { type: 'haptic'; style: 'tick' | 'soft' | 'success' }
  /** Opens Google's account picker. `clientId` is only needed when the app was built without one. */
  | { type: 'googleSignIn'; clientId?: string } | { type: 'googleSignOut' }
  | { type: 'track'; date: string; session: string; ask: boolean } | { type: 'saveJournal'; day: JournalDay } | { type: 'tile'; z: number; x: number; y: number }
  /** Sessions from files: choose, read in pieces, store, and count what is there */
  | { type: 'pickFiles' } | { type: 'readFile'; file: string; from: number; to: number } | { type: 'dropFiles'; files: string[] }
  | { type: 'addSessions'; list: ImportedSession[] } | { type: 'sessionsDone' } | { type: 'sessions' } | { type: 'forgetSessions' }
  /** Whether a swipe from the edge goes back a page. Not while the large map is open, which is moved the same way. */
  | { type: 'swipe'; back: boolean }
  | { type: 'route'; route: string } | { type: 'export' } | { type: 'wipe' } | { type: 'setMaxHr'; maxHr: number } | { type: 'savePrefs'; prefs: string }
/** `id` numbers the message, so no request may use that name for anything else */
export type Envelope = Request & { id: number }
export type Reply = { id: number; ok: true; data: unknown } | { id: number; ok: false; error: string }
/** A file on the phone. The page knows it by a number, never by its address. */
export interface PickedFile { file: string; name: string; size: number }
/** Sessions from files that are stored, and how many of them have a route */
export interface Stored { count: number; routes: number; first: number | null; last: number | null }
export type Event = { event: 'status'; data: SourceStatus } | { event: 'changed'; data: SourceStatus } | /** Another app handed over files */ { event: 'files'; data: PickedFile[] }
export interface Boot { status: SourceStatus; facts: DayFacts[]; journal: JournalDay[]; prefs: string | null; /** Readings of the newest day, so that its charts are there at once */ last: DayRecords | null }

export type Platform = 'ios' | 'android'
interface Host { KonturHost?: { platform: Platform }; ReactNativeWebView?: { postMessage(s: string): void }; KonturReceive?: (m: Reply | Event) => void }
const host = () => globalThis as unknown as Host
/** Set by the shell before the page loads. Null in a browser. */
export const nativePlatform = (): Platform | null => host().KonturHost?.platform ?? (hasNative() ? 'android' : null)
export function hasNative() { return typeof host().ReactNativeWebView?.postMessage === 'function' }

export class NativeSource implements HealthSource {
  get kind(): SourceKind { return this.st ? this.st.kind : nativePlatform() === 'ios' ? 'apple-health' : 'health-connect' }
  /** Settings as the phone keeps them */
  prefs: string | null = null
  onFiles: (l: PickedFile[]) => void = () => {}
  private next = 1; private wait = new Map<number, { ok: (x: any) => void; no: (e: Error) => void }>()
  private subs = new Set<() => void>(); private data: DayFacts[] = []; private st!: SourceStatus; private notes: JournalDay[] = []; private last: DayRecords | null = null
  private pulling = false; private again = false
  now() { return Date.now() }
  call<T>(r: Request): Promise<T> {
    return new Promise((ok, no) => { const id = this.next++; this.wait.set(id, { ok, no }); host().ReactNativeWebView!.postMessage(JSON.stringify({ ...r, id })) })
  }
  async init() {
    host().KonturReceive = m => {
      if ('event' in m) { if (m.event === 'files') { this.onFiles(m.data); return } this.st = m.data; if (m.event === 'changed') void this.pull(); else this.emit(); return }
      const w = this.wait.get(m.id); this.wait.delete(m.id)
      if (w) m.ok ? w.ok(m.data) : w.no(new Error(m.error))
    }
    const b = await this.call<Boot>({ type: 'boot' })
    this.st = b.status; this.data = b.facts.map(onlyCurrent); this.notes = b.journal; this.prefs = b.prefs; this.last = b.last
  }
  private emit() { this.subs.forEach(f => f()) }
  /** Changes that arrive while the days are being fetched lead to one more fetch, not to many */
  private async pull() {
    if (this.pulling) { this.again = true; return }
    this.pulling = true
    try { do { this.again = false; this.last = null; this.data = (await this.call<DayFacts[]>({ type: 'facts' })).map(onlyCurrent); this.emit() } while (this.again) } catch { /* the days on screen stay */ } finally { this.pulling = false }
  }
  status() { return this.st }
  facts() { return this.data }
  records(date: string) { return this.last?.date === date ? Promise.resolve(this.last) : this.call<DayRecords | null>({ type: 'records', date }) }
  track(date: string, id: string, ask = false) { return this.call<Track | null>({ type: 'track', date, session: id, ask }) }
  async journal() { return this.notes }
  async saveJournal(day: JournalDay) { this.notes = [...this.notes.filter(q => q.date !== day.date), day].sort((a, b) => a.date.localeCompare(b.date)); await this.call({ type: 'saveJournal', day }) }
  async sync() { await this.call({ type: 'sync' }) }
  async requestPermissions(types: RecordType[]) { await this.call({ type: 'permissions', types }) }
  async wipe() { await this.call({ type: 'wipe' }); this.notes = []; this.last = null; this.prefs = null }
  /** A file on the phone, in pieces small enough for the way between the two sides */
  async readFile(file: string, from: number, to: number): Promise<Uint8Array> {
    const out = new Uint8Array(Math.max(0, to - from)), step = 768 * 1024; let n = 0
    while (n < out.length) { const s = atob(await this.call<string>({ type: 'readFile', file, from: from + n, to: Math.min(to, from + n + step) })); if (!s.length) break; for (let i = 0; i < s.length; i++) out[n + i] = s.charCodeAt(i); n += s.length }
    return n < out.length ? out.subarray(0, n) : out
  }
  subscribe(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f) } }
  dispose() { this.subs.clear() }
}
