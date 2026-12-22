/**
 * Demo source. Produces raw records in the same shape Health Connect delivers, so the
 * whole pipeline runs for real. The UI marks everything from here as sample data. The routes follow
 * real paths (OpenStreetMap), but nobody ran them.
 */
import { addDays, clamp, dateKey, dayStartOf, HOUR, lerp, makeTrack, mean, MIN, nums, RECORD_TYPES, summarizeDay, valueAt, type DayFacts, type DayRecords, type HealthSource, type Interval, type JournalDay, type RecordType, type Ref, type Sample, type SourceStatus, type Stage, type StageSpan, type Track, type Workout } from '@core'
import { WAYS } from './pack'

export type Scenario = 'typical' | 'short-night' | 'stressful' | 'hard-day' | 'rest-day'
const DAYS = 372, MAX_HR = 188
const WATCH = 'Sample watch', PHONE = 'Sample phone', SCALE = 'Sample scale'

const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.283185 * r())
const bump = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2))

interface Plan {
  start: number; seed: number
  bed: number; period: number; latency: number; broken: number; deep: number; rem: number
  hrv: number; rhr: number; rr: number; temp: number; spo2: number
  stress: number; surge?: number; steps: number; workouts: Session[]
  tags: string[]; feel: number | null; logged: boolean
}
interface Session { type: string; at: number; min: number; effort: number; way?: number; back?: boolean }
/** Sends a run or ride along the way that suits its length, and lets the way decide how long it takes. */
function onWay(w: Session, r: () => number, fit: number): Session {
  if (!/Run|Ride|Walk/.test(w.type)) return w
  const ride = w.type === 'Ride', perKm = ride ? 2.62 - 0.12 * fit - (w.effort - 0.62) : w.type === 'Walk' ? 11.4 : 6.5 - 0.5 * fit - (w.effort - 0.72) * 2.4, want = w.min / perKm
  const L = WAYS.map((q, i) => ({ i, km: q.m / 1000, off: Math.abs(q.m / 1000 - want) })).filter(q => WAYS[q.i].ride === ride).sort((a, b) => a.off - b.off), pick = w.way ?? (L[1] && L[1].off < want * 0.2 && r() < 0.45 ? L[1].i : L[0].i)
  return { ...w, way: pick, back: w.back ?? r() < 0.4, min: Math.round((WAYS[pick].m / 1000) * perKm * (w.way === undefined ? 1 + (r() - 0.5) * 0.05 : 1) * 60) / 60 }
}
const HABITS: [string, number, number][] = [['alcohol', 0.1, 0.5], ['late-meal', 0.16, 0.34], ['caffeine', 0.3, 0.16], ['screen', 0.34, 0.3], ['reading', 0.24, 0.2], ['stretching', 0.3, 0.2], ['meditation', 0.17, 0.1], ['sauna', 0.03, 0.26]]

