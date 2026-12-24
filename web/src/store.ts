import { addDays, dayStartOf, FileSource, hasNative, latestIndex, METRICS, nativePlatform, NativeSource, openIndex, parseExport, planNight, scoreDays, stressBins, trainingOptions, type PickedFile, type Stored, type Day, type DayFacts, type DayRecords, type Goals, type HealthSource, type JournalDay, type MetricKey, type RecordType, type SourceStatus, type StressBin, type Track } from '@core'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { readSessions, type Outcome } from './files'
import { DemoSource, type Scenario } from './sample/demo'

export interface Settings { name: string; hour12: boolean | null; goals: Goals; maxHr: number; motion: boolean; haptics: boolean
  /** Alarm in minutes after midnight, for workdays and weekends. Null follows your usual time. */
  wake: { work: number | null; free: number | null }
  /** Loads streets around your routes from the internet */
  streets: boolean
  /** What the dashboard on the start screen shows, in this order */
  tiles: MetricKey[]
  /** Stays with sample data after a restart, until you connect a source */
  sample: boolean
}
const DEFAULTS: Settings = {
  name: '', hour12: null, goals: { sleepMin: 465, steps: 9000, activeKcal: 600, activeMin: 45 }, maxHr: 188, motion: true, haptics: true, wake: { work: null, free: null }, streets: false,
  tiles: ['hrv', 'rhr', 'steps', 'activeKcal', 'rr', 'sleepMin'], sample: false,
}
const KEY = 'kontur.settings.v1'
const merge = (j: Partial<Settings>): Settings => ({ ...DEFAULTS, ...j, goals: { ...DEFAULTS.goals, ...j.goals }, wake: { ...DEFAULTS.wake, ...j.wake }, tiles: Array.isArray(j.tiles) ? j.tiles.filter(k => k in METRICS) : DEFAULTS.tiles })
const load = (): Settings => { try { return merge(JSON.parse(localStorage.getItem(KEY) ?? '{}')) } catch { return DEFAULTS } }

export interface State {
  phase: 'loading' | 'ready' | 'error'; progress: number; error: string | null
  days: Day[]; status: SourceStatus | null; settings: Settings; now: number; rev: number; scenario: Scenario; journal: JournalDay[]
  /** The day you look at. Null follows the newest day. */
  at: string | null
  /** State of the phone's own source, also while sample data is shown */
  phone: SourceStatus | null
  /** Sessions from files: what is stored, and how the last import went */
  stored: Stored | null
  files: { busy: boolean; done: number; all: number; out: (Outcome & { added: number; known: number }) | null; error: string | null } | null
}

class Store {
  source: HealthSource | null = null
  /** The bridge to the app around this page. Null in a browser. */
  phone: NativeSource | null = null
  state: State = { phase: 'loading', progress: 0, error: null, days: [], status: null, settings: load(), now: Date.now(), rev: 0, scenario: 'typical', journal: [], at: null, phone: null, stored: null, files: null }
  private wait: ReturnType<typeof setTimeout> | undefined; private tick: ReturnType<typeof setInterval> | undefined
  private subs = new Set<() => void>(); private off = () => {}; private cache = new Map<string, Promise<DayRecords | null>>(); private seen: DayFacts[] | null = null
  get = () => this.state
  sub = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  private set(p: Partial<State>) { this.state = { ...this.state, ...p }; this.subs.forEach(f => f()) }

