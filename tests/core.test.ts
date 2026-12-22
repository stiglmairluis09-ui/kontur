import { describe, expect, it } from 'vitest'
import { assembleDay, mapRecord, type Rec } from '../mobile/src/map'
import { addDays, emptyDay, FileSource, insights, links, mainSleep, MIN, nearest, parseExport, rollingBaseline, scoreDays, sleepFacts, spearman, strainFromLoad, stressBins, summarizeDay, trend, type DayRecords, type RecordType } from '../core/index'
import { DemoSource, withhold } from '../web/src/sample/demo'

const goals = { sleepMin: 465, steps: 9000, activeKcal: 600, activeMin: 45 }
const at = new Date(2026, 11, 22, 16, 20).getTime()
const demo = async () => { const s = new DemoSource(() => at); await s.init(); s.dispose(); return s }

describe('sleep', () => {
  it('adds stages up to the session and keeps their times', async () => {
    const s = await demo(), r = (await s.records('2026-12-22'))!, m = mainSleep(r.sleep)!, f = sleepFacts(m, r)
    expect(f.deepMin! + f.remMin! + f.lightMin! + f.awakeMin!).toBeCloseTo(f.inBedMin, 5)
    expect(f.asleepMin).toBeCloseTo(f.deepMin! + f.remMin! + f.lightMin!, 5)
    m.stages.forEach((g, i) => i && expect(g.start).toBe(m.stages[i - 1].end))
    expect(f.minHr).toBe(Math.min(...r.hr.filter(h => h.t >= m.start && h.t < m.end).map(h => h.v)))
  })
})
describe('reading a point in time', () => {
  const s = [{ t: 0, v: 50 }, { t: 5 * MIN, v: 60 }]
  it('returns the closest real reading with its own time', () => { expect(nearest(s, 2 * MIN, 10 * MIN)).toEqual({ t: 0, v: 50 }); expect(nearest(s, 3 * MIN, 10 * MIN)).toEqual({ t: 5 * MIN, v: 60 }) })
  it('returns nothing when no reading is near', () => { expect(nearest(s, 60 * MIN, 10 * MIN)).toBeNull() })
})
describe('missing data stays missing', () => {
  it('has no scores without records', () => {
    const t = new Date(2026, 0, 5).getTime(), [d] = scoreDays([summarizeDay(emptyDay(t), { rhr: null, hrv: null, maxHr: 188 }, t)], goals)
    for (const v of [d.sleepScore, d.recovery, d.strain, d.stress, d.steps, d.activeMin, d.hrv, d.rhr]) expect(v).toBeNull()
  })
  it('drops only what depends on a withheld type', async () => {
    const s = await demo(), r = (await s.records('2026-12-22'))!
    const f = summarizeDay(withhold(r, t => t !== 'HeartRate'), { rhr: 52, hrv: 60, maxHr: 188 }, at)
    expect(f.load).toBeNull(); expect(f.stress).toBeNull(); expect(f.sleep!.avgHr).toBeNull()
    expect(f.sleep!.asleepMin).toBeGreaterThan(300); expect(f.hrv).not.toBeNull(); expect(f.steps).toBeGreaterThan(0)
  })
})
describe('load and stress', () => {
  it('never reaches 100 and grows with load', () => { expect(strainFromLoad(0)).toBe(0); expect(strainFromLoad(600)).toBeLessThan(100); expect(strainFromLoad(80)).toBeGreaterThan(strainFromLoad(40)) })
  it('does not integrate across gaps in the recording', () => {
    const t = new Date(2026, 0, 5, 12).getTime(), day = (hr: DayRecords['hr']) => summarizeDay({ ...emptyDay(new Date(2026, 0, 5).getTime()), hr, rhr: [{ t, v: 50 }] }, { rhr: 50, hrv: null, maxHr: 190 }, t + 1e8)
    expect(day([{ t, v: 150 }, { t: t + 180 * MIN, v: 150 }]).load!).toBeLessThan(5)
  })
  it('rates neither training nor sleep as stress', async () => {
    const s = await demo(), r = (await s.records('2026-12-22'))!, b = stressBins(r, { rhr: 52, hrv: 60, maxHr: 188 }, at), w = r.workouts[0]
    expect(b.filter(x => x.t >= w.start && x.t < w.end).every(x => x.score === null && x.kind === 'active')).toBe(true)
    expect(b.filter(x => x.t < r.sleep[0].end - 5 * MIN).every(x => x.score === null)).toBe(true)
    expect(b.every(x => x.t < at)).toBe(true)
  })
})
describe('personal range and trends', () => {
  it('uses only earlier days and follows the person', () => {
    const b = rollingBaseline([...Array(60).fill(50), ...Array(60).fill(60)].map((v, i) => v + (i % 2)))
    expect(b[5]).toBeNull(); expect(b[59]!.mean).toBeCloseTo(50.5, 1); expect(b[60]!.mean).toBeCloseTo(50.5, 1); expect(b[119]!.mean).toBeGreaterThan(58)
  })
  it('matches a hand-computed rank correlation', () => { expect(spearman([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [2, 1, 4, 3, 6, 5, 8, 7, 10, 9])!.rho).toBeCloseTo(1 - (6 * 10) / 990, 6) })
  it('computes percentages from the two windows', async () => {
    const d = scoreDays((await demo()).facts(), goals), t = trend(d, 'hrv', 14), m = (a: number, b?: number) => { const v = d.slice(a, b).map(x => x.hrv!); return v.reduce((p, q) => p + q, 0) / v.length }
    expect(t.now).toBeCloseTo(m(-14), 6); expect(t.before).toBeCloseTo(m(-28, -14), 6); expect(t.pct).toBeCloseTo((m(-14) / m(-28, -14) - 1) * 100, 6)
  })
  it('does not report links in random data', async () => {
    const d = scoreDays((await demo()).facts(), goals); let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const noise = d.map(x => ({ ...x, strain: rnd() * 100, hrv: 40 + rnd() * 30, rhr: 50 + rnd() * 9, stress: null, sleep: null }))
    expect(links(noise).length).toBe(0)
  })
  it('writes insights whose numbers match the data', async () => {
    const d = scoreDays((await demo()).facts(), goals), i = insights(d, h => `${h}:00`).find(x => x.id === 'change-hrv')!, t = trend(d.slice(0, -1), 'hrv', 14)
    expect(i.title).toContain(`${Math.abs(t.pct!).toFixed(0)}%`)
  })
})
describe('Health Connect mapping', () => {
  const md = (id: string, dataOrigin = 'watch') => ({ metadata: { id, dataOrigin } }), iso = (h: number, m = 0, d = 22) => new Date(2026, 11, d, h, m).toISOString(), day = new Date(2026, 11, 22).getTime()
  const make = (t: RecordType, r: object) => mapRecord(t, r)!
  const recs: Rec[] = [
    make('SleepSession', { ...md('s'), startTime: iso(23, 0, 21), endTime: iso(7), stages: [{ stage: 5, startTime: iso(23, 30, 21), endTime: iso(1) }, { stage: 1, startTime: iso(23, 0, 21), endTime: iso(23, 30, 21) }, { stage: 0, startTime: iso(1), endTime: iso(2) }, { stage: 7, startTime: iso(6), endTime: iso(7) }] }),
    make('HeartRate', { ...md('h'), startTime: iso(23, 0, 21), endTime: iso(1), samples: [{ time: iso(23, 34, 21), beatsPerMinute: 48 }, { time: iso(0, 10), beatsPerMinute: 47 }] }),
    make('HeartRate', { ...md('old'), startTime: iso(20, 0, 21), endTime: iso(20, 1, 21), samples: [{ time: iso(20, 0, 21), beatsPerMinute: 90 }] }),
    make('Steps', { ...md('a', 'watch'), startTime: iso(10), endTime: iso(11), count: 4000 }), make('Steps', { ...md('b', 'phone'), startTime: iso(10), endTime: iso(11), count: 3700 }),
    make('ExerciseSession', { ...md('x'), startTime: iso(12), endTime: iso(12, 40), exerciseType: 56 }), make('BloodPressure', { ...md('p'), time: iso(8), systolic: { inMillimetersOfMercury: 118 }, diastolic: { inMillimetersOfMercury: 75 } }),
  ]
  const d = assembleDay(day, addDays(day, 1), '2026-12-22', recs)
  it('keeps exact timestamps and the night before', () => { expect(d.hr).toEqual([{ t: Date.parse(iso(23, 34, 21)), v: 48 }, { t: Date.parse(iso(0, 10)), v: 47 }]); expect(d.sleep[0].stages.map(s => s.stage)).toEqual(['awake', 'deep', 'awake']); expect(d.sleep[0].stages[1].start).toBe(Date.parse(iso(23, 30, 21))) })
  it('does not count two sources twice', () => { expect(d.steps.reduce((a, b) => a + b.v, 0)).toBe(4000); expect(d.sources.Steps).toBe('watch') })
  it('names workouts and reads blood pressure', () => { expect(d.workouts[0].type).toBe('Run'); expect(d.bloodPressure[0]).toMatchObject({ systolic: 118, diastolic: 75 }) })
  it('ignores records without an id', () => { expect(mapRecord('Steps', { startTime: iso(1), endTime: iso(2), count: 3 })).toBeNull() })
})
describe('export and import', () => {
  it('gives the same facts after a round trip and rejects other files', async () => {
    const s = await demo(), days = [] as DayRecords[]; for (const f of s.facts().slice(-10)) days.push((await s.records(f.date))!)
    const src = new FileSource(parseExport(JSON.stringify({ format: 'kontur-export', version: 1, createdAt: at, maxHr: 188, days })), 188); await src.init()
    expect(src.facts().map(f => [f.date, f.sleep?.asleepMin, f.steps, f.rhr])).toEqual(s.facts().slice(-10).map(f => [f.date, f.sleep?.asleepMin, f.steps, f.rhr]))
    expect(() => parseExport('{}')).toThrow(/not a Kontur export/); expect(() => parseExport('x')).toThrow(/valid JSON/)
  })
})