function plans(today: number, scenario: Scenario, hour = 16): Plan[] {
  const out: Plan[] = []; let ar = 0, tired = 0, arS = 0
  for (let i = 0; i < DAYS; i++) {
    const start = addDays(today, i - DAYS + 1), dow = new Date(start).getDay(), seed = Math.round(start / 86_400_000) * 7919 + 13, r = rng(seed)
    const left = DAYS - 1 - i, prog = i / DAYS
    const ill = left >= 71 && left <= 76, away = left >= 148 && left <= 160
    const build = left < 45 ? lerp(1.3, 1, left / 45) : 1
    const weekend = dow === 0 || dow === 6
    const work: Plan['workouts'] = []
    if (!ill) {
      if (dow === 1 && r() < 0.8) work.push({ type: 'Strength', at: 18.2, min: 46, effort: 0.5 })
      if (dow === 3 && r() < 0.9) work.push({ type: 'Run', at: 18, min: 36 * build, effort: 0.72 })
      if (dow === 4 && r() < 0.6) work.push({ type: 'Strength', at: 18.4, min: 42, effort: 0.5 })
      if (dow === 5 && r() < 0.35) work.push({ type: 'Ride', at: 17.2, min: 50 * build, effort: 0.62 })
      if (dow === 6 && r() < 0.9) work.push({ type: 'Run', at: 10.3, min: 58 * build, effort: 0.7 })
      if (dow === 0) { if (r() < 0.5) work.push({ type: 'Yoga', at: 10.6, min: 40, effort: 0.22 }); else if (i % 3 === 0) work.push({ type: 'Walk', at: 14.4, min: 52, effort: 0.3 }) }
      if (dow === 2 && r() < 0.7) work.push({ type: 'Run', at: 12.35, min: 30 * build, effort: 0.76 })
    }
    const habit = rng(seed ^ 0x2f1b), had = (t: string) => Number(!!out[i - 1]?.tags.includes(t)), tags = HABITS.filter(([, a, b]) => habit() < (dow === 5 || dow === 6 ? b : a)).map(h => h[0]); if (ill) tags.push('ill')
    const drift = 1 / (1 + Math.exp(-(prog - 0.86) * 13)), course = rng(seed ^ 0x77a1), sessions = work.map(w => onWay(w, course, drift))
    arS = arS * 0.55 + gauss(r) * 0.12
    const stress = clamp((weekend ? 0.3 : 0.5) + arS - (away ? 0.22 : 0) + (left < 24 && !weekend ? 0.06 : 0), 0.08, 0.95)
    const prev = out[i - 1]
    const load = prev ? prev.workouts.reduce((a, w) => a + w.min * w.effort ** 2 / 20, 0) : 0
    tired = tired * 0.45 + load
    ar = ar * 0.5 + gauss(r) * 0.045
    const bed = (weekend && dow === 6 ? 24.3 : dow === 0 ? 24.4 : 23.2) + gauss(r) * 0.38 + (left < 40 && left > 8 ? 0.25 : 0) - 24 + (away ? 0.4 : 0)
    const period = 7.95 + (weekend || away ? 0.65 : 0) - Math.max(0, bed + 0.5) * 0.45 + gauss(r) * 0.42
    const season = Math.sin(prog * 9.5) * 0.03
    const hrv = lerp(53, 65, drift) * Math.exp(ar + season - 0.055 * (tired - 1) + 0.045 * (period - 7.6) - 0.1 * ((prev?.stress ?? 0.4) - 0.4) - (ill ? 0.4 : 0) + (left < 15 ? 0.075 : 0) - 0.15 * had('alcohol') - 0.05 * had('late-meal') + 0.04 * had('meditation') + 0.04 * had('sauna'))
    const rhr = lerp(57.4, 51.6, drift) + 0.85 * (tired - 1) - 14 * ar + (ill ? 7 : 0) + gauss(r) * 0.7 + 3 * had('alcohol') + 1.2 * had('late-meal')
    out.push({
      start, seed, bed: bed * 60, period: period * 60, latency: clamp(9 + gauss(r) * 5 + ((prev?.stress ?? 0.4) - 0.4) * 22 + 7 * had('screen') + 5 * had('caffeine') - 3 * had('reading'), 2, 55), broken: clamp(0.35 + 0.3 * had('alcohol') + gauss(r) * 0.18 + ((prev?.stress ?? 0.4) - 0.4) * 1.1 + (ill ? 0.5 : 0), 0.05, 1.3),
      deep: clamp(1 + 0.1 * (tired - 1) + gauss(r) * 0.12, 0.55, 1.5), rem: clamp(1 + gauss(r) * 0.1 - 0.17 * had('alcohol'), 0.6, 1.4),
      hrv, rhr, rr: 14.3 + gauss(r) * 0.22 + (ill ? 1.6 : 0), temp: gauss(r) * 0.2 + (ill ? 1.1 : 0), spo2: 96.6 + gauss(r) * 0.4 - (ill ? 1 : 0),
      stress, steps: clamp(1 + gauss(r) * 0.25 + (weekend ? 0.15 : 0), 0.3, 2), workouts: sessions, tags, feel: Math.round(clamp(3.3 + ar * 9 - 0.5 * had('alcohol') - (ill ? 1.6 : 0) + habit() - 0.5, 1, 5)), logged: left < 150 && habit() < 0.86,
    })
  }
  // The visible day is composed so each scenario is recognisable
  const t = out[DAYS - 1], y = out[DAYS - 2]
  Object.assign(t, { bed: -46, period: 470, latency: 11, broken: 0.62, deep: 1.12, rem: 0.9, hrv: 66, rhr: 52.1, rr: 14.2, temp: 0.1, spo2: 97, stress: 0.52, steps: 0.85, workouts: [{ type: 'Run', at: 12.3, min: 45, effort: 0.76, way: 0, back: false }], tags: [], feel: null, logged: false })
  y.workouts = [{ type: 'Strength', at: 18.2, min: 40, effort: 0.45 }]
  if (scenario === 'short-night') Object.assign(t, { bed: 48, period: 322, latency: 34, broken: 1.15, deep: 0.62, rem: 0.66, hrv: 44, rhr: 57.5, rr: 14.9, temp: 0.3, stress: 0.66, steps: 0.7, workouts: [] })
  if (scenario === 'stressful') Object.assign(t, { surge: hour, period: 440, latency: 26, broken: 0.8, hrv: 54, rhr: 54, stress: 1.05, steps: 0.6, workouts: [] })
  if (scenario === 'hard-day') Object.assign(t, { hrv: 61, rhr: 52.4, stress: 0.42, steps: 1.7, workouts: [{ type: 'Run', at: 9.7, min: 82, effort: 0.79, way: 5, back: true }] })
  if (scenario === 'rest-day') Object.assign(t, { bed: -80, period: 545, latency: 8, broken: 0.2, deep: 1.25, hrv: 76, rhr: 49.4, stress: 0.14, steps: 0.55, workouts: [] })
  t.workouts = t.workouts.map(w => onWay(w, () => 0.5, 1))
  return out
}

