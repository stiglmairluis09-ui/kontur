/**
 * Kontur data model.
 *
 * The record shapes follow Android Health Connect, reduced to what the app reads. Apple
 * Health is translated into the same shapes (mobile/src/apple.ts). Every value keeps the timestamp it was measured at. A missing value is
 * always `null` or an empty array, never a filled-in number.
 */

export const RECORD_TYPES = [
  'SleepSession', 'HeartRate', 'RestingHeartRate', 'HeartRateVariabilityRmssd', 'RespiratoryRate',
  'Steps', 'Distance', 'ActiveCaloriesBurned', 'TotalCaloriesBurned', 'ExerciseSession',
  'OxygenSaturation', 'BodyTemperature', 'SkinTemperature', 'BloodPressure', 'Weight',
] as const
export type RecordType = (typeof RECORD_TYPES)[number]

export interface Sample { t: number; v: number }
export interface Interval { start: number; end: number; v: number }

export type Stage = 'awake' | 'rem' | 'light' | 'deep' | 'asleep'
export interface StageSpan { start: number; end: number; stage: Stage }
export interface SleepSession { id: string; start: number; end: number; stages: StageSpan[]; source: string }

export interface Workout {
  id: string; type: string; start: number; end: number; source: string
  kcal: number | null; distanceKm: number | null
  /** Metres climbed, when the source reports them itself */
  climbM?: number | null
  /** Seconds without pauses, when the source reports them */
  activeSec?: number | null
  /** 'yes' when a GPS route can be read, 'ask' when the phone wants your consent for it first */
  route?: 'yes' | 'ask'
  /** The name you gave it yourself, for sessions from a file */
  name?: string | null
  /** The session of the health source that a session from a file was joined with */
  also?: string
}
/** GPS points of one session, a few seconds apart. The arrays run in parallel. */
export interface Track { t: number[]; lat: number[]; lon: number[]; alt: number[] | null }
export interface BloodPressure { t: number; systolic: number; diastolic: number }

/** Raw records that belong to one local calendar day. The night belongs to the day you wake up on. */
export interface DayRecords {
  date: string
  dayStart: number
  dayEnd: number
  sleep: SleepSession[]
  /** From the start of the night to the end of the day, ascending. */
  hr: Sample[]
  hrv: Sample[]
  rr: Sample[]
  rhr: Sample[]
  steps: Interval[]
  distanceKm: Interval[]
  activeKcal: Interval[]
  totalKcal: Interval[]
  workouts: Workout[]
  spo2: Sample[]
  bodyTemp: Sample[]
  /** Nightly deviation from the wearable's own baseline in °C (Health Connect SkinTemperatureRecord). */
  skinTempDelta: Sample[]
  bloodPressure: BloodPressure[]
  weight: Sample[]
  /** Averages a source delivers for the whole night. They have no time of their own, so charts never show them. */
  nightly?: { hrv: number | null; rr: number | null; spo2: number | null }
  sources: Partial<Record<RecordType, string>>
}

export interface SleepFacts {
  start: number; end: number
  inBedMin: number; asleepMin: number
  deepMin: number | null; remMin: number | null; lightMin: number | null; awakeMin: number | null
  latencyMin: number | null; awakenings: number | null
  /** Asleep ÷ in bed, 0–1 */
  efficiency: number
  hasStages: boolean
  avgHr: number | null; minHr: number | null; minHrAt: number | null
  firstHalfHr: number | null; secondHalfHr: number | null
  hrv: number | null; rr: number | null
  source: string
}

/** `active` is training and the minutes after it, where stress is not rated. `none` has no heart rate. */
export type StressKind = 'low' | 'medium' | 'high' | 'active' | 'none'
export interface StressBin { t: number; score: number | null; kind: StressKind; hr: number | null; hrv: number | null; asleep: boolean }
/** What a day is measured against: your usual resting heart rate, your usual heart rate while sitting still, your usual nightly HRV */
export interface StressRef { rest: number; still: number; hrv: number | null; maxHr: number }
export interface StressFacts {
  ref: StressRef
  /** Heart rate of this day while awake and still. The next days are measured against it. */
  still: number | null
  current: number | null
  /** Average while awake, without training */
  avg: number | null
  /** Average while asleep */
  night: number | null
  low: { t: number; score: number } | null
  high: { t: number; score: number } | null
  /** Minutes awake at each level, and minutes paused for training */
  lowMin: number; mediumMin: number; highMin: number; activeMin: number
  hourly: (number | null)[]
}

