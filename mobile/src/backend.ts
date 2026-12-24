/** What the shell needs from a platform. Metro picks health.ios.ts or health.android.ts. */
import type { DayFacts, DayRecords, JournalDay, RecordType, SourceStatus, Track } from '@core'
export interface Backend {
  onChange(f: (what: 'status' | 'changed') => void): () => void
  status(): Promise<SourceStatus>
  askFor(types: RecordType[]): Promise<void>
  openSettings(): void
  /** Calculates stored days again after an update that changed the formulas. Does nothing at any other time. */
  prepare(): Promise<void>
  sync(): Promise<void>
  resume(): Promise<void>
  facts(): Promise<DayFacts[]>
  records(date: string): Promise<DayRecords>
  /** The same, but only from this phone. Null when it would need the internet. */
  stored(date: string): Promise<DayRecords | null>
  /** GPS route of a session. With `ask`, Android may show its consent dialog. */
  track(date: string, id: string, ask: boolean): Promise<Track | null>
  /** Sessions from files were added or removed */
  imported(): Promise<void>
  setMaxHr(v: number): Promise<void>
  exportAll(journal: JournalDay[]): Promise<string>
  wipe(): Promise<void>
  /** Only on iPhone. On Android the Google Health app writes to Health Connect itself. */
  googleSignIn?(clientId?: string): Promise<void>
  googleSignOut?(): Promise<void>
}