function night(p: Plan, r: () => number): StageSpan[] {
  const s: [Stage, number][] = [['awake', p.latency]]
  const total = p.period - p.latency
  const deep = [46, 32, 17, 6, 0, 0], rem = [9, 20, 29, 35, 36, 30]; let used = 0
  for (let c = 0; c < 7 && used < total - 12; c++) {
    const len = Math.min(total - used, 90 + gauss(r) * 8)
    const d = Math.max(0, deep[c] ?? 0) * p.deep * (0.85 + r() * 0.3), m = (rem[c] ?? 28) * p.rem * (0.85 + r() * 0.3)
    const light = Math.max(14, len - d - m), a = light * (0.28 + r() * 0.16)
    const part: [Stage, number][] = [['light', a]]
    if (d > 7) { if (d > 26 && r() < 0.65) part.push(['deep', d * 0.55], ['light', 3 + r() * 4], ['deep', d * 0.45]); else part.push(['deep', d]) }
    part.push(['light', light - a])
    if (r() < 0.5 + p.broken * 0.4) part.push(['awake', 1.5 + r() * 5 * (0.4 + p.broken)])
    if (m > 18 && r() < 0.55) part.push(['rem', m * 0.6], ['light', 3 + r() * 4], ['rem', m * 0.4]); else part.push(['rem', m])
    if (r() < 0.35 + p.broken * 0.4) part.push(['awake', 2 + r() * 9 * p.broken])
    for (const q of part) { if (used >= total) break; const v = Math.min(q[1], total - used); s.push([q[0], v]); used += v }
  }
  s.push(['awake', 3 + r() * 3])
  let t = p.start + Math.round(p.bed) * MIN; const out: StageSpan[] = []
  for (const [stage, m] of s) {
    const e = t + Math.max(1, Math.round(m)) * MIN, l = out[out.length - 1]
    if (l?.stage === stage) l.end = e; else out.push({ start: t, end: e, stage })
    t = e
  }
  return out
}

