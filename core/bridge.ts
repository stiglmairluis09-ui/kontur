/** Message protocol between the web UI and the React Native shell, and the web side of it. */
import type { DayFacts, DayRecords, HealthSource, JournalDay, RecordType, SourceKind, SourceStatus, Track } from './types'

export type Request =
  | { type: 'hello' } | { type: 'facts' } | { type: 'records'; date: string } | { type: 'sync' }
  | { type: 'permissions'; types: RecordType[] } | { type: 'openHealthApp' } | { type: 'haptic'; style: 'tick' | 'soft' | 'success' }
  | { type: 'googleSignIn'; clientId: string } | { type: 'googleSignOut' }
  | { type: 'track'; date: string; session: string; ask: boolean } | { type: 'journal' } | { type: 'saveJournal'; day: JournalDay } | { type: 'tile'; z: number; x: number; y: number }
  | { type: 'route'; route: string } | { type: 'export' } | { type: 'wipe' } | { type: 'setMaxHr'; maxHr: number }
/** `id` numbers the message, so no request may use that name for anything else */
export type Envelope = Request & { id: number }
export type Reply = { id: number; ok: true; data: unknown } | { id: number; ok: false; error: string }
export type Event = { event: 'status'; data: SourceStatus } | { event: 'changed'; data: SourceStatus }

export type Platform = 'ios' | 'android'
interface Host { KonturHost?: { platform: Platform }; ReactNativeWebView?: { postMessage(s: string): void }; KonturReceive?: (m: Reply | Event) => void }
const host = () => globalThis as unknown as Host
/** Set by the shell before the page loads. Null in a browser. */
export const nativePlatform = (): Platform | null => host().KonturHost?.platform ?? (hasNative() ? 'android' : null)
export function hasNative() { return typeof host().ReactNativeWebView?.postMessage === 'function' }

export class NativeSource implements HealthSource {
  get kind(): SourceKind { return this.st ? this.st.kind : nativePlatform() === 'ios' ? 'apple-health' : 'health-connect' }
  private next = 1; private wait = new Map<number, { ok: (x: any) => void; no: (e: Error) => void }>()
  private subs = new Set<() => void>(); private data: DayFacts[] = []; private st!: SourceStatus
  now() { return Date.now() }
  call<T>(r: Request): Promise<T> {
    return new Promise((ok, no) => { const id = this.next++; this.wait.set(id, { ok, no }); host().ReactNativeWebView!.postMessage(JSON.stringify({ ...r, id })) })
  }
  async init() {
    host().KonturReceive = m => {
      if ('event' in m) { this.st = m.data; if (m.event === 'changed') void this.pull(); else this.emit(); return }
      const w = this.wait.get(m.id); this.wait.delete(m.id)
      if (w) m.ok ? w.ok(m.data) : w.no(new Error(m.error))
    }
    this.st = await this.call<SourceStatus>({ type: 'hello' })
    this.data = await this.call<DayFacts[]>({ type: 'facts' })
  }
  private emit() { this.subs.forEach(f => f()) }
  private async pull() { this.data = await this.call<DayFacts[]>({ type: 'facts' }); this.emit() }
  status() { return this.st }
  facts() { return this.data }
  records(date: string) { return this.call<DayRecords | null>({ type: 'records', date }) }
  track(date: string, id: string, ask = false) { return this.call<Track | null>({ type: 'track', date, session: id, ask }) }
  journal() { return this.call<JournalDay[]>({ type: 'journal' }) }
  async saveJournal(day: JournalDay) { await this.call({ type: 'saveJournal', day }) }
  async sync() { await this.call({ type: 'sync' }) }
  async requestPermissions(types: RecordType[]) { await this.call({ type: 'permissions', types }) }
  subscribe(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f) } }
  dispose() { this.subs.clear() }
}