  async start() {
    this.set({ phase: 'loading', progress: 0, error: null })
    try {
      if (hasNative() && !this.phone) {
        const p = new NativeSource(); await p.init(); this.phone = p; p.subscribe(() => this.set({ phone: p.status() })); this.set({ phone: p.status() })
        p.onFiles = l => { go('settings-strava'); void this.readFiles(l) }; void this.count()
        if (p.prefs) { try { this.set({ settings: merge(JSON.parse(p.prefs)) }) } catch { /* unreadable settings: keep the defaults */ } } else this.keep()
      }
      await this.use(this.phone && !this.state.settings.sample ? this.phone : this.demo())
      this.tick ??= setInterval(this.clock, 30_000); document.addEventListener('visibilitychange', this.clock)
    } catch (e) { this.set({ phase: 'error', error: e instanceof Error ? e.message : 'The data source did not answer.' }) }
    // The splash screen stays until the first screen is painted
    if (this.phone) requestAnimationFrame(() => requestAnimationFrame(() => void this.phone!.call({ type: 'ready' }).catch(() => {})))
  }
  private demo() { const fixed = (window as { __NOW?: number }).__NOW; return new DemoSource(fixed ? () => fixed : Date.now) }
  private left = 0
  /** Keeps the time current. Whoever comes back after a while wants to see the newest day again. */
  private clock = () => {
    if (document.hidden) { this.left ||= Date.now(); return }
    const long = this.left && Date.now() - this.left > 1_800_000; this.left = 0
    if (this.source) this.set({ now: this.source.now(), ...(long ? { at: null } : {}) })
  }
  private async use(s: HealthSource) {
    this.off(); if (this.source && this.source !== this.phone && this.source !== s) this.source.dispose()
    this.cache.clear(); this.seen = null
    if (s !== this.phone) { this.set({ phase: 'loading', progress: 0 }); await s.init(p => this.set({ progress: p })) }
    this.source = s; this.off = s.subscribe(() => this.refresh()); this.refresh()
    this.set({ journal: await s.journal().catch(() => []), at: null, phase: 'ready', progress: 1 })
  }
  /** The stored days stay on screen while a sync runs. They are only calculated again when new ones arrived. */
  private refresh() {
    const s = this.source!, facts = s.facts(), fresh = facts !== this.seen; this.seen = facts
    if (fresh) this.cache.clear()
    this.set({ status: s.status(), now: s.now(), ...(fresh ? { days: scoreDays(facts, this.state.settings.goals), rev: this.state.rev + 1 } : {}) })
  }
  records(date: string) { let p = this.cache.get(date); if (!p) { p = this.source?.records(date) ?? Promise.resolve(null); this.cache.set(date, p); p.catch(() => this.cache.delete(date)) } return p }
  track(date: string, id: string, ask = false): Promise<Track | null> { return this.source?.track(date, id, ask) ?? Promise.resolve(null) }
  /** Shows another day on every page. The newest one is remembered as "newest", so tomorrow opens with tomorrow. */
  pick(date: string | null) { const n = this.state.days[openIndex(this.state.days, this.state.now)]?.date; this.set({ at: date === n ? null : date }) }
  async note(d: JournalDay) {
    this.set({ journal: [...this.state.journal.filter(q => q.date !== d.date), d].sort((a, b) => a.date.localeCompare(b.date)) })
    await this.source?.saveJournal(d)
  }
  private keep() {
    const j = JSON.stringify(this.state.settings)
    try { localStorage.setItem(KEY, j) } catch { /* private mode: keep in memory */ }
    if (this.phone) { clearTimeout(this.wait); this.wait = setTimeout(() => void this.phone!.call({ type: 'savePrefs', prefs: j }).catch(() => {}), 250) }
  }
  private slow: ReturnType<typeof setTimeout> | undefined
  settings(p: Partial<Settings>) {
    const settings = { ...this.state.settings, ...p }
    this.set({ settings, ...(p.goals && this.source ? { days: scoreDays(this.source.facts(), settings.goals) } : {}) }); this.keep()
    // Recalculates every day on the phone, so wait until the slider rests
    if (p.maxHr) { clearTimeout(this.slow); this.slow = setTimeout(() => void this.phone?.call({ type: 'setMaxHr', maxHr: p.maxHr! }).catch(() => {}), 900) }
  }
  async scenario(s: Scenario) { if (this.source instanceof DemoSource) { this.set({ scenario: s, at: null }); await this.source.setScenario(s) } }
  async grant(types: RecordType[], on: boolean) { if (this.source instanceof DemoSource) await this.source.setGranted(types, on); else if (on) await this.source?.requestPermissions(types) }
  sync() { return this.source?.sync() }
  /** Google's account picker or the sheet of the phone's health store. Afterwards your own data is on screen. */
  async connect(kind: 'google' | 'phone', o: { types?: RecordType[]; clientId?: string } = {}) {
    const p = this.phone; if (!p) throw new Error('This works inside the Kontur app.')
    if (kind === 'google') await p.call({ type: 'googleSignIn', ...(o.clientId ? { clientId: o.clientId } : {}) }); else await p.requestPermissions(o.types ?? [])
    await this.own()
  }
  /** Leaves sample or imported data and returns to the phone's own */
  async own() { this.settings({ sample: false }); if (this.phone && this.source !== this.phone) await this.use(this.phone) }
  async sample() { this.settings({ sample: true }); await this.use(this.demo()) }
  async importFile(text: string) { await this.use(new FileSource(parseExport(text), this.state.settings.maxHr)) }
  /* ---------- Sessions from files ---------- */