/** Where the person is at every four seconds of a session: slower uphill, a little quicker towards the end. */
interface Motion { s: number; e: number; m: Float64Array; alt: Float64Array; grade: Float64Array; point: (i: number) => [number, number] }
function motion(w: Session, s: number, r: () => number): Motion {
  const way = WAYS[w.way!], n = Math.max(2, Math.floor((w.min * 60) / 4) + 1), e = s + (n - 1) * 4000, N = Math.round(way.m / 20), dist = way.d, x = (m: number) => (w.back ? way.m - m : m), alt = (m: number) => valueAt(dist, way.alt, x(m)), ph = r() * 6
  const cost: number[] = [0]
  for (let i = 1; i <= N; i++) { const m = (i / N) * way.m, g = (alt(Math.min(way.m, m + 45)) - alt(Math.max(0, m - 45))) / 90, f = clamp(1 + g * (w.type === 'Ride' ? 7 : 3.4), 0.72, 1.9) * (1 + 0.035 * Math.sin((m / way.m) * 21 + ph) + 0.02 * Math.sin((m / way.m) * 47 + ph) - 0.05 * clamp((m / way.m - 0.8) * 5)); cost.push(cost[i - 1] + f) }
  const m = new Float64Array(n), al = new Float64Array(n), grade = new Float64Array(n), idx = cost.map((_, i) => (i / N) * way.m)
  for (let i = 0; i < n; i++) { m[i] = valueAt(cost, idx, (i / (n - 1)) * cost[N]); al[i] = alt(m[i]); grade[i] = (alt(Math.min(way.m, m[i] + 45)) - alt(Math.max(0, m[i] - 45))) / 90 }
  let jx = 0, jy = 0
  return { s, e, m, alt: al, grade, point: i => { jx = jx * 0.93 + gauss(r) * 0.6; jy = jy * 0.93 + gauss(r) * 0.6; return [valueAt(dist, way.lat, x(m[i])) + jy / 111_195, valueAt(dist, way.lon, x(m[i])) + jx / 71_500] } }
}
const along = (q: Motion, t: number) => { const i = clamp((t - q.s) / 4000, 0, q.m.length - 1), a = Math.floor(i); return q.m[a] + ((q.m[Math.min(a + 1, q.m.length - 1)] - q.m[a]) * (i - a)) }

