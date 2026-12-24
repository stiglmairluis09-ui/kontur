/**
 * Stress, 0 to 100, every five minutes. No health store holds a stress measurement, so this is an estimate
 * from heart rate and heart-rate variability, each set against what is usual for you.
 *
 *  - Awake, your usual heart rate while sitting still reads as 30. Around five beats more are medium,
 *    around twenty more are high.
 *  - Steps explain a part of the heart rate. That part does not count.
 *  - Asleep, your usual resting heart rate and HRV read as 11, so a restless night shows.
 *  - During training and for 12 minutes after it the rating pauses.
 */
import { between, clamp, HOUR, mean, median, MIN, nearest, nums } from './stats'
import type { DayRecords, SleepSession, StressBin, StressFacts, StressKind, StressRef } from './types'

export const STRESS_BIN = 5 * MIN, COOLDOWN = 12 * MIN
/** Where medium and high begin */
export const STRESS_AT = [40, 70]
export const kindOf = (s: number): 'low' | 'medium' | 'high' => (s < STRESS_AT[0] ? 'low' : s < STRESS_AT[1] ? 'medium' : 'high')

const logit = (p: number) => Math.log(p / (1 - p)), AWAKE = logit(0.3), ASLEEP = logit(0.11)
/** Rise of heart rate that a step a minute explains, as a share of heart-rate reserve */
const WALK = 0.0021

interface Raw { t: number; hr: number | null; hrv: number | null; near: number; asleep: boolean; paused: boolean; pace: number }
const longest = (l: SleepSession[]) => l.reduce<SleepSession | null>((a, b) => (!a || b.end - b.start > a.end - a.start ? b : a), null)

/** The readings in steps of five minutes, from the beginning of the night to `until` */
function rawBins(r: DayRecords, maxHr: number, until: number): Raw[] {
  const out: Raw[] = [], end = Math.min(until, r.dayEnd), night = longest(r.sleep), steps = new Map<number, number>(), at = (t: number) => Math.floor((t - r.dayStart) / STRESS_BIN)
  for (const s of r.steps) { const a = at(s.start), b = Math.max(a, at(s.end - 1)); for (let k = a; k <= b; k++) steps.set(k, (steps.get(k) ?? 0) + s.v / (b - a + 1)) }
  // A reading from the night says nothing about the morning after it, and the other way round
  const sleeping = (t: number) => r.sleep.some(s => t >= s.start && t < s.end), byNight = r.hrv.filter(q => sleeping(q.t)), byDay = r.hrv.filter(q => !sleeping(q.t))
  let quiet = 0
  for (let k = Math.min(0, night ? at(night.start) : 0), t = r.dayStart + k * STRESS_BIN; t < end; k++, t += STRESS_BIN) {
    const mid = t + STRESS_BIN / 2, pace = (steps.get(k) ?? 0) / 5
    // Some watches measure only every five to seven minutes at rest, so the closest reading may sit just outside
    const hr = mean(between(r.hr, t, t + STRESS_BIN).map(x => x.v)) ?? nearest(r.hr, mid, 7 * MIN)?.v ?? null, asleep = sleeping(mid), v = nearest(asleep ? byNight : byDay, mid, 45 * MIN)
    // Also a session that nobody recorded: at this pulse it is exercise and not worry
    if (hr !== null && !asleep && (hr >= maxHr * 0.7 || (hr >= maxHr * 0.6 && pace >= 60))) quiet = t + STRESS_BIN + COOLDOWN
    const paused = !asleep && (t < quiet || r.workouts.some(w => t + STRESS_BIN > w.start && t < w.end + COOLDOWN))
    out.push({ t, hr, hrv: v?.v ?? null, near: v ? 1 - Math.abs(v.t - mid) / (45 * MIN) : 0, asleep, paused, pace })
  }
  return out
}
/** Your heart rate while awake and still, the middle of the day's readings. Without a recorded night the hours before eight could be sleep. */
const stillOf = (raw: Raw[]) => { const night = raw.some(b => b.asleep), v = nums(raw.filter(b => !b.asleep && !b.paused && b.pace < 12 && (night || new Date(b.t).getHours() >= 8)).map(b => b.hr)); return v.length >= 12 ? median(v) : null }

