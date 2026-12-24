/** Reads a Kontur export (the same JSON the phone app writes). Validates before use and reports what is wrong. */
import { summarizeDay } from './analyze'
import { addDays, dayStartOf, mean, nums } from './stats'
import { RECORD_TYPES, type DayFacts, type DayRecords, type HealthSource, type HrvKind, type JournalDay, type RecordType, type SourceStatus, type Track } from './types'

export interface ExportFile { format: 'kontur-export'; version: 1; createdAt: number; maxHr?: number; hrv?: HrvKind; days: DayRecords[]; tracks?: Record<string, Track>; journal?: JournalDay[] }

const lists = ['sleep', 'hr', 'hrv', 'rr', 'rhr', 'steps', 'distanceKm', 'activeKcal', 'totalKcal', 'workouts', 'spo2', 'bodyTemp', 'skinTempDelta', 'bloodPressure', 'weight'] as const
const field: Record<RecordType, (typeof lists)[number]> = { SleepSession: 'sleep', HeartRate: 'hr', RestingHeartRate: 'rhr', HeartRateVariabilityRmssd: 'hrv', RespiratoryRate: 'rr', Steps: 'steps', Distance: 'distanceKm', ActiveCaloriesBurned: 'activeKcal', TotalCaloriesBurned: 'totalKcal', ExerciseSession: 'workouts', OxygenSaturation: 'spo2', BodyTemperature: 'bodyTemp', SkinTemperature: 'skinTempDelta', BloodPressure: 'bloodPressure', Weight: 'weight' }

export function parseExport(text: string): ExportFile {
  let j: any
  try { j = JSON.parse(text) } catch { throw new Error('This file is not valid JSON.') }
  if (j?.format !== 'kontur-export' || !Array.isArray(j.days)) throw new Error('This is not a Kontur export. Create one in the Kontur app on your phone, under More, Your data.')
  const days: DayRecords[] = []
  for (const d of j.days) {
    if (typeof d?.date !== 'string' || !Number.isFinite(d.dayStart)) throw new Error('A day in this file has no date.')
    const o: any = { date: String(d.date).slice(0, 10), dayStart: d.dayStart, dayEnd: Number.isFinite(d.dayEnd) ? d.dayEnd : addDays(d.dayStart, 1), sources: {} }
    for (const k of lists) o[k] = (Array.isArray(d[k]) ? d[k] : []).filter((x: any) => x && Number.isFinite(x.t ?? x.start))
    for (const k of ['hr', 'hrv', 'rr', 'rhr', 'spo2', 'bodyTemp', 'skinTempDelta', 'weight']) o[k].sort((a: any, b: any) => a.t - b.t)
    // Only the phone can ask for a route. What the file holds comes in `tracks`.
    for (const w of o.workouts) delete w.route
    for (const s of o.sleep) s.stages = Array.isArray(s.stages) ? s.stages : []
    for (const [k, v] of Object.entries(d.sources ?? {})) if (typeof v === 'string') o.sources[k] = v.slice(0, 80)
    const n = d.nightly, num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
    if (n && typeof n === 'object') o.nightly = { hrv: num(n.hrv), rr: num(n.rr), spo2: num(n.spo2) }
    days.push(o)
  }
  if (!days.length) throw new Error('This file holds no days.')
  days.sort((a, b) => a.dayStart - b.dayStart)
  const row = (x: unknown, n: number): x is number[] => Array.isArray(x) && x.length === n && x.every(Number.isFinite), tracks: Record<string, Track> = {}
  for (const [id, k] of Object.entries<any>(j.tracks ?? {})) if (Array.isArray(k?.t) && k.t.length > 1 && [k.t, k.lat, k.lon].every(x => row(x, k.t.length))) tracks[id] = { t: k.t, lat: k.lat, lon: k.lon, alt: row(k.alt, k.t.length) ? k.alt : null }
  return { format: 'kontur-export', version: 1, createdAt: Number(j.createdAt) || Date.now(), maxHr: Number(j.maxHr) || undefined, hrv: j.hrv === 'sdnn' ? 'sdnn' : 'rmssd', days, tracks, journal: parseJournal(j.journal) }
}

export function parseJournal(x: unknown): JournalDay[] {
  return (Array.isArray(x) ? x : []).flatMap((d): JournalDay[] => (d && /^\d{4}-\d\d-\d\d$/.test(d.date) && Array.isArray(d.tags) ? [{ date: d.date, tags: d.tags.filter((t: unknown) => typeof t === 'string').map((t: string) => t.slice(0, 60)), feel: d.feel >= 1 && d.feel <= 5 ? Math.round(d.feel) : null }] : []))
}

/** What the phone app writes and `parseExport` reads. */
export const writeExport = (f: Omit<ExportFile, 'format' | 'version' | 'createdAt'>) => JSON.stringify({ format: 'kontur-export', version: 1, createdAt: Date.now(), ...f })

/** Fills calendar gaps with empty days so charts keep an honest time axis. */
export function fillDays<T extends { dayStart: number }>(days: T[], empty: (start: number) => T): T[] {
  const out: T[] = []
  for (const d of days) { let t = out.length ? addDays(out[out.length - 1].dayStart, 1) : d.dayStart; while (t < dayStartOf(d.dayStart)) { out.push(empty(t)); t = addDays(t, 1) } out.push(d) }
  return out
}

export function summarizeAll(days: DayRecords[], maxHr: number, now: number, tracks: Record<string, Track> = {}): DayFacts[] {
  const out: DayFacts[] = []
  for (const d of days) { const last = out.slice(-21); out.push(summarizeDay(d, { rhr: mean(nums(last.map(x => x.rhr))), hrv: mean(nums(last.map(x => x.hrv))), maxHr }, now, tracks)) }
  return out
}

export class FileSource implements HealthSource {
  readonly kind = 'file' as const
  private data: DayFacts[] = []
  constructor(private file: ExportFile, private maxHr: number) {}
  now() { return this.file.createdAt }
  status(): SourceStatus {
    const last = this.file.days
    return { kind: 'file', available: 'yes', sync: 'idle', lastSync: this.file.createdAt, error: null, history: true, background: false, hrv: this.file.hrv, types: RECORD_TYPES.map(type => { const d = [...last].reverse().find(d => (d[field[type]] as unknown[]).length); return { type, granted: !!d, lastAt: d?.dayStart ?? null, source: d?.sources[type] ?? null } }) }
  }
  async init() { const empty = (t: number): DayRecords => ({ ...emptyDay(t) }); this.file.days = fillDays(this.file.days, empty); this.data = summarizeAll(this.file.days, this.file.maxHr ?? this.maxHr, this.now(), this.file.tracks) }
  facts() { return this.data }
  async records(date: string) { return this.file.days.find(d => d.date === date) ?? null }
  async track(_: string, id: string) { return this.file.tracks?.[id] ?? null }
  async journal() { return this.file.journal ?? [] }
  async saveJournal(d: JournalDay) { this.file.journal = [...(this.file.journal ?? []).filter(q => q.date !== d.date), d] }
  async sync() {}
  async requestPermissions() {}
  subscribe() { return () => {} }
  dispose() {}
}
export function emptyDay(t: number): DayRecords {
  const d = new Date(t)
  return { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, dayStart: t, dayEnd: addDays(t, 1), sleep: [], hr: [], hrv: [], rr: [], rhr: [], steps: [], distanceKm: [], activeKcal: [], totalKcal: [], workouts: [], spo2: [], bodyTemp: [], skinTempDelta: [], bloodPressure: [], weight: [], sources: {} }
}