function records(p: Plan, now: number): { rec: DayRecords; tracks: Record<string, Track | null> } {
  const r = rng(p.seed ^ 0x5bd1), dayEnd = addDays(p.start, 1), end = Math.min(now, dayEnd)
  const stages = night(p, r), sStart = stages[0].start, sEnd = stages[stages.length - 1].end
  const hr: Sample[] = [], hrv: Sample[] = [], rr: Sample[] = [], spo2: Sample[] = [], steps: Interval[] = [], dist: Interval[] = [], kcal: Interval[] = [], total: Interval[] = []
  let n = 0, k = 0, level = p.rhr + 11
  // Night, one reading a minute
  for (let t = sStart; t < sEnd; t += MIN) {
    while (stages[k].end <= t) k++
    const st = stages[k].stage, x = (t - sStart) / (sEnd - sStart)
    const settle = 9 * Math.exp(-x * 4.6) + 2.4 * Math.max(0, x - 0.82) * 5
    const goal = p.rhr + settle + (st === 'deep' ? -0.8 : st === 'rem' ? 4.6 : st === 'awake' ? 10 : 1.4)
    level += (goal - level) * (st === 'awake' ? 0.35 : 0.16)
    n = n * 0.62 + gauss(r) * (st === 'rem' ? 1.25 : st === 'deep' ? 0.35 : 0.7)
    hr.push({ t, v: Math.round(level + n) })
    const m = Math.round((t - sStart) / MIN)
    if (m % 5 === 2 && st !== 'awake') {
      hrv.push({ t, v: Math.round(p.hrv * (st === 'deep' ? 1.13 : st === 'rem' ? 0.87 : 0.99) * (0.93 + 0.14 * x) * Math.exp(gauss(r) * 0.08)) })
      rr.push({ t, v: Math.round((p.rr + (st === 'rem' ? 0.7 : st === 'deep' ? -0.35 : 0) + gauss(r) * 0.25) * 10) / 10 })
    }
    if (m % 10 === 4) spo2.push({ t, v: Math.round((p.spo2 + gauss(r) * 0.6) * 10) / 10 })
  }
  // Day
  const wk = p.workouts.map(w => { const s = p.start + Math.round(w.at * 60) * MIN; return { ...w, s, e: s + w.min * MIN, go: w.way === undefined ? null : motion(w, s, rng(p.seed ^ 0x51f3)) } })
  const weekend = [0, 6].includes(new Date(p.start).getDay())
  const jig = Array.from({ length: 6 }, () => gauss(r)), walks = Array.from({ length: 5 }, () => ({ at: 9 + r() * 12, len: 4 + r() * 9 }))
  if (!weekend) walks.push({ at: 8.15 + jig[0] * 0.1, len: 15 }, { at: 12.05, len: 7 }, { at: 17.55 + jig[1] * 0.15, len: 16 }); else walks.push({ at: 14.5 + jig[2] * 0.6, len: 38 })
  const stressAt = (h: number) => clamp(p.stress * (0.42 * bump(h, 9.6 + jig[0] * 0.3, 0.9) + 0.6 * bump(h, 11.3 + jig[1] * 0.25, 0.55) + 0.98 * bump(h, 15.1 + jig[2] * 0.4, 1.35) + 0.4 * bump(h, 17.1, 0.6) + 0.18 * bump(h, 20.4, 1.2)) + (p.surge ? 0.62 * bump(h, p.surge, 1) : 0) + 0.05 + 0.05 * Math.sin(h * 2.1 + jig[3]), 0, 1)
  let post = 0, ended = 0; n = 0
  for (let t = sEnd; t < end; t += MIN) {
    const h = (t - p.start) / HOUR, w = wk.find(q => t >= q.s && t < q.e), walk = walks.some(q => h >= q.at && h < q.at + q.len / 60) && !w
    const st = stressAt(h), calm = p.rhr + 7.5 + 4 * bump(h, 14, 5) + st * 27 + (walk ? 24 : 0)
    // Watches measure every few seconds during a session and for three minutes after it, otherwise once a minute
    const dense = !!w || t - ended < 3 * MIN
    for (let q = 0; q < (dense ? 6 : 1); q++) {
      const at = t + q * 10_000; if (at >= end) break
      const on = w && at < w.e ? w : undefined; let goal = calm + post
      if (on) {
        const x = (at - on.s) / (on.e - on.s), up = Math.min(1, ((at - on.s) / MIN) / (on.type === 'Run' ? 2.2 : 5)), res = MAX_HR - p.rhr, g = on.go ? on.go.grade[Math.min(on.go.grade.length - 1, Math.floor((at - on.s) / 4000))] : 0
        const wave = on.type === 'Strength' ? 0.13 * Math.sin((at / MIN) * 2.1) : on.type === 'Run' ? 0.025 * Math.sin(x * 24) + 0.075 * x + clamp(g * 1.5, -0.09, 0.13) : on.type === 'Ride' ? 0.03 * Math.sin(x * 14) + clamp(g * 3, -0.18, 0.2) : 0.05 * Math.sin(x * 14)
        goal = p.rhr + res * (on.effort * (0.6 + 0.4 * up) + wave * up); post = 24 * on.effort; ended = on.e
      } else if (!q) post *= 0.955
      level += (goal - level) * (dense ? (on ? 0.14 : 0.075) : 0.24)
      n = n * (dense ? 0.86 : 0.6) + gauss(r) * (dense ? 0.55 : 1.6)
      hr.push({ t: at, v: Math.round(level + n) })
    }
    const m = Math.round((t - p.start) / MIN)
    if (m % 5 === 0) {
      const to = Math.min(t + 5 * MIN, end), s0 = wk.find(q => q.s < to && q.e > t), part = s0 ? (Math.min(to, s0.e) - Math.max(t, s0.s)) / MIN : 0, km = s0?.go ? (along(s0.go, to) - along(s0.go, t)) / 1000 : 0
      const idle = walk ? 104 : r() < 0.18 ? 14 : 0, c = Math.round(idle * (5 - part) * p.steps * (0.92 + r() * 0.16) + (s0?.type === 'Run' ? 166 : s0?.type === 'Walk' ? 112 : s0 && s0.type !== 'Ride' ? 6 : 0) * part * (0.985 + r() * 0.03))
      if (c) steps.push({ start: t, end: to, v: c })
      const far = km + idle * (5 - part) * p.steps * 0.00074; if (far) dist.push({ start: t, end: to, v: far })
      const burn = Math.max(0, (level - p.rhr - 20) * 0.088) * 5
      if (burn > 0.5) kcal.push({ start: t, end: to, v: burn })
      total.push({ start: t, end: to, v: burn + 5 * 1.22 })
    }
    if (m % 25 === 10 && !w && !walk) hrv.push({ t, v: Math.round(p.hrv * 0.78 * Math.exp(-0.85 * (st - 0.18) + gauss(r) * 0.1)) })
  }
  total.unshift({ start: p.start, end: sEnd, v: ((sEnd - p.start) / MIN) * 1.05 })
  const workouts: Workout[] = wk.filter(w => w.s < end).map((w, i) => { const e = Math.min(w.e, end); return { id: `${dateKey(p.start)}-${i}`, type: w.type, start: w.s, end: e, source: WATCH, kcal: Math.round(kcal.filter(q => q.start >= w.s && q.start < e).reduce((a, q) => a + q.v, 0)), distanceKm: w.go ? along(w.go, e) / 1000 : null, ...(w.go ? { route: 'yes' as const } : {}) } })
  const tracks: Record<string, Track | null> = {}
  wk.forEach((w, i) => { if (!w.go || w.s >= end) return; const g = w.go; tracks[`${dateKey(p.start)}-${i}`] = makeTrack(Array.from(g.m, (_, j) => { const [lat, lon] = g.point(j); return { t: w.s + j * 4000, lat, lon, alt: g.alt[j] } }).filter(q => q.t <= end), w.s, Math.min(w.e, end)) })
  const dow = new Date(p.start).getDay()
  const src = Object.fromEntries(RECORD_TYPES.map(k => [k, k === 'Weight' || k === 'BloodPressure' ? SCALE : k === 'Steps' || k === 'Distance' ? PHONE : WATCH])) as DayRecords['sources']
  const rec: DayRecords = {
    date: dateKey(p.start), dayStart: p.start, dayEnd, hr, hrv, rr, steps, distanceKm: dist, activeKcal: kcal, totalKcal: total, workouts, spo2, bodyTemp: [],
    rhr: [{ t: sEnd, v: Math.round(p.rhr) }], skinTempDelta: [{ t: sEnd, v: Math.round(p.temp * 10) / 10 }],
    sleep: [{ id: dateKey(p.start), start: sStart, end: sEnd, stages, source: WATCH }],
    bloodPressure: dow === 0 ? [{ t: sEnd + HOUR, systolic: 118 + Math.round(gauss(r) * 4), diastolic: 74 + Math.round(gauss(r) * 3) }] : [],
    weight: dow % 2 ? [{ t: sEnd + 20 * MIN, v: Math.round((74.6 + gauss(r) * 0.4) * 10) / 10 }] : [], sources: src,
  }
  return { rec, tracks }
}

