import { FileSource, hasNative, METRICS, nativePlatform, NativeSource, parseExport, planNight, scoreDays, stressBins, trainingOptions, type Day, type DayRecords, type Goals, type HealthSource, type JournalDay, type MetricKey, type RecordType, type SourceStatus, type StressBin, type Track } from '@core'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { DemoSource, type Scenario } from './sample/demo'

export interface Settings { name: string; hour12: boolean | null; goals: Goals; maxHr: number; motion: boolean; haptics: boolean
  /** Alarm in minutes after midnight, for workdays and weekends. Null follows your usual time. */
  wake: { work: number | null; free: number | null }
  /** Loads streets around your routes from the internet */
  streets: boolean
}
const DEFAULTS: Settings = { name: '', hour12: null, goals: { sleepMin: 465, steps: 9000, activeKcal: 600, activeMin: 45 }, maxHr: 188, motion: true, haptics: true, wake: { work: null, free: null }, streets: false }
const KEY = 'kontur.settings.v1'
const load = (): Settings => { try { const j = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return { ...DEFAULTS, ...j, goals: { ...DEFAULTS.goals, ...j.goals }, wake: { ...DEFAULTS.wake, ...j.wake } } } catch { return DEFAULTS } }

export interface State { phase: 'loading' | 'ready' | 'error'; progress: number; error: string | null; days: Day[]; status: SourceStatus | null; settings: Settings; now: number; rev: number; scenario: Scenario; journal: JournalDay[] }

class Store {
  source: HealthSource | null = null
  state: State = { phase: 'loading', progress: 0, error: null, days: [], status: null, settings: load(), now: Date.now(), rev: 0, scenario: 'typical', journal: [] }
  private wait: ReturnType<typeof setTimeout> | undefined
  private subs = new Set<() => void>(); private off = () => {}; private cache = new Map<string, Promise<DayRecords | null>>()
  get = () => this.state
  sub = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  private set(p: Partial<State>) { this.state = { ...this.state, ...p }; this.subs.forEach(f => f()) }

