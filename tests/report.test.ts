/** Statistics, weekly report and health monitor, and that the interface keeps its days while a sync runs. */
import { describe, expect, it, vi } from 'vitest'
import { addDays, compare, dateKey, daysBefore, emptyDay, latestIndex, METRICS, mondayOf, NativeSource, openIndex, pageOf, rangeOf, scoreDays, slotsOf, streakOf, summarizeDay, vitalsOf, vitalTone, weekGoals, weekOf, weekReport, type Day, type DayFacts } from '../core/index'

const GOALS = { sleepMin: 480, steps: 10_000, activeKcal: 500, activeMin: 30 }
/** Days that end on Sunday, 1 November 2026, across the end of summer time */
const last = new Date(2026, 10, 1).getTime()
const facts = (n: number, f: (i: number) => Partial<DayFacts> = () => ({})): DayFacts[] => Array.from({ length: n }, (_, k) => { const i = n - 1 - k, t = addDays(last, -i); return { ...summarizeDay(emptyDay(t), { rhr: 55, hrv: 50, maxHr: 188 }, t), steps: 5000 + i, rhr: 55 + (i % 3), hrv: 50 + (i % 5), ...f(i) } })
const days = (n: number, f?: (i: number) => Partial<DayFacts>): Day[] => scoreDays(facts(n, f), GOALS)