/** Removes everything a person did not share, exactly as Health Connect would. */
export function withhold(r: DayRecords, on: (t: RecordType) => boolean): DayRecords {
  return {
    ...r, sleep: on('SleepSession') ? r.sleep : [], hr: on('HeartRate') ? r.hr : [], hrv: on('HeartRateVariabilityRmssd') ? r.hrv : [], rr: on('RespiratoryRate') ? r.rr : [],
    rhr: on('RestingHeartRate') ? r.rhr : [], steps: on('Steps') ? r.steps : [], distanceKm: on('Distance') ? r.distanceKm : [], activeKcal: on('ActiveCaloriesBurned') ? r.activeKcal : [],
    totalKcal: on('TotalCaloriesBurned') ? r.totalKcal : [], workouts: on('ExerciseSession') ? r.workouts : [], spo2: on('OxygenSaturation') ? r.spo2 : [], bodyTemp: on('BodyTemperature') ? r.bodyTemp : [],
    skinTempDelta: on('SkinTemperature') ? r.skinTempDelta : [], bloodPressure: on('BloodPressure') ? r.bloodPressure : [], weight: on('Weight') ? r.weight : [],
  }
}

/** Night owls would otherwise open the demo on an empty day. */
export function demoClock(real: number) {
  const h = new Date(real).getHours() + new Date(real).getMinutes() / 60, d = dayStartOf(real)
  return h < 7 ? addDays(d, -1) + 22.2 * HOUR : Math.max(real, d + 9.5 * HOUR)
}