function rate(raw: Raw[], ref: StressRef, night: number | null): StressBin[] {
  const span = ref.maxHr - ref.rest, usual = clamp((ref.still - ref.rest) / span, 0.05, 0.28); let before = 0
  const out = raw.map((b): StressBin => {
    const walk = WALK * Math.min(140, b.pace), moved = Math.max(walk, before / 2); before = walk
    const o = { t: b.t, hr: b.hr, hrv: b.hrv && b.near > 0.5 ? b.hrv : null, asleep: b.asleep }
    if (b.hr === null) return { ...o, score: null, kind: 'none' }
    if (b.paused) return { ...o, score: null, kind: 'active' }
    const x = (b.hr - ref.rest) / span, hrv = b.hrv ?? (b.asleep ? night : null), base = b.asleep ? ASLEEP : AWAKE
    const heart = b.asleep ? base + 12 * x : base + 11.5 * (x - moved - usual)
    // By day HRV is lower than at night, also without stress
    const w = hrv === null || !ref.hrv ? 0 : b.asleep ? 0.4 : 0.4 * b.near, vary = w ? base - 2.6 * clamp(Math.log(hrv! / (ref.hrv! * (b.asleep ? 1 : 0.8))), -1.2, 1) : 0
    const score = 100 / (1 + Math.exp(-(heart * (1 - w) + vary * w)))
    return { ...o, score, kind: kindOf(score) }
  })
  // Single spikes go, and neighbours are averaged a little. Night and day are not mixed.
  const smooth = (l: StressBin[], f: (a: number | null, b: number, c: number | null) => number) => l.map((b, i): StressBin => {
    if (b.score === null) return b
    const side = (q: StressBin | undefined) => (q && q.asleep === b.asleep ? q.score : null), s = f(side(l[i - 1]), b.score, side(l[i + 1])); return { ...b, score: s, kind: kindOf(s) }
  })
  return smooth(smooth(out, (a, b, c) => median(nums([a, b, c]))!), (a, b, c) => ((a ?? b) + 2 * b + (c ?? b)) / 4)
}
const nightHrv = (r: DayRecords) => { const s = longest(r.sleep); return r.nightly?.hrv ?? (s ? mean(between(r.hrv, s.start, s.end).map(x => x.v)) : null) }
/** The curve of a day. `ref` is stored with the day, so the curve always matches its numbers. */
export const stressBins = (r: DayRecords, ref: StressRef, until: number) => rate(rawBins(r, ref.maxHr, until), ref, nightHrv(r))

/** `usual`: your own values from the days before. Without any, the day is measured against itself. */
export function stressOf(r: DayRecords, usual: { rest: number; still: number | null; hrv: number | null; maxHr: number }, until: number): StressFacts | null {
  const raw = rawBins(r, usual.maxHr, until), still = stillOf(raw), ref: StressRef = { ...usual, still: usual.still ?? still ?? usual.rest + 0.13 * (usual.maxHr - usual.rest) }
  const bins = rate(raw, ref, nightHrv(r)), rated = bins.filter((b): b is StressBin & { score: number } => b.score !== null), day = rated.filter(b => !b.asleep), night = rated.filter(b => b.asleep)
  if (rated.length < 6) return null
  const per = STRESS_BIN / MIN, min = (k: StressKind) => day.filter(b => b.kind === k).length * per, hourly: number[][] = Array.from({ length: 24 }, () => [])
  for (const b of day) hourly[new Date(b.t).getHours()].push(b.score)
  const end = (f: (a: number, b: number) => boolean) => { const b = day.length ? day.reduce((p, q) => (f(q.score, p.score) ? q : p)) : null; return b && { t: b.t, score: b.score } }
  return {
    ref, still, current: rated[rated.length - 1].score, avg: day.length >= 6 ? mean(day.map(b => b.score)) : null, night: night.length >= 12 ? mean(night.map(b => b.score)) : null,
    low: end((a, b) => a < b), high: end((a, b) => a > b), lowMin: min('low'), mediumMin: min('medium'), highMin: min('high'), activeMin: bins.filter(b => b.kind === 'active').length * per,
    hourly: hourly.map(h => (h.length >= 3 ? mean(h) : null)),
  }
}

/**
 * Your usual heart rate while awake and still, for one day: from the three weeks before it. An import runs
 * backwards, so while fewer than five days before it are known, the closest days on both sides help out.
 */
export function usualStill(day: number, known: Map<number, number>): number | null {
  const near = [...known].map(([t, v]) => ({ d: (t - day) / (24 * HOUR), v })).filter(q => Math.abs(q.d) > 0.5 && Math.abs(q.d) < 45), before = near.filter(q => q.d < 0 && q.d > -21.5)
  return median((before.length >= 5 ? before : near.sort((a, b) => Math.abs(a.d) - Math.abs(b.d)).slice(0, 10)).map(q => q.v))
}

export interface Phase { start: number; end: number; kind: StressKind; asleep: boolean; score: number | null; label: string }
/** Groups the day into readable phases of at least 25 minutes. The night is one of them. */
export function stressPhases(bins: StressBin[], workouts: { start: number; end: number; type: string }[]): Phase[] {
  const p: Phase[] = [], same = (a: Phase, b: { kind: StressKind; asleep: boolean }) => a.asleep === b.asleep && (a.asleep || a.kind === b.kind)
  for (const b of bins) {
    if (b.kind === 'none') continue
    const l = p[p.length - 1]
    if (l && same(l, b) && b.t - l.end < STRESS_BIN) l.end = b.t + STRESS_BIN; else p.push({ start: b.t, end: b.t + STRESS_BIN, kind: b.kind, asleep: b.asleep, score: null, label: '' })
  }
  const out: Phase[] = []
  for (const x of p.filter(q => q.end - q.start >= 25 * MIN)) { const l = out[out.length - 1]; if (l && same(l, x) && x.start - l.end <= HOUR / 2) l.end = x.end; else out.push({ ...x }) }
  const names: Record<StressKind, string> = { low: 'Low stress', medium: 'Medium stress', high: 'High stress', active: 'Exercise', none: '' }
  return out.map(x => {
    const w = x.kind === 'active' ? workouts.find(q => q.start < x.end && q.end > x.start) : undefined, score = mean(nums(bins.filter(b => b.t >= x.start && b.t < x.end).map(b => b.score)))
    return { ...x, kind: x.asleep && score !== null ? kindOf(score) : x.kind, score, label: x.asleep ? 'Asleep' : w ? w.type : names[x.kind] }
  })
}
