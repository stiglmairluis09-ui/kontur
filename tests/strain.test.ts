/** Strain: zones as shares of the maximum heart rate, a scale without an end, training kept apart, and a target that follows you */
import { describe, expect, it } from 'vitest'
import { CALC, effort, emptyDay, loadFor, MIN, onlyCurrent, refOf, scoreDays, strainFit, strainFromLoad, strainParts, strainTop, summarizeDay, targetOf, zoneBpm, zoneOf, type DayFacts, type DayRecords } from '../core/index'

const goals = { sleepMin: 465, steps: 9000, activeKcal: 600, activeMin: 45 }, start = new Date(2026, 0, 5).getTime(), H = 60 * MIN
/** One reading a minute from 7 to 23 o'clock */
const day = (bpm: (h: number) => number, w: [number, number][] = [], at = start): DayRecords => ({ ...emptyDay(at), rhr: [{ t: at, v: 55 }], hr: Array.from({ length: 16 * 60 }, (_, i) => ({ t: at + 7 * H + i * MIN, v: bpm(7 + i / 60) })), workouts: w.map(([a, b], i) => ({ id: `w${i}`, type: 'Run', start: at + a * H, end: at + b * H, source: 'watch', kcal: null, distanceKm: null })) })
const sum = (r: DayRecords, maxHr = 190) => summarizeDay(r, { rhr: 55, hrv: null, maxHr }, start + 1e10)
const ordinary = (h: number) => ((h > 7.5 && h < 7.75) || (h > 13 && h < 13.4) || (h > 17 && h < 17.2) ? 104 : 74)

