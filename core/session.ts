/** What stands out in one session, compared with your own earlier ones of the same kind. */
import { isFoot, isRide, isRun, METRICS } from './analyze'
import { mean, median, nums, pct } from './stats'
import { strainFromLoad } from './strain'
import type { Day, WorkoutFacts } from './types'

export interface Note { id: string; tone: 'good' | 'watch' | 'info'; title: string; text: string; weight: number }
export const mmss = (sec: number) => { const s = Math.round(sec); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
export const hms = (sec: number) => { const s = Math.round(sec), h = Math.floor(s / 3600); return h ? `${h}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
/** Seconds per kilometre while moving */
export const paceOf = (w: WorkoutFacts) => (w.distanceKm && w.distanceKm > 0.3 ? w.movingSec / w.distanceKm : null)
export const speedOf = (w: WorkoutFacts) => (w.distanceKm && w.movingSec ? w.distanceKm / (w.movingSec / 3600) : null)
/** Heartbeats spent on one kilometre: lower means the same way cost your heart less */
export const beatsPerKm = (w: WorkoutFacts) => { const p = paceOf(w); return p && w.avgHr ? (w.avgHr * p) / 60 : null }

export function sessionsBefore(days: Day[], w: WorkoutFacts, n = 12) { return days.flatMap(d => d.workouts).filter(q => q.type === w.type && q.start < w.start).slice(-n) }
const noun = (w: WorkoutFacts, many = true) => { const t = w.type.toLowerCase(); return many ? (/(run|ride|walk|hike|swim)$/.test(t) ? `${t}s` : `${t} sessions`) : t }
/** Distance names people use: 21.0975 km is a half marathon */
export const bestName = (km: string) => (km === '21.0975' ? 'half marathon' : `${km} km`)

export function sessionNotes(days: Day[], day: Day, w: WorkoutFacts): Note[] {
  const out: Note[] = [], all = days.flatMap(d => d.workouts).filter(q => q.type === w.type && q.start < w.start), prev = all.slice(-12), foot = isFoot(w.type), per = foot || isRide(w.type)
  const add = (n: Note) => out.push(n), names = noun(w)

  // Effort for the distance
  const b = beatsPerKm(w), pb = nums(prev.filter(q => (q.distanceKm ?? 0) > (w.distanceKm ?? 0) * 0.5).map(beatsPerKm))
  if (per && b && pb.length >= 4) {
    const m = median(pb)!, d = pct(b, m)
    if (Math.abs(d) >= 2) add({ id: 'effort', tone: d < 0 ? 'good' : 'info', title: d < 0 ? 'Your heart had less to do than usual' : 'Your heart worked harder than usual', text: `${Math.round(b)} heartbeats per kilometre, ${Math.abs(d).toFixed(0)}% ${d < 0 ? 'fewer' : 'more'} than in your last ${pb.length} ${names}.${d > 0 ? ' Hills, heat and tired legs can do this.' : ''}`, weight: 0.6 + Math.min(0.35, Math.abs(d) / 25) })
    else add({ id: 'effort', tone: 'info', title: 'As much effort as usual for your heart', text: `${Math.round(b)} heartbeats per kilometre, the same as in your last ${pb.length} ${names}.`, weight: 0.35 })
  }

  // How it was paced
  if (per && w.halves) {
    const [p, q] = w.halves, d = pct(q.paceSec, p.paceSec), up = p.hr && q.hr ? Math.round(q.hr - p.hr) : null, unit = (x: number) => (foot ? `${mmss(x)} per km` : `${(3600 / x).toFixed(1)} km/h`)
    const heart = up === null ? '' : Math.abs(up) < 2 ? ' Heart rate stayed level.' : ` Heart rate was ${Math.abs(up)} bpm ${up > 0 ? 'higher' : 'lower'} in the second.`
    if (d < -2) add({ id: 'pacing', tone: 'good', title: 'You finished faster than you started', text: `${unit(q.paceSec)} in the second half, ${unit(p.paceSec)} in the first.${heart}`, weight: 0.62 + Math.min(0.2, -d / 40) })
    else if (d > 3) add({ id: 'pacing', tone: 'watch', title: 'You slowed down in the second half', text: `${unit(q.paceSec)} after halfway, ${unit(p.paceSec)} before.${heart}`, weight: 0.6 + Math.min(0.25, d / 40) })
    else add({ id: 'pacing', tone: 'good', title: 'You held an even pace', text: `${unit(p.paceSec)} in the first half, ${unit(q.paceSec)} in the second.${heart}`, weight: 0.5 })
  }

  // Records inside the history Kontur can see
  if (isRun(w.type) || isRide(w.type)) for (const [km, sec] of Object.entries(w.best).sort((a, b) => +b[0] - +a[0])) {
    const old = nums(all.map(q => q.best?.[km])); if (old.length < 3 || sec >= Math.min(...old)) continue
    add({ id: 'best', tone: 'good', title: `Your fastest ${bestName(km)} so far`, text: `${hms(sec)}, ${hms(Math.min(...old) - sec)} quicker than before. Counted from the ${names} Kontur can see.`, weight: 0.97 }); break
  }
  if (w.distanceKm && per) {
    let longer: WorkoutFacts | undefined; for (let i = all.length - 1; i >= 0; i--) if ((all[i].distanceKm ?? 0) >= w.distanceKm) { longer = all[i]; break }
    const weeks = Math.floor((w.start - (longer?.start ?? all[0]?.start ?? w.start)) / (7 * 86_400_000))
    if (weeks >= 3 && all.length > 4) add({ id: 'long', tone: 'good', title: longer ? `Your longest ${noun(w, false)} in ${weeks} weeks` : `Your longest ${noun(w, false)} so far`, text: `${w.distanceKm.toFixed(1)} km. Your usual distance is ${(median(nums(prev.map(q => q.distanceKm))) ?? 0).toFixed(1)} km.`, weight: 0.8 })
  }
  const full = w.splits.filter(s => s.km > 0.9)
  if (foot && full.length >= 4) { const i = full.reduce((m, s, j) => (s.sec < full[m].sec ? j : m), 0), o = full.reduce((m, s, j) => (s.sec > full[m].sec ? j : m), 0); if (full[o].sec - full[i].sec > 12) add({ id: 'splits', tone: 'info', title: `Kilometre ${i + 1} was your quickest`, text: `${mmss(full[i].sec / full[i].km)} there${full[i].up !== null && full[i].up! < -4 ? `, with ${-full[i].up!} m downhill` : ''}. The slowest was kilometre ${o + 1} with ${mmss(full[o].sec / full[o].km)}${full[o].up !== null && full[o].up! > 4 ? `, ${full[o].up} m uphill` : ''}.`, weight: 0.44 }) }

  // How quickly the heart calmed down
  if (w.drop !== null && w.drop >= 5) {
    const m = median(nums(prev.map(q => q.drop))), d = m === null ? 0 : w.drop - m, enough = nums(prev.map(q => q.drop)).length >= 4
    add({ id: 'drop', tone: enough && d >= 4 ? 'good' : 'info', title: `Heart rate fell by ${w.drop} bpm within a minute of stopping`, text: !enough ? 'A quick fall usually goes with good fitness. Kontur compares it once it has seen a few more sessions.' : Math.abs(d) < 3 ? `That is your usual. The middle of your last ${names} is ${Math.round(m!)} bpm.` : `Usually it is ${Math.round(m!)} bpm after your ${names}.`, weight: enough && Math.abs(d) >= 4 ? 0.58 : 0.4 })
  }

  // Its place in the day, and the night after
  if (w.load && day.load && day.load > 0) { const s = (l: number) => Math.round(strainFromLoad(l)), p = Math.min(100, Math.round((w.load / day.load) * 100)), al = median(nums(prev.map(q => q.load))); add({ id: 'share', tone: 'info', title: `This session came to a strain of ${s(w.load)}%`, text: `${p}% of what your heart did that day.${al === null ? '' : ` Your ${names} usually come to ${s(al)}%.`}`, weight: 0.34 + (al ? Math.min(0.25, Math.abs(pct(w.load, al)) / 160) : 0) }) }
  const next = days[days.indexOf(day) + 1]
  if (next?.recovery != null) { const h = next.hrv !== null && next.base.hrv ? pct(next.hrv, next.base.hrv.mean) : null; add({ id: 'after', tone: next.recovery >= 65 ? 'good' : next.recovery < 45 ? 'watch' : 'info', title: `The next morning your recovery was ${next.recovery}`, text: h === null ? `Your average is ${Math.round(mean(nums(days.slice(-30).map(METRICS.recovery.get))) ?? 0)}.` : `HRV was ${Math.abs(h) < 3 ? 'at' : `${Math.abs(h).toFixed(0)}% ${h > 0 ? 'above' : 'below'}`} your average.`, weight: 0.52 }) }
  return out.sort((a, b) => b.weight - a.weight)
}
/** Best efforts across everything on record, for the sports that have them */
export function bestEfforts(days: Day[], kind: 'run' | 'ride') {
  const top = new Map<string, { sec: number; day: Day; i: number }>()
  for (const day of days) day.workouts.forEach((w, i) => { if (kind === 'run' ? isRun(w.type) : isRide(w.type)) for (const [km, sec] of Object.entries(w.best ?? {})) { const t = top.get(km); if (!t || sec < t.sec) top.set(km, { sec, day, i }) } })
  return [...top.entries()].map(([km, r]) => ({ km, ...r })).sort((a, b) => +a.km - +b.km)
}
