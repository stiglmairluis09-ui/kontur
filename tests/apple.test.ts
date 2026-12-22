import { describe, expect, it } from 'vitest'
import { addDays, mainSleep, sleepFacts, summarizeDay, timeMean } from '../core/index'
import { assembleAppleDay, emptyRange, nights, wristDelta, type Pt, type Seg } from '../mobile/src/apple'

const at = (h: number, m = 0, d = 22) => new Date(2026, 11, d, h, m).getTime(), day = at(0), end = addDays(day, 1), MIN = 60_000
const seg = (value: number, start: number, stop: number, source = 'Watch'): Seg => ({ value, start, end: stop, source })
const pt = (t: number, v: number, source = 'Watch'): Pt => ({ t, v, source })
const night = [seg(3, at(23, 0, 21), at(23, 40, 21)), seg(4, at(23, 40, 21), at(0, 50)), seg(3, at(0, 50), at(2)), seg(2, at(2), at(2, 6)), seg(5, at(2, 6), at(2, 40)), seg(3, at(2, 40), at(6, 30))]

describe('Apple Health sleep', () => {
  it('joins stage segments into one night with exact times', () => {
    const [s] = nights(night); expect([s.start, s.end]).toEqual([at(23, 0, 21), at(6, 30)]); expect(s.stages.map(q => q.stage)).toEqual(['light', 'deep', 'light', 'awake', 'rem', 'light']); expect(s.stages[1].start).toBe(at(23, 40, 21))
  })
  it('does not invent a time to fall asleep', () => { expect(sleepFacts(nights(night)[0], { hr: [], hrv: [], rr: [] }).latencyMin).toBeNull() })
  it('uses time in bed when the same app recorded it', () => {
    expect(sleepFacts(nights([...night, seg(0, at(22, 40, 21), at(6, 45))])[0], { hr: [], hrv: [], rr: [] })).toMatchObject({ latencyMin: 20, inBedMin: 485 })
    expect(nights([...night, seg(0, at(22, 40, 21), at(6, 45), 'iPhone')])[0].start).toBe(at(23, 0, 21))
  })
  it('does not treat time in bed as sleep', () => { expect(nights([seg(0, at(22, 40, 21), at(6, 45))])).toEqual([]) })
  it('splits naps from the night and never counts overlaps twice', () => {
    expect(nights([...night, seg(1, at(14), at(14, 25))]).length).toBe(2)
    const s = nights([seg(3, at(1), at(3)), seg(4, at(2), at(2, 30)), seg(5, at(2, 45), at(4))])[0]; expect(s.stages.reduce((a, q) => a + q.end - q.start, 0)).toBe(3 * 60 * MIN)
  })
  it('prefers the source with stages', () => {
    const r = { ...emptyRange(), sleep: [...night, seg(1, at(22, 0, 21), at(8), 'Other app')] }, d = assembleAppleDay(day, end, '2026-12-22', r, [])
    expect(d.sources.SleepSession).toBe('Watch'); expect(mainSleep(d.sleep)!.end).toBe(at(6, 30))
  })
})
describe('Apple Health values', () => {
  const r = { ...emptyRange(), sleep: night, spo2: [pt(at(3), 0.97), pt(at(15), 0.93)], hr: [...Array.from({ length: 150 }, (_, i) => pt(at(0) + i * 6 * MIN, 60)), ...Array.from({ length: 900 }, (_, i) => pt(at(18) + i * 4000, 150, 'Chest strap'))], systolic: [pt(at(8), 120), pt(at(9), 130)], diastolic: [pt(at(8), 78)], active: [{ start: at(10), end: at(10, 5), v: 20 }], workouts: [{ id: 'w', type: 37, start: at(12), end: at(12, 30), kcal: 300, km: 5, source: 'Watch' }] }
  const d = assembleAppleDay(day, end, '2026-12-22', r, [])
  it('turns saturation into percent and uses the night', () => { expect(summarizeDay(d, { rhr: 55, hrv: null, maxHr: 188 }, end).spo2).toBeCloseTo(97, 6) })
  it('takes the source that covers the day, not the one with most readings', () => { expect(d.sources.HeartRate).toBe('Watch') })
  it('pairs blood pressure only when both values exist', () => { expect(d.bloodPressure).toEqual([{ t: at(8), systolic: 120, diastolic: 78 }]) })
  it('gives no total calories without resting energy', () => { expect(d.totalKcal).toEqual([]); expect(d.activeKcal.length).toBe(1) })
  it('names workouts', () => { expect(d.workouts[0]).toMatchObject({ type: 'Run', kcal: 300, distanceKm: 5 }) })
  it('compares wrist temperature with your own nights, after five of them', () => {
    const w = (n: number, v: number) => seg(v, at(23, 0, 21 - n), at(6, 0, 22 - n)), base = [36.0, 36.2, 35.9, 36.1, 36.1].map((v, i) => w(i + 1, v)), main = { start: at(23, 0, 21), end: at(6, 30) }
    expect(wristDelta(main, [...base, w(0, 36.7)])[0].v).toBeCloseTo(0.6, 6); expect(wristDelta(main, [...base.slice(1), w(0, 36.7)])).toEqual([])
  })
  it('estimates stress from readings six minutes apart', () => { expect(summarizeDay(d, { rhr: 55, hrv: null, maxHr: 188 }, at(15)).stress!.current).not.toBeNull() })
  it('weighs dense training readings by time', () => { expect(timeMean([...Array.from({ length: 10 }, (_, i) => ({ t: i * 5 * MIN, v: 60 })), ...Array.from({ length: 60 }, (_, i) => ({ t: 50 * MIN + i * 5000, v: 150 }))])!).toBeLessThan(70) })
})