export class DemoSource implements HealthSource {
  readonly kind = 'demo' as const
  private plans: Plan[] = []; private data: DayFacts[] = []; private subs = new Set<() => void>()
  private off = new Set<RecordType>(['BodyTemperature']); private lastSync = 0; private state: SourceStatus['sync'] = 'idle'
  private at: number; private timer: ReturnType<typeof setInterval> | undefined
  private notes = new Map<string, JournalDay>()
  scenario: Scenario = 'typical'
  constructor(private real: () => number = Date.now) { this.at = demoClock(real()) }
  now() { return this.at }
  private emit() { this.subs.forEach(f => f()) }
  subscribe(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f) } }
  dispose() { clearInterval(this.timer); this.subs.clear() }
  status(): SourceStatus {
    const src = (t: RecordType) => (t === 'Weight' || t === 'BloodPressure' ? SCALE : t === 'Steps' || t === 'Distance' ? PHONE : WATCH)
    return { kind: 'demo', available: 'yes', sync: this.state, lastSync: this.lastSync || null, error: null, history: true, background: true, types: RECORD_TYPES.map(type => ({ type, granted: !this.off.has(type), lastAt: this.off.has(type) ? null : this.lastSync, source: this.off.has(type) ? null : src(type) })) }
  }
  private ref(i: number): Ref { const a = this.plans.slice(Math.max(0, i - 21), i + 1); return { rhr: mean(a.map(p => p.rhr)), hrv: this.off.has('HeartRateVariabilityRmssd') ? null : mean(nums(a.map(p => p.hrv))), maxHr: MAX_HR } }
  private one(i: number) { const { rec, tracks } = records(this.plans[i], this.at); return summarizeDay(withhold(rec, t => !this.off.has(t)), this.ref(i), this.at, tracks) }
  private async build(onProgress?: (p: number) => void) {
    this.plans = plans(dayStartOf(this.at), this.scenario, (this.at - dayStartOf(this.at)) / HOUR)
    const out: DayFacts[] = []
    for (let i = 0; i < DAYS; i++) { out.push(this.one(i)); if (i % 24 === 23) { onProgress?.((i + 1) / DAYS); await new Promise(r => setTimeout(r)) } }
    this.data = out
  }
  async init(onProgress?: (p: number) => void) {
    await this.build(onProgress); this.lastSync = this.at
    this.timer = setInterval(() => void this.sync(), 60_000)
  }
  facts() { return this.data }
  async records(date: string) { const i = this.plans.findIndex(p => dateKey(p.start) === date); return i < 0 ? null : withhold(records(this.plans[i], this.at).rec, t => !this.off.has(t)) }
  async track(date: string, id: string) { const p = this.plans.find(q => dateKey(q.start) === date); return (p && records(p, this.at).tracks[id]) ?? null }
  async journal() { return [...this.plans.filter(p => p.logged && !this.notes.has(dateKey(p.start))).map((p): JournalDay => ({ date: dateKey(p.start), tags: p.tags, feel: p.feel })), ...this.notes.values()].sort((a, b) => a.date.localeCompare(b.date)) }
  async saveJournal(d: JournalDay) { this.notes.set(d.date, d) }
  async sync() {
    if (this.state === 'syncing') return
    this.state = 'syncing'; this.emit()
    await new Promise(r => setTimeout(r, 900))
    const next = demoClock(this.real())
    if (dayStartOf(next) !== dayStartOf(this.at)) { this.at = next; await this.build() } else { this.at = Math.max(next, this.at); this.data = [...this.data.slice(0, -1), this.one(DAYS - 1)] }
    this.lastSync = this.at; this.state = 'idle'; this.emit()
  }
  async setScenario(s: Scenario) {
    this.scenario = s; this.plans = plans(dayStartOf(this.at), s, (this.at - dayStartOf(this.at)) / HOUR)
    this.data = [...this.data.slice(0, -2), this.one(DAYS - 2), this.one(DAYS - 1)]; this.lastSync = this.at; this.emit()
  }
  async setGranted(types: RecordType[], granted: boolean) { for (const t of types) granted ? this.off.delete(t) : this.off.add(t); await this.build(); this.emit() }
  async requestPermissions(types: RecordType[]) { await this.setGranted(types, true) }
}