export interface Split { km: number; sec: number; hr: number | null; up: number | null }
export interface Half { paceSec: number; hr: number | null }
export interface WorkoutFacts extends Workout {
  avgHr: number | null; maxHr: number | null; load: number | null; zones: number[]
  steps: number | null
  /** Seconds in motion. The whole duration when there is no GPS to tell. */
  movingSec: number
  /** Fall in heart rate during the first minute after the end */
  drop: number | null
  splits: Split[]
  /** Fastest seconds over a distance in km */
  best: Record<string, number>
  halves: [Half, Half] | null
  /** Outline of the route for small previews: x and y in turn, 0 to 100 */
  shape: number[] | null
}

/** What you note yourself. A day with an entry and without a tag means that it did not apply. */
export interface JournalDay { date: string; tags: string[]; feel: number | null }

/** Step one: facts measured or summed on a single day. No personal comparison yet. */
export interface DayFacts {
  date: string; dayStart: number
  /** Which version of the formulas calculated this day, see CALC */
  v: number
  /** Strain and stress of this day wait to be calculated again after an update */
  stale?: true
  sleep: SleepFacts | null
  rhr: number | null; hrv: number | null; rr: number | null
  spo2: number | null; bodyTemp: number | null; skinTempDelta: number | null
  steps: number | null; distanceKm: number | null
  activeKcal: number | null; totalKcal: number | null; activeMin: number | null
  hrLast: Sample | null; avgHr: number | null; maxHr: number | null
  /** Minutes in heart-rate zones, weighted by intensity. Strain follows from it. `workoutLoad` is the share inside sessions. */
  load: number | null; workoutLoad: number | null
  zones: number[] | null
  workouts: WorkoutFacts[]
  stress: StressFacts | null
  weight: number | null
  bloodPressure: { systolic: number; diastolic: number } | null
}

export interface Baseline { mean: number; sd: number; n: number }

export type MetricKey =
  | 'sleepScore' | 'recovery' | 'strain' | 'stress' | 'nightStress' | 'sleepMin' | 'deepMin' | 'remMin' | 'efficiency'
  | 'hrv' | 'rhr' | 'rr' | 'spo2' | 'temp' | 'steps' | 'activeKcal' | 'totalKcal' | 'activeMin' | 'hr' | 'load' | 'weight'

/** Step two: facts plus everything that needs your history. */
export interface Day extends DayFacts {
  sleepScore: number | null
  sleepParts: { label: string; value: number; weight: number }[]
  sleepNeedMin: number; sleepDebtMin: number
  recovery: number | null
  recoveryParts: { key: 'hrv' | 'rhr' | 'sleep' | 'rr' | 'temp'; z: number; weight: number }[]
  /** Per cent, without an upper end */
  strain: number | null
  /** Target strain: the range that fits this day */
  target: [number, number] | null
  base: Partial<Record<MetricKey, Baseline>>
}

export interface Goals { sleepMin: number; steps: number; activeKcal: number; activeMin: number }
export interface Person { name: string; maxHr: number }

export type SourceKind = 'demo' | 'health-connect' | 'apple-health' | 'google-health' | 'file'
/** Health Connect stores HRV as RMSSD, Apple Health as SDNN. The two are not interchangeable. */
export type HrvKind = 'rmssd' | 'sdnn'
export type SyncState = 'idle' | 'syncing' | 'error'
export interface TypeStatus { type: RecordType; granted: boolean; lastAt: number | null; source: string | null }
export interface SourceStatus {
  kind: SourceKind
  available: 'yes' | 'needs-update' | 'not-installed' | 'unsupported'
  sync: SyncState
  lastSync: number | null
  error: string | null
  types: TypeStatus[]
  history: boolean
  background: boolean
  hrv?: HrvKind
  /** Apple Health never tells an app whether reading was allowed. `granted` then only means "asked for". */
  grantsHidden?: boolean
  /** Google Health on iPhone: whether this copy can open the Google sign-in, and who is signed in */
  google?: { ready: boolean; signedIn: boolean; account: string | null; /** Whether you allowed GPS routes */ routes?: boolean }
  /** Days read so far while older history is still being imported */
  progress?: { done: number; total: number } | null
}

/**
 * The single seam between UI and data. The demo, a JSON import and the native
 * Health Connect bridge all implement it, so screens never know where data comes from.
 */
export interface HealthSource {
  readonly kind: SourceKind
  now(): number
  status(): SourceStatus
  init(onProgress?: (p: number) => void): Promise<void>
  facts(): DayFacts[]
  records(date: string): Promise<DayRecords | null>
  /** The GPS route of a session. `ask` lets the phone show its consent dialog. */
  track(date: string, id: string, ask?: boolean): Promise<Track | null>
  journal(): Promise<JournalDay[]>
  saveJournal(day: JournalDay): Promise<void>
  sync(): Promise<void>
  requestPermissions(types: RecordType[]): Promise<void>
  subscribe(fn: () => void): () => void
  dispose(): void
}