describe('heart-rate zones', () => {
  it('begin at 50, 60, 70, 80 and 90 per cent of the maximum', () => { expect([94, 95, 113, 114, 132, 133, 151, 152, 170, 171, 190, 200].map(v => zoneOf(v, 190))).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5]) })
  it('are named in whole beats without gaps', () => { for (const max of [171, 188, 190, 203]) { const z = [0, 1, 2, 3, 4].map(i => zoneBpm(i, max)); z.forEach(([a, b], i) => { expect(zoneOf(a, max)).toBe(i + 1); expect(zoneOf(a - 1, max)).toBe(i); if (b !== null) expect(z[i + 1][0]).toBe(b + 1) }); expect(z[4][1]).toBeNull() } })
  it('count more the higher they are', () => {
    const mid = [0.55, 0.65, 0.75, 0.85, 0.95].map(p => effort(p * 200, 55, 200)); expect(mid[0]).toBeCloseTo(1, 6); for (let i = 1; i < 5; i++) expect(mid[i] / mid[i - 1]).toBeCloseTo(1.7, 6)
    // Sitting adds nothing, strolling a little, and there is no jump at the border of zone 1
    expect(effort(80, 55, 200)).toBe(0); expect(effort(92, 55, 200)).toBeGreaterThan(0); expect(effort(100.01, 55, 200) - effort(99.99, 55, 200)).toBeLessThan(0.01)
  })
})
describe('strain', () => {
  it('climbs ever more slowly and never ends', () => {
    expect(strainFromLoad(0)).toBe(0); const step = [0, 100, 200, 300, 600, 1200].map(strainFromLoad); for (let i = 1; i < step.length; i++) expect(step[i]).toBeGreaterThan(step[i - 1]); expect(step[2] - step[1]).toBeLessThan(step[1] - step[0]); expect(step[4]).toBeGreaterThan(100); expect(loadFor(strainFromLoad(217))).toBeCloseTo(217, 6)
  })
  it('puts a hard session on an ordinary day at about 100 per cent', () => {
    const s = (r: DayRecords) => scoreDays([sum(r)], goals)[0].strain!, couch = s(day(() => 68)), work = s(day(ordinary)), run = s(day(h => (h >= 18 && h < 18.75 ? 160 : ordinary(h)), [[18, 18.75]])), hard = s(day(h => (h >= 18 && h < 19 ? 166 : ordinary(h)), [[18, 19]])), race = s(day(h => (h >= 9 && h < 12 ? 164 : ordinary(h)), [[9, 12]]))
    expect(couch).toBe(0); expect(work).toBeGreaterThan(15); expect(work).toBeLessThan(40); expect(run).toBeGreaterThan(78); expect(run).toBeLessThan(100); expect(hard).toBeGreaterThan(95); expect(hard).toBeLessThan(115); expect(race).toBeGreaterThan(140)
  })
  it('keeps training and everyday movement apart', () => {
    const d = sum(day(h => (h >= 18 && h < 18.75 ? 160 : ordinary(h)), [[18, 18.75]])), p = strainParts(d)!, rest = strainParts(sum(day(ordinary)))!
    expect(d.workoutLoad!).toBeLessThan(d.load!); expect(p.passive).toBe(rest.passive); expect(rest.active).toBe(0); expect(p.active).toBe(Math.round(strainFromLoad(d.workouts[0].load!))); expect(p.active + p.passive).toBeGreaterThan(strainFromLoad(d.load!)); expect(p.active).toBeLessThan(strainFromLoad(d.load!)); expect(strainParts({ load: null, workoutLoad: null })).toBeNull()
    // Two apps that recorded the same session do not count twice
    const twice = sum(day(h => (h >= 18 && h < 18.75 ? 160 : ordinary(h)), [[18, 18.75], [18, 18.75]])); expect(twice.workoutLoad).toBeCloseTo(d.workoutLoad!, 6); expect(twice.load).toBeCloseTo(d.load!, 6)
  })
  it('adds nothing across gaps in the recording and stays empty without heart rate', () => {
    const t = start + 12 * H; expect(sum({ ...emptyDay(start), rhr: [{ t: start, v: 50 }], hr: [{ t, v: 150 }, { t: t + 180 * MIN, v: 150 }] }).load!).toBeLessThan(8); expect(sum({ ...emptyDay(start), steps: [{ start: t, end: t + H, v: 4000 }] }).load).toBeNull()
  })
  it('lets scales grow past 100', () => { expect(strainTop(40, 80)).toBe(100); expect(strainTop(100, null)).toBe(100); expect(strainTop(116, 88)).toBe(120); expect(strainTop(118, 88)).toBe(130); expect(strainTop(undefined, null)).toBe(100) })
})
describe('target strain', () => {
  const mid = (t: [number, number] | null) => (t![0] + t![1]) / 2
  it('starts from what you usually do', () => { const low = targetOf(Array(14).fill(30), 60), high = targetOf(Array(14).fill(90), 60); expect(mid(high)).toBeGreaterThan(mid(low) + 30); expect(mid(high)).toBeLessThan(100); expect(mid(targetOf([], 55))).toBe(55) })
  it('rises with recovery and falls without it', () => { const p = Array(14).fill(60), m = [10, 30, 55, 80, 99].map(r => mid(targetOf(p, r))); for (let i = 1; i < 5; i++) expect(m[i]).toBeGreaterThan(m[i - 1]); expect(m[0]).toBeLessThan(35); expect(m[4]).toBeGreaterThan(72); expect(targetOf(p, null)).toBeNull() })
  it('eases off after several hard days', () => { const calm = [60, 60, 60, 60, 60, 60, 60, 60, 60, 60, 60, 60, 60, 60], hard = [...calm.slice(0, 11), 110, 110, 110], last = targetOf(hard, 60)!, plain = hard.reduce((a, b) => a + b) / 14; expect(mid(last)).toBeLessThan(plain); expect(targetOf([...calm.slice(0, 13), null], 60)).not.toBeNull() })
  it('compares with the day itself', () => { const t: [number, number] = [50, 80]; expect([49, 50, 80, 81].map(strain => strainFit({ strain, target: t }))).toEqual(['below', 'within', 'within', 'above']); expect(strainFit({ strain: 60, target: null })).toBe('unknown') })
})
describe('days of an older version', () => {
  it('lose what was calculated differently, and nothing else', () => {
    const d = { ...sum(day(h => (h >= 18 && h < 18.75 ? 160 : ordinary(h)), [[18, 18.75]])), steps: 5000, hrv: 60 }, old = { ...d, v: undefined, stress: { restMin: 3 } } as unknown as DayFacts, q = onlyCurrent(old)
    expect(d.v).toBe(CALC); expect(onlyCurrent(d)).toBe(d); expect(q).toMatchObject({ stale: true, load: null, workoutLoad: null, zones: null, stress: null, steps: 5000, hrv: 60, rhr: 55 }); expect(q.workouts[0]).toMatchObject({ load: null, zones: [0, 0, 0, 0, 0], avgHr: 160 }); const [s] = scoreDays([q], goals); expect(s.strain).toBeNull()
    expect(refOf([old, d], 190)).toMatchObject({ rhr: 55, hrv: 60, still: d.stress!.still, maxHr: 190 })
  })
})