  private queue: PickedFile[] = []; private halted = false
  private async count() { const stored = await this.phone?.call<Stored>({ type: 'sessions' }).catch(() => null); if (stored) this.set({ stored }) }
  async chooseFiles() {
    try { const l = await this.phone!.call<PickedFile[]>({ type: 'pickFiles' }); if (l.length) await this.readFiles(l) } catch (e) { this.set({ files: { busy: false, done: 0, all: 0, out: null, error: e instanceof Error ? e.message : 'The files could not be opened.' } }) }
  }
  stopFiles() { this.halted = true; this.queue.length = 0 }
  /** Files that arrive while others are being read wait for their turn */
  async readFiles(l: PickedFile[]) {
    this.queue.push(...l); if (this.state.files?.busy) return
    const p = this.phone!; let error: string | null = null, all: PickedFile[] = []; const out = { sessions: 0, added: 0, known: 0, old: 0, empty: 0, broken: 0, reason: null as string | null }
    this.halted = false; this.set({ files: { busy: true, done: 0, all: 0, out: null, error } })
    try {
      while (this.queue.length) {
        const part = this.queue.splice(0); all = [...all, ...part]
        const o = await readSessions({
          files: part.map(q => ({ name: q.name, size: q.size, read: (a, b) => p.readFile(q.file, a, b) })), since: addDays(dayStartOf(Date.now()), -364), stop: () => this.halted, onStep: (done, n) => this.set({ files: { busy: true, done, all: n, out: null, error } }),
          keep: async list => { const r = await p.call<{ added: number; known: number }>({ type: 'addSessions', list }); out.added += r.added; out.known += r.known },
        })
        out.sessions += o.sessions; out.old += o.old; out.empty += o.empty; out.broken += o.broken; out.reason ??= o.reason
      }
    } catch (e) { error = e instanceof Error ? e.message : String(e) }
    // Whatever arrived counts, even if the rest failed
    if (out.sessions) await p.call({ type: 'sessionsDone' }).catch(e => { error ??= String(e?.message ?? e) })
    void p.call({ type: 'dropFiles', files: all.map(q => q.file) }).catch(() => {}); await this.count()
    this.set({ files: { busy: false, done: 0, all: 0, out, error } }); haptic(out.added ? 'success' : 'soft')
  }
  async forgetFiles() { await this.phone!.call({ type: 'forgetSessions' }); this.set({ files: null }); await this.count(); haptic('success') }

  /** Deletes everything in the app, journal and settings included. Your health data itself stays where it is. */
  async wipe() { await this.phone?.wipe(); this.set({ journal: [], settings: DEFAULTS, at: null, files: null }); this.keep(); await this.count() }
}
export const store = new Store()
export { hasNative }
/** Name of the place your data comes from on this device */
export const hub = () => ({ 'google-health': 'Google Health', 'apple-health': 'Apple Health', 'health-connect': 'Health Connect' } as Record<string, string>)[store.state.status?.kind ?? ''] ?? 'your health app'
export const onIphone = () => nativePlatform() === 'ios'
export const isNative = (k: string | undefined) => k === 'health-connect' || k === 'apple-health' || k === 'google-health'
export const useStore = () => useSyncExternalStore(store.sub, store.get)

/** The day on screen, with all days up to it */
export function useDay() {
  const { days, at, now } = useStore(), start = dayStartOf(now), open = openIndex(days, now)
  // `today` also holds for the evening that goes on after midnight
  return useMemo(() => { const n = at ? days.findIndex(d => d.date === at) : -1, i = n >= 0 ? n : open, d = days[i] as Day | undefined; return { d, i, upto: days.slice(0, i + 1), today: !!d && (d.dayStart === start || (i === open && i < latestIndex(days))) } }, [days, at, start, open])
}
/** Safe to call in render: re-renders when the source changes. */
export function useRecords(date: string | undefined) {
  const { rev } = useStore(); const [r, set] = useState<{ date: string; data: DayRecords | null } | null>(null)
  useEffect(() => { if (!date) return; let on = true; store.records(date).then(d => on && set({ date, data: d }), () => on && set({ date, data: null })); return () => { on = false } }, [date, rev])
  return r && r.date === date ? r.data : undefined
}
export function useBins(day: Day | undefined, r: DayRecords | null | undefined): StressBin[] {
  const { now } = useStore(), ref = day?.stress?.ref
  return useMemo(() => (r && ref ? stressBins(r, ref, now) : []), [r, ref, now])
}

