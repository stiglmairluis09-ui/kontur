/** Stress: against what is usual for you, without what movement explains, paused for training, and also at night */
import { beforeAll, describe, expect, it } from 'vitest'
import { addDays, COOLDOWN, emptyDay, kindOf, METRICS, MIN, scoreDays, STRESS_BIN, stressBins, stressPhases, summarizeDay, usualStill, type DayFacts, type DayRecords } from '../core/index'
import { DemoSource } from '../web/src/sample/demo'

const start = new Date(2026, 0, 5).getTime(), H = 60 * MIN, ref = { rest: 55, still: 74, hrv: 60, maxHr: 190 }
interface O { sleep?: number; hrv?: number | null; steps?: (h: number) => number; w?: [number, number][] }
/** Asleep from 23 to 7, one reading a minute until 23, as Google Health delivers it */
const day = (bpm: (h: number) => number, o: O = {}): DayRecords => ({
  ...emptyDay(start), rhr: [{ t: start, v: 55 }], sleep: [{ id: 's', start: start - H, end: start + 7 * H, stages: [], source: 'watch' }], nightly: { hrv: o.hrv === undefined ? 60 : o.hrv, rr: 14, spo2: 97 },
  hr: Array.from({ length: 24 * 60 }, (_, i) => { const h = -1 + i / 60; return { t: start + h * H, v: h < 7 ? o.sleep ?? 55 : bpm(h) } }),
  steps: o.steps ? Array.from({ length: 16 * 12 }, (_, i) => ({ start: start + 7 * H + i * 5 * MIN, end: start + 7 * H + (i + 1) * 5 * MIN, v: o.steps!(7 + i / 12) * 5 })).filter(s => s.v) : [],
  workouts: (o.w ?? []).map(([a, b], i) => ({ id: `w${i}`, type: 'Run', start: start + a * H, end: start + b * H, source: 'watch', kcal: null, distanceKm: null })),
})
const end = start + 24 * H, facts = (r: DayRecords, still: number | null = 74) => summarizeDay(r, { rhr: 55, hrv: 60, still, maxHr: 190 }, end).stress!
const at = (r: DayRecords, h: number) => stressBins(r, ref, end).find(b => b.t === start + h * H)!