describe('periods', () => {
  const D = days(400), end = D.length - 1
  it('cuts a week, a month, half a year and a year into columns', () => {
    const w = slotsOf(D, end, 'week'), m = slotsOf(D, end, 'month'), h = slotsOf(D, end, 'half'), y = slotsOf(D, end, 'year')
    expect([w.length, m.length, h.length, y.length]).toEqual([7, 30, 26, 12]); expect(w.map(s => new Date(s.from).getDate())).toEqual([26, 27, 28, 29, 30, 31, 1]); expect(w.every(s => s.days.length === 1 && s.days[0].dayStart === s.from)).toBe(true)
    expect(h.every(s => s.days.length === 7)).toBe(true); expect(h.flatMap(s => s.days).length).toBe(182); expect(h[25].days[6]).toBe(D[end])
    expect(y.map(s => new Date(s.from).getMonth())).toEqual([11, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); expect(y[10].days.length).toBe(31); expect(y[11].days.length).toBe(1)
  })
  it('compares with the same length before, but only with enough days', () => {
    const w = slotsOf(D, end, 'week'), c = compare(D, w, 'week', d => d.steps); expect(c).toEqual({ now: 5003, before: 5010, n: 7 }); expect(daysBefore(D, w, 'week').map(d => d.steps)).toEqual([5013, 5012, 5011, 5010, 5009, 5008, 5007])
    const few = days(9); expect(compare(few, slotsOf(few, 8, 'week'), 'week', d => d.steps).before).toBeNull(); expect(compare(D, slotsOf(D, end, 'year'), 'year', d => d.steps).before).toBeNull()
    expect(compare(D, w, 'week', () => null)).toEqual({ now: null, before: null, n: 0 })
  })
  it('fills columns before the first day with nothing', () => { const few = days(3), w = slotsOf(few, 2, 'week'); expect(w.map(s => s.days.length)).toEqual([0, 0, 0, 0, 1, 1, 1]) })
  it('turns pages and stops at both ends', () => {
    expect(pageOf(D, end, 'week', 1)).toBeNull(); expect(pageOf(D, end, 'week', -1)).toBe(end - 7); expect(pageOf(D, end - 3, 'week', 1)).toBe(end); expect(pageOf(D, 5, 'week', -1)).toBeNull(); expect(pageOf(D, end, 'month', -1)).toBe(end - 30)
    const y = pageOf(D, end, 'year', -1)!; expect(dateKey(D[y].dayStart)).toBe('2025-11-30')
  })
  it('stays with the evening until you slept', () => {
    const f = facts(5), at = (h: number) => last + h * 3_600_000; expect(openIndex(f, at(0.5))).toBe(3); expect(openIndex(f, at(8))).toBe(4); expect(openIndex(f, addDays(last, 1) + 3_600_000)).toBe(4); expect(openIndex([], at(1))).toBe(-1)
    f[4] = { ...f[4], sleep: { start: 0 } as any }; expect(openIndex(f, at(0.5))).toBe(4)
  })
  it('finds the newest day with data', () => {
    const f = facts(5); f[4] = summarizeDay(emptyDay(last), { rhr: null, hrv: null, maxHr: 188 }, last); expect(latestIndex(f)).toBe(3); expect(latestIndex(facts(5))).toBe(4); expect(latestIndex([])).toBe(-1); expect(streakOf(scoreDays(f, GOALS))).toBe(4)
    f[1] = summarizeDay(emptyDay(addDays(last, -3)), { rhr: null, hrv: null, maxHr: 188 }, last); expect(streakOf(scoreDays(f, GOALS))).toBe(2)
  })
})

describe('week', () => {
  const night = (i: number, h: number): DayFacts['sleep'] => { const e = addDays(last, -i) + 7 * 3_600_000; return { start: e - h * 3_600_000, end: e, inBedMin: h * 60, asleepMin: h * 57, deepMin: null, remMin: null, lightMin: null, awakeMin: h * 3, latencyMin: 5, awakenings: 1, efficiency: 0.95, hasStages: false, avgHr: 55, minHr: 50, minHrAt: null, firstHalfHr: null, secondHalfHr: null, hrv: 50, rr: 14, source: 'x' } }
  it('runs from Monday to Sunday', () => { const D = days(20); expect(new Date(mondayOf(last)).getDay()).toBe(1); expect(weekOf(D, last).map(d => new Date(d!.dayStart).getDay())).toEqual([1, 2, 3, 4, 5, 6, 0]); expect(weekOf(D, addDays(last, 7)).every(d => d === null)).toBe(true) })
  it('counts goals from what was measured', () => {
    const D = days(20, i => ({ steps: i < 3 ? 12_000 : i === 3 ? null : 5000 })), [sleep, steps] = weekGoals(weekOf(D, last), GOALS); expect(steps.share).toEqual([0.5, 0.5, 0.5, null, 1, 1, 1]); expect(steps.hit).toBe(3); expect(sleep.share.every(s => s === null)).toBe(true)
  })
  it('sums up a short week honestly', () => {
    const D = days(40, i => ({ sleep: night(i, 6), load: 60 })), r = weekReport(D, last); expect(r.n).toBe(7); expect(r.sleep!.nights).toBe(7); expect(r.sleep!.got).toBeCloseTo(7 * 342); expect(r.title).toBe('Sleep held you back'); expect(r.text).toMatch(/less than you needed/); expect(r.fit.within + r.fit.above + r.fit.below).toBe(r.fit.n)
    expect(weekReport(days(2), last).title).toBe('Too few days for a summary yet'); expect(weekReport(days(40, () => ({ hrv: null, rhr: null })), last).title).toBe('Too few days for a summary yet')
  })
})

describe('usual range', () => {
  it('needs a baseline and never gets narrower than a rounding step', () => {
    expect(rangeOf('rhr', undefined)).toBeNull(); expect(rangeOf('rhr', { mean: 55, sd: 0.1, n: 30 })).toEqual([53, 57]); expect(rangeOf('spo2', { mean: 98, sd: 2, n: 30 })).toEqual([94, 100]); expect(rangeOf('hrv', { mean: 10, sd: 9, n: 30 })![0]).toBe(0); expect(rangeOf('temp', { mean: 0, sd: 0.3, n: 30 })).toEqual([-0.6, 0.6])
  })
  it('reports each signal by itself', () => {
    const D = days(40, i => (i ? { rr: 14 } : { rr: 14, rhr: 70, hrv: null, spo2: 97 })), v = Object.fromEntries(vitalsOf(D[39]).map(q => [q.k, q.state])); expect(v).toEqual({ hrv: 'missing', rhr: 'above', rr: 'in', spo2: 'learning', temp: 'missing' }); expect(METRICS.rhr.good).toBe(-1)
    const tone = (k: 'hrv' | 'rhr' | 'rr', state: 'above' | 'below' | 'in') => vitalTone({ k, state, v: 1, range: [0, 1] }); expect([tone('hrv', 'above'), tone('hrv', 'below'), tone('rhr', 'below'), tone('rhr', 'above'), tone('rr', 'above'), tone('rr', 'in')]).toEqual(['good', 'watch', 'good', 'watch', 'watch', null])
  })
})

describe('bridge', () => {
  it('starts with one answer and keeps the stored days while a sync runs', async () => {
    const sent: any[] = [], g = globalThis as any, status = (sync: string) => ({ kind: 'google-health', sync }), first = facts(3), day = { date: first[2].date }, answers: Record<string, any> = { boot: { status: status('syncing'), facts: first, journal: [{ date: '2026-10-30', tags: [], feel: 3 }], prefs: '{"name":"Mika"}', last: day }, facts: facts(4), records: { date: 'net' } }
    g.ReactNativeWebView = { postMessage: (s: string) => { const m = JSON.parse(s); sent.push(m); queueMicrotask(() => g.KonturReceive({ id: m.id, ok: true, data: answers[m.type] ?? null })) } }
    const s = new NativeSource(), told = vi.fn(); await s.init(); s.subscribe(told)
    expect(sent.map(m => m.type)).toEqual(['boot']); const kept = s.facts(); expect(kept).toEqual(first); expect(s.prefs).toBe('{"name":"Mika"}'); expect((await s.journal()).length).toBe(1); expect(await s.records(day.date)).toBe(day); expect(sent.length).toBe(1)
    g.KonturReceive({ event: 'status', data: status('syncing') }); expect(told).toHaveBeenCalledTimes(1); expect(s.facts()).toBe(kept)
    // Three changes in a row lead to two fetches, not three
    for (let i = 0; i < 3; i++) g.KonturReceive({ event: 'changed', data: status('syncing') }); await new Promise(r => setTimeout(r, 5)); expect(sent.filter(m => m.type === 'facts').length).toBe(2); expect(s.facts().length).toBe(4)
    expect(await s.records(day.date)).toEqual({ date: 'net' }); delete g.ReactNativeWebView; delete g.KonturReceive
  })
})