/** Tonight and the training that still fits. Recalculated when the day changes, not on every render. */
export function usePlan() {
  const { days, settings: s, now } = useStore(), minute = Math.floor(now / 300_000)
  return useMemo(() => {
    const base = planNight(days, s.goals, now, null); if (!base) return { plan: null, free: false, options: [] }
    const free = [0, 6].includes(new Date(base.morning).getDay()), set = free ? s.wake.free : s.wake.work
    return { plan: set === null ? base : planNight(days, s.goals, now, set), free, options: trainingOptions(days, s.maxHr, now) }
  }, [days, s.goals, s.wake, s.maxHr, minute])
}

/* ---------- Formatting ---------- */
const auto12 = (() => { try { return !!new Intl.DateTimeFormat(navigator.language, { hour: 'numeric' }).resolvedOptions().hour12 } catch { return false } })()
export const is12 = () => store.state.settings.hour12 ?? auto12
export function time(t: number) {
  const d = new Date(t), h = d.getHours(), m = String(d.getMinutes()).padStart(2, '0')
  return is12() ? `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}` : `${String(h).padStart(2, '0')}:${m}`
}
export const hourLabel = (h: number) => { const x = ((h % 24) + 24) % 24; return is12() ? `${x % 12 || 12} ${x < 12 ? 'AM' : 'PM'}` : `${String(x).padStart(2, '0')}:00` }
export const date = (t: number, o: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(t).toLocaleDateString('en-GB', o)
export const dur = (min: number) => { const m = Math.round(min); return m >= 60 ? `${Math.floor(m / 60)}\u00a0h\u00a0${String(m % 60).padStart(2, '0')}` : `${m}\u00a0min` }
export const grp = (x: number) => Math.round(x).toLocaleString('en-US')
/** Value and unit, split so the unit can be set smaller */
export function parts(k: MetricKey, v: number | null): [string, string] {
  if (v === null) return ['–', '']
  const m = METRICS[k]
  if (m.unit === 'min' && v >= 60) return [dur(v), 'min']
  if (k === 'temp') return [`${v > 0.049 ? '+' : v < -0.049 ? '−' : ''}${Math.abs(v).toFixed(1)}`, '°C']
  return [m.digits ? v.toFixed(m.digits) : grp(v), m.unit]
}
export const full = (k: MetricKey, v: number | null) => { const [a, b] = parts(k, v); return b === '%' ? a + b : b ? `${a} ${b}` : a }

/* ---------- Small helpers ---------- */
export function haptic(style: 'tick' | 'soft' | 'success' = 'tick') {
  if (!store.state.settings.haptics) return
  if (store.phone) { void store.phone.call({ type: 'haptic', style }).catch(() => {}); return }
  try { navigator.vibrate?.(style === 'tick' ? 6 : style === 'soft' ? 12 : [10, 40, 16]) } catch { /* unsupported */ }
}
export const reduced = () => !store.state.settings.motion || matchMedia('(prefers-reduced-motion: reduce)').matches
export function useMedia(q: string) { const m = useMemo(() => matchMedia(q), [q]); return useSyncExternalStore(f => { m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, () => m.matches) }

/* ---------- Routing on the plain hash ---------- */
const here = () => location.hash.slice(1) || 'home'
export const useRoute = () => useSyncExternalStore(f => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, here)
/** The pages you came through. Going back finds a page where you left it. */
const trail = [here()], scroll = new Map<string, number>()
let swapping = false
// Pages differ in length and arrive late, so the browser's own memory would miss
try { history.scrollRestoration = 'manual' } catch { /* not supported */ }
export let returned = false
addEventListener('scroll', () => { scroll.set(trail[trail.length - 1], window.scrollY) }, { passive: true })
addEventListener('hashchange', () => {
  const r = here(); returned = !swapping && trail[trail.length - 2] === r
  if (swapping) trail[trail.length - 1] = r; else if (returned) trail.pop(); else { trail.push(r); scroll.delete(r) }
  swapping = false
  void store.phone?.call({ type: 'route', route: r }).catch(() => {})
})
export const scrollOf = (r: string) => (returned ? scroll.get(r) ?? 0 : 0)
/** Changes the page without adding a step to go back through, for tabs inside a page */
export const swap = (r: string) => { if (r === here()) return; haptic(); swapping = true; location.replace(`#${r}`) }
export const go = (r: string) => { haptic(); location.hash = r }
export const back = (parent = 'home') => { haptic(); if (trail.length > 1) history.back(); else location.replace(`#${parent}`) }
