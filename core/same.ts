/** Tells whether two recordings show the same session. */
import type { Track, Workout } from './types'

interface Span { start: number; end: number }
const shared = (a: Span, b: Span) => Math.min(a.end, b.end) - Math.max(a.start, b.start)
/** Two recordings of one session cover the same time for at least half of the longer one */
export const sameSession = (a: Span, b: Span) => shared(a, b) >= 0.5 * Math.max(a.end - a.start, b.end - b.start)
/** Position of the session that fits best, or -1 */
export const match = (l: Span[], s: Span) => l.reduce((best, w, i) => (sameSession(w, s) && (best < 0 || shared(w, s) > shared(l[best], s)) ? i : best), -1)

const family = (t: string) => (/run|walk|hike/i.test(t) ? 'foot' : /ride|cycl|bik/i.test(t) ? 'ride' : t.toLowerCase()), any = (t: string) => /^(workout|cardio)$/i.test(t)
/** A walk to the gym that the watch noticed by itself is no reason to lose the strength training */
const alike = (a: string, b: string) => family(a) === family(b) || any(a) || any(b)
/**
 * Two apps can hand the same run to one health source, for example the watch and Strava. It counts once: the
 * recording with the route stays and takes over what only the other one knows.
 */
export function once(l: Workout[], tracks: Record<string, Track | null | undefined> = {}): Workout[] {
  const worth = (w: Workout) => (tracks[w.id] || w.route === 'yes' ? 4 : w.route === 'ask' ? 2 : 0) + (w.distanceKm ? 1 : 0), out: Workout[] = []
  for (const w of l) {
    const i = out.findIndex(o => sameSession(o, w) && alike(o.type, w.type)); if (i < 0) { out.push(w); continue }
    const [a, b] = worth(w) > worth(out[i]) ? [w, out[i]] : [out[i], w]
    out[i] = { ...a, type: any(a.type) ? b.type : a.type, kcal: a.kcal ?? b.kcal, distanceKm: a.distanceKm ?? b.distanceKm, climbM: a.climbM ?? b.climbM, activeSec: a.activeSec ?? b.activeSec, ...(a.name ?? b.name ? { name: a.name ?? b.name } : {}) }
  }
  return out
}
