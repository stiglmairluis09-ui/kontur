import { describe, expect, it } from 'vitest'
import { summarizeDay } from '../core/index'
import { addDaily, assembleGoogleDay, emptyGoogle } from '../mobile/src/google'

const day = new Date(2026, 10, 12).getTime(), end = new Date(2026, 10, 13).getTime(), H = 3_600_000, at = (h: number) => day + h * H, iso = (h: number) => new Date(at(h)).toISOString()
const date = { year: 2026, month: 11, day: 12 }, key = '2026-11-12'
const night = () => ({ dataPointName: 'users/me/dataTypes/sleep/dataPoints/a', sleep: { interval: { startTime: iso(-1), endTime: iso(7) }, stages: [{ startTime: iso(-1), endTime: iso(-0.75), type: 'AWAKE' }, { startTime: iso(-0.75), endTime: iso(2), type: 'LIGHT' }, { startTime: iso(2), endTime: iso(4), type: 'DEEP' }, { startTime: iso(4), endTime: iso(7), type: 'REM' }] } })

describe('Google Health mapping', () => {
  it('gives a night to the day you wake up and keeps its stages', () => {
    const r = { ...emptyGoogle(), sleep: [night()] }, rec = assembleGoogleDay(day, end, key, r, {})
    expect(rec.sleep[0]).toMatchObject({ start: at(-1), end: at(7), source: 'Google Health' }); expect(rec.sleep[0].stages.map(s => s.stage)).toEqual(['awake', 'light', 'deep', 'rem'])
    expect(assembleGoogleDay(day - 24 * H, day, '2026-11-11', r, {}).sleep).toEqual([])
  })
  it('understands nights without stages', () => {
    const p = night(); p.sleep.stages = [{ startTime: iso(-1), endTime: iso(3), type: 'ASLEEP' }, { startTime: iso(3), endTime: iso(3.1), type: 'RESTLESS' }, { startTime: iso(3.1), endTime: iso(7), type: 'ASLEEP' }]
    expect(assembleGoogleDay(day, end, key, { ...emptyGoogle(), sleep: [p] }, {}).sleep[0].stages.map(s => s.stage)).toEqual(['asleep', 'awake', 'asleep'])
  })
  it('converts units and 64-bit numbers sent as text', () => {
    const w = { startTime: iso(9), endTime: iso(9 + 1 / 12) }
    const rec = assembleGoogleDay(day, end, key, { ...emptyGoogle(), steps: [{ ...w, steps: { countSum: '420' } }], distance: [{ ...w, distance: { millimetersSum: '310000' } }], hr: [{ ...w, heartRate: { beatsPerMinuteAvg: 81.6 } }], weight: [{ weight: { sampleTime: { physicalTime: iso(8) }, weightGrams: 71_400 } }], exercise: [{ exercise: { interval: { startTime: iso(17), endTime: iso(18) }, exerciseType: 'STAIR_CLIMBER', metricsSummary: { caloriesKcal: 300, distanceMillimeters: 5_000_000 } } }] }, {})
    expect([rec.steps[0].v, rec.hr[0].v, rec.weight[0].v]).toEqual([420, 82, 71.4]); expect(rec.distanceKm[0].v).toBeCloseTo(0.31); expect(rec.workouts[0]).toMatchObject({ type: 'Stair climber', kcal: 300, distanceKm: 5 })
  })
  it('uses the averages of the night without inventing readings for them', () => {
    const daily = addDaily({}, [{ dailyRestingHeartRate: { date, beatsPerMinute: '54' } }, { dailyHeartRateVariability: { date, averageHeartRateVariabilityMilliseconds: 47.5 } }, { dailyRespiratoryRate: { date, breathsPerMinute: 14.2 } }, { dailyOxygenSaturation: { date, averagePercentage: 96.1 } }, { dailySleepTemperatureDerivations: { date, nightlyTemperatureCelsius: 34.1, baselineTemperatureCelsius: 33.8 } }])
    const rec = assembleGoogleDay(day, end, key, { ...emptyGoogle(), sleep: [night()] }, daily), f = summarizeDay(rec, { rhr: 54, hrv: 47, maxHr: 188 }, end)
    expect([rec.hrv, rec.rr, rec.spo2]).toEqual([[], [], []]); expect(f).toMatchObject({ rhr: 54, hrv: 47.5, rr: 14.2, spo2: 96.1, skinTempDelta: 0.3 }); expect(f.sleep).toMatchObject({ hrv: 47.5, rr: 14.2 })
  })
  it('gives no temperature deviation without a baseline', () => expect(addDaily({}, [{ dailySleepTemperatureDerivations: { date, nightlyTemperatureCelsius: 34.1 } }])).toEqual({}))
  it('ignores incomplete points', () => {
    const rec = assembleGoogleDay(day, end, key, { ...emptyGoogle(), sleep: [{ sleep: {} }, {}], hr: [{ startTime: iso(1), endTime: iso(1.1) }], exercise: [{ exercise: {} }] }, {})
    expect([rec.sleep, rec.hr, rec.workouts]).toEqual([[], [], []])
  })
})
