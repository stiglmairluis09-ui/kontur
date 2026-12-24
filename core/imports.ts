/**
 * Joins sessions from files with the days of the health source. The same run often exists twice: once
 * from the watch, with the pulse, and once from the app that recorded the route. Kontur makes one of them.
 */
import { summarizeWorkout } from './analyze'
import { isImported, type ImportedSession } from './recording'
import { between } from './stats'
import type { DayFacts, DayRecords, Track, Workout, WorkoutFacts } from './types'

interface Span { start: number; end: number }
const shared = (a: Span, b: Span) => Math.min(a.end, b.end) - Math.max(a.start, b.start)
/** Two recordings of one session cover the same time for at least half of the longer one */
export const sameSession = (a: Span, b: Span) => shared(a, b) >= 0.5 * Math.max(a.end - a.start, b.end - b.start)
/** Position of the session that fits best, or -1 */
const match = (l: Span[], s: Span) => l.reduce((best, w, i) => (sameSession(w, s) && (best < 0 || shared(w, s) > shared(l[best], s)) ? i : best), -1)

/** The file knows route, distance and name, the watch usually knows the energy. Without a route in the file, the one of the watch stays. */
function combine(s: ImportedSession, h?: Workout): Workout {
  return {
    id: s.track || !h ? s.id : h.id, type: s.type === 'Workout' && h ? h.type : s.type, name: s.name, start: s.start, end: s.end, source: s.source, kcal: h?.kcal ?? s.kcal, distanceKm: s.distanceKm ?? h?.distanceKm ?? null, climbM: s.climbM ?? h?.climbM ?? null, activeSec: s.activeSec ?? h?.activeSec ?? null,
    ...(s.track ? { route: 'yes' as const } : h?.route ? { route: h.route } : {}), ...(h ? { also: h.id } : {}),
  }
}
/** One day with its imported sessions. Their pulse replaces the one of the day where it was measured more closely. */
export function joinDay(r: DayRecords, all: ImportedSession[]): DayRecords {
  const list = all.filter(s => s.start >= r.dayStart && s.start < r.dayEnd); if (!list.length) return r
  const workouts = [...r.workouts]; let hr = r.hr
  for (const s of list) {
    const i = match(workouts, s), w = combine(s, workouts[i]); if (i < 0) workouts.push(w); else workouts[i] = w
    if (s.hr.length > between(hr, s.start, s.end).length) hr = [...hr.filter(h => h.t < s.start), ...s.hr, ...hr.filter(h => h.t > s.end)]
  }
  return { ...r, hr, workouts: workouts.sort((a, b) => a.start - b.start) }
}
export const routesOf = (l: ImportedSession[]): Record<string, Track | null> => Object.fromEntries(l.map(s => [s.id, s.track]))

/**
 * The same for a day of which only the results are on the phone. The sessions are there at once, with route,
 * distance and pace. What the watch measured during the session stays until the day is read again.
 */
export function patchDay(f: DayFacts, all: ImportedSession[], rest: number | null, maxHr: number): DayFacts {
  const list = all.filter(s => s.start >= f.dayStart && s.start < f.dayStart + 26 * 3_600_000 && new Date(s.start).toDateString() === new Date(f.dayStart).toDateString())
  // Sessions of an earlier import go first, so that a deleted one does not stay
  const workouts = f.workouts.flatMap((w): WorkoutFacts[] => (w.also ? [{ ...w, id: w.also, also: undefined, name: null, ...(w.id === w.also ? {} : { route: undefined, shape: null }) }] : isImported(w.id) ? [] : [w]))
  for (const s of list) {
    const i = match(workouts, s), old = workouts[i] as WorkoutFacts | undefined, own = summarizeWorkout(combine(s, old), { hr: s.hr, steps: [] }, f.rhr ?? rest, maxHr, s.track ?? (old?.shape ? undefined : null))
    const w: WorkoutFacts = { ...own, steps: old?.steps ?? null, ...(old && !s.hr.length ? { avgHr: old.avgHr, maxHr: old.maxHr, load: old.load, zones: old.zones, drop: old.drop } : {}), ...(old?.shape && !s.track ? { splits: old.splits, best: old.best, halves: old.halves, shape: old.shape, movingSec: old.movingSec } : {}) }
    if (i < 0) workouts.push(w); else workouts[i] = w
  }
  return { ...f, workouts: workouts.sort((a, b) => a.start - b.start) }
}

/** What is known of the same session from two files */
export function mergeSessions(old: ImportedSession, s: ImportedSession): ImportedSession {
  return { ...s, id: old.id, type: s.type === 'Workout' ? old.type : s.type, name: s.name ?? old.name, distanceKm: s.distanceKm ?? old.distanceKm, climbM: s.climbM ?? old.climbM, activeSec: s.activeSec ?? old.activeSec, kcal: s.kcal ?? old.kcal, source: s.source === 'Strava' ? s.source : old.source, hr: s.hr.length >= old.hr.length ? s.hr : old.hr, track: s.track ?? old.track }
}
