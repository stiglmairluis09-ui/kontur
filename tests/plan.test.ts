/** The two pages that look ahead and explain: Plan and Journal */
import { beforeAll, describe, expect, it } from 'vitest'
import { addDays, dateKey, effectOf, effects, expectNight, factors, FileSource, lastStart, MIN, MIN_DAYS, nextStep, parseExport, parseJournal, planNight, plannedStrain, scoreDays, tagOf, trainingOptions, usualWake, writeExport, type Day, type DayRecords, type JournalDay } from '../core/index'
import { DemoSource } from '../web/src/sample/demo'

const goals = { sleepMin: 465, steps: 9000, activeKcal: 600, activeMin: 45 }, now = new Date(2026, 11, 22, 16, 20).getTime()
let days: Day[] = [], demo: DemoSource
beforeAll(async () => { demo = new DemoSource(() => now); await demo.init(); demo.dispose(); days = scoreDays(demo.facts(), goals) })
const seeded = (s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647)
const bell = (r: () => number) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r())

describe('tonight', () => {
  it('counts back from the alarm and explains every minute', () => {
    const p = planNight(days, goals, now, 6 * 60 + 30)!, d = new Date(p.wake); expect([d.getDate(), d.getHours(), d.getMinutes()]).toEqual([23, 6, 30]); expect((p.wake - p.bed) / MIN).toBe(p.parts.reduce((a, q) => a + q.min, 0)); expect(p.needMin).toBeGreaterThanOrEqual(goals.sleepMin)
  })
  it('uses your own waking time, apart for weekends', () => {
    const at = (free: boolean) => usualWake(days.map(d => (d.sleep ? { ...d, sleep: { ...d.sleep, end: d.dayStart + ([0, 6].includes(new Date(d.dayStart).getDay()) ? 9 : 6) * 60 * MIN } } : d)), free); expect(at(false)).toBe(360); expect(at(true)).toBe(540)
    expect(planNight(days, goals, new Date(2026, 11, 25, 15).getTime(), null)!.usualWake).toBe(usualWake(days, true))
  })
  it('still plans the coming night after midnight', () => { const late = new Date(2026, 11, 23, 1).getTime(), t = new Date(2026, 11, 23).getTime(), p = planNight([...days, { ...days.at(-1)!, date: '2026-12-23', dayStart: t, sleep: null }], goals, late, 420)!; expect(new Date(p.wake).getDate()).toBe(23) })
  it('expects less from a shorter night', () => {
    const p = planNight(days, goals, now, 420)!, a = expectNight(days, p, p.bed, p.wake), b = expectNight(days, p, p.bed + 120 * MIN, p.wake); expect(a.asleepMin).toBeGreaterThan(p.needMin - 25); expect(a.asleepMin - b.asleepMin).toBeGreaterThan(90); expect(b.score).toBeLessThan(a.score - 15); expect(a.score).toBeLessThanOrEqual(100)
  })
})
describe('training that still fits', () => {
  it('learns the load of the sports you do', () => { const o = trainingOptions(days, 188, now); expect(o[0].from).toBe('you'); expect(o.map(q => q.name)).toContain('Run'); for (const q of o) { expect(q.easy).toBeLessThanOrEqual(q.perMin); expect(q.hard).toBeGreaterThanOrEqual(q.perMin); expect(q.n).toBeGreaterThanOrEqual(3) } })
  it('offers plain intensities before you have trained', () => { const o = trainingOptions(days.map(d => ({ ...d, workouts: [] })), 188, now); expect(o.map(q => q.name)).toEqual(['Easy', 'Steady', 'Hard']); expect(o[0].perMin).toBeLessThan(o[2].perMin) })
  it('says how many minutes stay inside the range', () => {
    const d: Day = { ...days.at(-1)!, load: 40, strain: 29, target: [50, 65] }, p = plannedStrain(d, 1.5, 0); expect(p.fit).toBe('below'); const [a, b] = p.reach!; expect(plannedStrain(d, 1.5, a).fit).toBe('within'); expect(plannedStrain(d, 1.5, b).fit).toBe('within'); expect(plannedStrain(d, 1.5, b + 10).fit).toBe('above'); expect(plannedStrain(d, 1.5, a - 6).fit).toBe('below')
    expect(plannedStrain({ ...d, load: 200 }, 1.5, 0)).toMatchObject({ fit: 'above', reach: null }); expect(plannedStrain({ ...d, target: null }, 1.5, 30).fit).toBeNull()
  })
  it('suggests rest when recovery is low and sleep when it is late', () => {
    const p = planNight(days, goals, now, 420)!, o = trainingOptions(days, 188, now), d: Day = { ...days.at(-1)!, load: 20, strain: 16, recovery: 80, target: [55, 73] }, noon = new Date(2026, 11, 22, 12).getTime()
    expect(nextStep(d, p, o, noon)!.kind).toBe('train'); expect(nextStep({ ...d, recovery: 30, target: [25, 43] }, p, o, noon)!.kind).toBe('light'); expect(nextStep({ ...d, load: 250, strain: 88 }, p, o, noon)!.kind).toBe('enough'); expect(nextStep(d, p, o, p.bed - 60 * MIN)!.kind).toBe('sleep'); expect(nextStep(undefined, p, o, noon)).toBeNull(); expect(lastStart(p, 30)).toBe(p.bed - 210 * MIN)
  })
})
describe('journal', () => {
  /** 180 days with random recovery around 65, lower by `cost` after days with the tag */
  const make = (seed: number, cost: number, share = 0.3) => {
    const r = seeded(seed), D: Day[] = [], j: JournalDay[] = []; let was = false
    for (let i = 0; i < 181; i++) { const t = addDays(now, i - 180), v = 65 + 10 * bell(r) - (was ? cost : 0); D.push({ ...days.at(-1)!, date: dateKey(t), dayStart: t, recovery: v, workouts: [], stress: null, steps: null, strain: null, sleep: null, base: { recovery: { mean: 63, sd: 11, n: 60 } } }); was = r() < share; j.push({ date: dateKey(t), tags: was ? ['alcohol'] : [], feel: null }) }
    return { D, j }
  }
  it('finds an effect of the right size', () => {
    let hit = 0; for (let s = 1; s <= 40; s++) { const { D, j } = make(s * 7919, 12), e = effectOf(D, factors(D, j)[0], 'recovery')!; expect(e.diff).toBeLessThan(0); if (e.low < -12 && e.high > -12) hit++; expect(e.clear).toBe(true) } expect(hit).toBeGreaterThanOrEqual(31)
  })
  it('rarely calls chance an effect', () => { let wrong = 0; for (let s = 1; s <= 400; s++) { const { D, j } = make(s * 104729, 0); if (effectOf(D, factors(D, j)[0], 'recovery')!.clear) wrong++ } expect(wrong).toBeLessThanOrEqual(6) })
  it('stays silent with too few days and tells how many are missing', () => {
    const { D, j } = make(5, 12), few = j.map((d, i) => ({ ...d, tags: i % 60 === 0 ? ['sauna'] : [] })), r = effects(D, few, 'recovery'); expect(r.list.some(e => e.factor.id === 'sauna')).toBe(false); expect(r.waiting).toEqual([expect.objectContaining({ have: few.slice(-180).filter(d => d.tags.length).length })]); expect(r.waiting[0].have).toBeLessThan(MIN_DAYS)
  })
  it('does not treat a day without an entry as a day without the habit', () => { const { D, j } = make(3, 12), f = factors(D, j.slice(0, 100))[0]; expect(f.on.slice(100).every(x => x === null)).toBe(true); expect(f.on.slice(0, 100).every(x => x !== null)).toBe(true) })
  it('sees some habits without any entry', () => { const r = effects(days, [], 'recovery'); expect(r.list.length).toBeGreaterThan(2); expect(r.list.every(e => e.factor.auto)).toBe(true); expect(r.waiting).toEqual([]) })
  it('reads only valid entries', () => { expect(parseJournal([{ date: '2026-12-01', tags: ['a', 3], feel: 9 }, { date: 'x', tags: [] }, null, { date: '2026-12-02', tags: [], feel: 2.4 }])).toEqual([{ date: '2026-12-01', tags: ['a'], feel: null }, { date: '2026-12-02', tags: [], feel: 2 }]); expect(tagOf(' Magnesium ').id).toBe('own:magnesium') })
})
describe('export and import', () => {
  it('brings routes and the journal back', async () => {
    const recs: DayRecords[] = [], tracks: Record<string, any> = {}; for (const f of demo.facts().slice(-12)) { const r = (await demo.records(f.date))!; recs.push(r); for (const w of r.workouts) { const k = await demo.track(f.date, w.id); if (k) tracks[w.id] = k } }
    const j = [{ date: '2026-12-20', tags: ['sauna', 'own:magnesium'], feel: 4 }], s = new FileSource(parseExport(writeExport({ maxHr: 188, hrv: 'rmssd', days: recs, tracks, journal: j })), 188); await s.init()
    const a = demo.facts().at(-1)!.workouts[0], b = s.facts().at(-1)!.workouts[0]; expect(a.route).toBe('yes'); expect({ shape: b.shape, best: b.best, splits: b.splits.map(q => [q.km, q.sec, q.up]) }).toEqual({ shape: a.shape, best: a.best, splits: a.splits.map(q => [q.km, q.sec, q.up]) }); expect((await s.track('', b.id))!.t.length).toBe(tracks[b.id].t.length)
    expect(await s.journal()).toEqual(j); await s.saveJournal({ date: '2026-12-20', tags: [], feel: null }); expect(await s.journal()).toEqual([{ date: '2026-12-20', tags: [], feel: null }])
  })
  it('drops damaged routes instead of the whole file', () => { const f = parseExport(JSON.stringify({ format: 'kontur-export', version: 1, days: [{ date: '2026-12-22', dayStart: now, workouts: [{ id: 'w', type: 'Run', start: now, end: now + 1, route: 'ask' }] }], tracks: { a: { t: [1, 2], lat: [1], lon: [1, 2] }, b: { t: [1, 2], lat: [1, 2], lon: [3, 4], alt: [null, 1] } } })); expect(f.tracks).toEqual({ b: { t: [1, 2], lat: [1, 2], lon: [3, 4], alt: null } }); expect(f.days[0].workouts[0].route).toBeUndefined() })
})
