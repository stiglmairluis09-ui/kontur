/**
 * Strain: how much your heart had to do, in per cent.
 *
 *  - Every minute counts by the heart-rate zone it was spent in. Zones are shares of your maximum heart
 *    rate, from 50, 60, 70, 80 and 90%. Each zone counts 1.7 times as much as the one below it.
 *  - Below the first zone everyday movement still counts a little. Sitting still counts nothing.
 *  - Training (active strain) and the rest of the day (passive strain) both count and are also kept apart.
 *  - The scale climbs ever more slowly and has no upper end. A hard session on an ordinary day comes to about 100%.
 */
import { clamp, mean, MIN, nums } from './stats'
import type { Day, DayFacts, Sample } from './types'

/** Where each zone begins, as a share of the maximum heart rate */
export const ZONES = [0.5, 0.6, 0.7, 0.8, 0.9]
export const zoneOf = (hr: number, max: number) => ZONES.filter(z => hr / max >= z - 1e-9).length
/** First and last heart rate of a zone in whole beats. The last zone is open at the top. */
export const zoneBpm = (i: number, max: number): [number, number | null] => { const at = (z: number) => Math.ceil(z * max - 1e-6); return [at(ZONES[i]), i < 4 ? at(ZONES[i + 1]) - 1 : null] }

/** Share of heart-rate reserve in use, 0 at rest, 1 at maximum */
export const reserve = (hr: number, rest: number, max: number) => clamp((hr - rest) / (max - rest), 0, 1.05)
/** What a minute at this heart rate adds to the load. The middle of zone 1 adds one. */
export function effort(hr: number, rest: number, max: number) {
  const p = Math.min(1.05, hr / max), from = (rest + 0.2 * (max - rest)) / max
  return clamp((p - from) / Math.max(0.5 - from, 0.05)) * 1.7 ** ((Math.max(p, 0.5) - 0.55) * 10)
}
export const strainFromLoad = (load: number) => 86 * Math.log(1 + Math.max(0, load) / 150)
export const loadFor = (strain: number) => 150 * (Math.exp(Math.max(0, strain) / 86) - 1)

/** Adds up over real sample spacing. Gaps over 10 minutes add nothing. `active` is the share inside sessions. */
export function loadOf(hr: Sample[], rest: number, max: number, sessions: { start: number; end: number }[] = []) {
  let load = 0, active = 0; const zones = [0, 0, 0, 0, 0]
  hr.forEach((h, i) => {
    const dt = ((hr[i + 1]?.t ?? h.t + MIN) - h.t) / MIN; if (dt > 10) return
    const e = effort(h.v, rest, max) * dt, z = zoneOf(h.v, max)
    load += e; if (z) zones[z - 1] += dt
    if (e && sessions.some(s => h.t >= s.start && h.t < s.end)) active += e
  })
  return { load, active, zones: zones.map(Math.round) }
}

/** Strain from training and from everything else, each on its own. Because the scale flattens, the two together come to less than their sum. */
export function strainParts(d: Pick<DayFacts, 'load' | 'workoutLoad'>) {
  if (d.load === null) return null
  const active = Math.min(d.load, d.workoutLoad ?? 0)
  return { active: Math.round(strainFromLoad(active)), passive: Math.round(strainFromLoad(d.load - active)) }
}

/**
 * Target strain: what you usually do, raised by a good recovery and lowered by a poor one. A run of hard
 * days lowers it a little more. `past` holds the strain of the days before, oldest first.
 */
export function targetOf(past: (number | null)[], recovery: number | null): [number, number] | null {
  if (recovery === null) return null
  let s = 55 * 1.5, w = 1.5
  past.slice(-14).reverse().forEach((v, i) => { if (v !== null) { const k = 0.93 ** i; s += v * k; w += k } })
  const usual = s / w, last = mean(nums(past.slice(-3))) ?? usual, r = clamp((recovery - 55) / 45, -1, 1)
  const mid = Math.max(35, usual) * (1 + r * (r > 0 ? 0.3 : 0.5)) - 0.2 * clamp(last - usual, -20, 40), half = clamp(mid * 0.22, 8, 16)
  return [Math.round(mid - half), Math.round(mid + half)]
}

export type Fit = 'below' | 'within' | 'above' | 'unknown'
export const strainFit = (d: Pick<Day, 'strain' | 'target'>): Fit => (d.strain === null || !d.target ? 'unknown' : d.strain < d.target[0] ? 'below' : d.strain > d.target[1] ? 'above' : 'within')
/** End of a scale that has to hold these values: 100, or further when a day went past it */
export const strainTop = (...v: (number | null | undefined)[]) => { const m = Math.max(...nums(v), 0); return m <= 100 ? 100 : Math.ceil((m + 4) / 10) * 10 }

/** Extra sleep after a hard day, in minutes */
export const sleepForStrain = (strain: number) => clamp((strain - 84) * 0.45, 0, 18)