  async start(source?: HealthSource) {
    this.off(); this.source?.dispose(); this.cache.clear()
    this.set({ phase: 'loading', progress: 0, error: null })
    try {
      const fixed = (window as { __NOW?: number }).__NOW
      const s = source ?? (hasNative() ? new NativeSource() : new DemoSource(fixed ? () => fixed : Date.now))
      await s.init(p => this.set({ progress: p }))
      this.source = s; this.off = s.subscribe(() => this.refresh()); this.refresh(); this.set({ journal: await s.journal().catch(() => []), phase: 'ready', progress: 1 })
    } catch (e) { this.set({ phase: 'error', error: e instanceof Error ? e.message : 'The data source did not answer.' }) }
  }
  private refresh() {
    const s = this.source!
    const st = s.status()
    if (st.sync !== 'syncing') this.cache.clear()
    this.set({ status: st, now: s.now(), ...(st.sync === 'syncing' ? {} : { days: scoreDays(s.facts(), this.state.settings.goals), rev: this.state.rev + 1 }) })
  }
  records(date: string) { let p = this.cache.get(date); if (!p) { p = this.source?.records(date) ?? Promise.resolve(null); this.cache.set(date, p) } return p }
  track(date: string, id: string, ask = false): Promise<Track | null> { return this.source?.track(date, id, ask) ?? Promise.resolve(null) }
  async note(d: JournalDay) {
    this.set({ journal: [...this.state.journal.filter(q => q.date !== d.date), d].sort((a, b) => a.date.localeCompare(b.date)) })
    await this.source?.saveJournal(d)
  }
  settings(p: Partial<Settings>) {
    const settings = { ...this.state.settings, ...p }
    try { localStorage.setItem(KEY, JSON.stringify(settings)) } catch { /* private mode: keep in memory */ }
    this.set({ settings, ...(p.goals && this.source ? { days: scoreDays(this.source.facts(), settings.goals) } : {}) })
    // Recalculates every day on the phone, so wait until the slider rests
    if (p.maxHr) { clearTimeout(this.wait); this.wait = setTimeout(() => void this.native()?.call({ type: 'setMaxHr', maxHr: p.maxHr! }).catch(() => {}), 900) }
  }
  async scenario(s: Scenario) { if (this.source instanceof DemoSource) { this.set({ scenario: s }); await this.source.setScenario(s) } }
  async grant(types: RecordType[], on: boolean) { if (this.source instanceof DemoSource) await this.source.setGranted(types, on); else if (on) await this.source?.requestPermissions(types) }
  sync() { return this.source?.sync() }
  /** Leaves sample or imported data and returns to the phone's health data. Only possible inside the app. */
  own() { return this.start(new NativeSource()) }
  async sample() { await this.start(new DemoSource()) }
  async importFile(text: string) { await this.start(new FileSource(parseExport(text), this.state.settings.maxHr)) }
  async google(clientId: string) { await this.native()?.call({ type: 'googleSignIn', clientId }) }
  /** Deletes everything in the app, the journal included. Your health data itself stays where it is. */
  async wipe() { await this.native()?.call({ type: 'wipe' }); this.set({ journal: [] }) }
  native() { return this.source instanceof NativeSource ? this.source : null }
}
export const store = new Store()
export { hasNative }
/** Name of the place your data comes from on this device */
export const hub = () => store.state.status?.kind === 'google-health' ? 'Google Health' : ({ ios: 'Apple Health', android: 'Health Connect', web: 'Health Connect or Apple Health' })[nativePlatform() ?? 'web']
export const onIphone = () => nativePlatform() === 'ios'
export const isApple = () => onIphone() && store.state.status?.kind !== 'google-health'
export const isNative = (k: string | undefined) => k === 'health-connect' || k === 'apple-health' || k === 'google-health'
export const useStore = () => useSyncExternalStore(store.sub, store.get)
/** Safe to call in render: re-renders when the source changes. */
export function useRecords(date: string | undefined) {
  const { rev } = useStore(); const [r, set] = useState<{ date: string; data: DayRecords | null } | null>(null)
  useEffect(() => { if (!date) return; let on = true; store.records(date).then(d => on && set({ date, data: d }), () => on && set({ date, data: null })); return () => { on = false } }, [date, rev])
  return r && r.date === date ? r.data : undefined
}
export function useBins(day: Day | undefined, r: DayRecords | null | undefined): StressBin[] {
  const { settings, now } = useStore()
  return useMemo(() => {
    const rhr = day?.rhr ?? day?.base.rhr?.mean
    return r && rhr && r.hr.length ? stressBins(r, { rhr, hrv: day?.base.hrv?.mean ?? day?.hrv ?? null, maxHr: settings.maxHr }, now) : []
  }, [r, day?.rhr, settings.maxHr, now])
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
  const n = store.native()
  if (n) { void n.call({ type: 'haptic', style }).catch(() => {}); return }
  try { navigator.vibrate?.(style === 'tick' ? 6 : style === 'soft' ? 12 : [10, 40, 16]) } catch { /* unsupported */ }
}
export const reduced = () => !store.state.settings.motion || matchMedia('(prefers-reduced-motion: reduce)').matches
export function useMedia(q: string) { const m = useMemo(() => matchMedia(q), [q]); return useSyncExternalStore(f => { m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, () => m.matches) }

/* ---------- Routing on the plain hash ---------- */
export const useRoute = () => useSyncExternalStore(f => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, () => location.hash.slice(1) || 'home')
let depth = 0
addEventListener('hashchange', () => { depth++; void store.native()?.call({ type: 'route', route: location.hash.slice(1) || 'home' }).catch(() => {}) })
export const go = (r: string) => { haptic(); location.hash = r }
export const back = (parent = 'home') => { haptic(); if (depth > 0) { depth -= 2; history.back() } else location.hash = parent }