describe('the level', () => {
  it('reads as low at your usual heart rate, medium above it and high far above it', () => {
    expect(facts(day(() => 74)).avg).toBeCloseTo(30, 0); expect(facts(day(() => 82)).avg).toBeGreaterThanOrEqual(40); expect(facts(day(() => 82)).avg).toBeLessThan(70); expect(facts(day(() => 96)).avg).toBeGreaterThan(70); expect(facts(day(() => 60)).avg).toBeLessThan(15)
    expect([0, 39.9, 40, 69.9, 70, 100].map(kindOf)).toEqual(['low', 'low', 'medium', 'medium', 'high', 'high'])
  })
  it('means the same for people with a slow and a fast heart', () => {
    const f = (rest: number, still: number) => summarizeDay({ ...day(() => still), rhr: [{ t: start, v: rest }] }, { rhr: rest, hrv: 60, still, maxHr: 190 }, end).stress!.avg!; expect(f(44, 56)).toBeCloseTo(f(75, 93), 0)
  })
  it('stays between 0 and 100 for any heart rate', () => { for (const v of [30, 45, 120, 131]) for (const b of stressBins(day(() => v), ref, end)) if (b.score !== null) { expect(b.score).toBeGreaterThan(0); expect(b.score).toBeLessThan(100) } })
  it('listens to HRV during the day when there is some', () => {
    const r = day(() => 74), h = (v: number) => ({ ...r, hrv: Array.from({ length: 30 }, (_, i) => ({ t: start + 7.5 * H + i * 30 * MIN, v })) }); expect(at(h(24), 12).score!).toBeGreaterThan(at(r, 12).score! + 8); expect(at(h(90), 12).score!).toBeLessThan(at(r, 12).score! - 5)
  })
})
describe('movement and training', () => {
  it('does not take a walk for stress', () => { const walk = day(h => (h >= 12 && h < 12.5 ? 103 : 74), { steps: h => (h >= 12 && h < 12.5 ? 100 : 0) }), still = day(h => (h >= 12 && h < 12.5 ? 103 : 74)); expect(kindOf(at(walk, 12.25).score!)).toBe('low'); expect(kindOf(at(still, 12.25).score!)).toBe('high') })
  it('pauses for a session and twelve minutes after it, then goes on', () => {
    const b = stressBins(day(h => (h >= 12 && h < 12.75 ? 155 : 74), { w: [[12, 12.75]] }), ref, end), inside = b.filter(x => x.t >= start + 12 * H && x.t < start + 12.75 * H + COOLDOWN); expect(inside.length).toBe(12); expect(inside.every(x => x.kind === 'active' && x.score === null)).toBe(true)
    expect(b.find(x => x.t === start + 12 * H - STRESS_BIN)!.score).not.toBeNull(); expect(b.find(x => x.t === start + 13 * H)!.score).not.toBeNull(); expect(facts(day(h => (h >= 12 && h < 12.75 ? 155 : 74), { w: [[12, 12.75]] })).activeMin).toBe(60)
  })
  it('also pauses for exercise that nobody recorded', () => { const b = stressBins(day(h => (h >= 12 && h < 12.75 ? 145 : 74)), ref, end); expect(b.filter(x => x.kind === 'active').length).toBeGreaterThanOrEqual(11); expect(b.some(x => x.kind === 'high')).toBe(false) })
})
describe('the night', () => {
  it('is rated from its beginning and kept apart from the day', () => {
    const r = day(() => 74), b = stressBins(r, ref, end), f = facts(r); expect(b[0].t).toBe(start - H); expect(b.filter(x => x.asleep).length).toBe(96); expect(b.filter(x => x.asleep).every(x => x.score !== null)).toBe(true); expect(f.night).toBeCloseTo(11, 0); expect(Math.abs(f.lowMin + f.mediumMin + f.highMin + f.activeMin - 16 * 60)).toBeLessThanOrEqual(5); expect(new Date(f.low!.t).getHours()).toBeGreaterThanOrEqual(7)
  })
  it('shows a restless one', () => { const bad = facts(day(() => 74, { sleep: 68, hrv: 35 })), ok = facts(day(() => 74)); expect(bad.night!).toBeGreaterThan(ok.night! * 2); expect(bad.avg).toBeCloseTo(ok.avg!, 0) })
  it('gives a first value in the morning, before there is a day', () => { const f = summarizeDay({ ...day(() => 74), hr: day(() => 74).hr.filter(h => h.t < start + 7 * H) }, { rhr: 55, hrv: 60, still: 74, maxHr: 190 }, start + 7 * H).stress!; expect(f.night).toBeCloseTo(11, 0); expect(f.avg).toBeNull(); expect(f.current).toBeCloseTo(11, 0) })
})
describe('what is usual', () => {
  it('comes from the three weeks before, or from the days around while an import runs backwards', () => {
    const known = new Map(Array.from({ length: 30 }, (_, i) => [addDays(start, i), 60 + i] as [number, number])); expect(usualStill(addDays(start, 25), known)).toBe(60 + 14); expect(usualStill(start, known)).toBe(65.5); expect(usualStill(addDays(start, 2), known)).toBe(65.5); expect(usualStill(addDays(start, 200), known)).toBeNull(); expect(usualStill(start, new Map([[start, 70]]))).toBeNull()
  })
  it('is the day itself when nothing else is known', () => { expect(facts(day(() => 88), null).avg).toBeCloseTo(30, 0) })
  it('does not take an unrecorded night for sitting still', () => { const r = day(h => (h < 7 ? 55 : 80)); expect(facts({ ...r, sleep: [], hr: r.hr.map(h => ({ ...h, v: h.t < start + 7 * H ? 55 : 80 })) }, null).still).toBe(80) })
  it('is stored with the day, so that the curve matches its numbers', async () => {
    const now = new Date(2026, 11, 22, 16, 20).getTime(), s = new DemoSource(() => now); await s.init(); s.dispose()
    for (const f of s.facts().slice(-12)) { const b = stressBins((await s.records(f.date))!, f.stress!.ref, now), awake = b.filter(x => !x.asleep && x.score !== null), m = awake.reduce((a, x) => a + x.score!, 0) / awake.length; expect(m).toBeCloseTo(f.stress!.avg!, 8); expect(awake.filter(x => x.kind === 'high').length * 5).toBe(f.stress!.highMin); expect(b.every(x => x.t < now)).toBe(true) }
  }, 30_000)
})
describe('a year of sample days', () => {
  let d: DayFacts[] = []; const now = new Date(2026, 11, 22, 16, 20).getTime(), one = async (k: 'rest-day' | 'typical' | 'stressful') => { const s = new DemoSource(() => now); await s.init(); await s.setScenario(k); s.dispose(); return s.facts() }
  beforeAll(async () => { d = await one('typical') }, 30_000)
  it('puts an ordinary day at low and tells a stressful one from a quiet one', async () => {
    const v = d.map(f => f.stress!.avg!).sort((a, b) => a - b), mid = v[v.length >> 1]; expect(mid).toBeGreaterThan(25); expect(mid).toBeLessThan(35); const [quiet, tense] = [(await one('rest-day')).at(-1)!.stress!, (await one('stressful')).at(-1)!.stress!]; expect(tense.avg! - quiet.avg!).toBeGreaterThan(20); expect(tense.highMin).toBeGreaterThan(30); expect(quiet.highMin + quiet.mediumMin).toBe(0)
  }, 30_000)
  it('lists the night and the training among the phases', () => {
    const f = d.at(-1)!, s = scoreDays(d, { sleepMin: 465, steps: 9000, activeKcal: 600, activeMin: 45 }).at(-1)!; expect(METRICS.stress.get(s)).toBe(f.stress!.avg); expect(METRICS.nightStress.get(s)).toBe(f.stress!.night)
    const r = day(h => (h >= 12 && h < 12.75 ? 155 : h >= 15 && h < 16 ? 98 : 74), { w: [[12, 12.75]] }), p = stressPhases(stressBins(r, ref, end), r.workouts); expect(p.map(q => q.label)).toEqual(['Asleep', 'Low stress', 'Run', 'Low stress', 'High stress', 'Low stress']); expect(p[0].asleep).toBe(true); expect(p[4].score!).toBeGreaterThan(70)
  })
})
