/** Runs the real iOS sync code against a fake Apple Health and an in-memory store. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const hk = vi.hoisted(() => ({ q: new Map<string, any[]>(), shown: new Set<string>(), denied: new Set<string>(), locked: false, reads: 0, runs: [] as any[], routes: new Map<string, any[]>(), opened: 0, disposed: 0, subs: [] as (() => void)[] }))
vi.mock('react-native', () => ({ Linking: { openURL: async () => {}, openSettings: async () => {} }, Platform: { OS: 'ios' } }))
vi.mock('@kingstinct/react-native-healthkit', () => {
  const src = (name: string) => ({ source: { name, bundleIdentifier: 'x' }, operatingSystemVersion: '26' })
  const get = (id: string, o: any) => {
    hk.reads++
    // The real library raises an error for types that were never requested
    if (!hk.shown.has(id)) throw new Error(`Authorization not determined for ${id}`)
    if (hk.locked) throw new Error('Protected health data is inaccessible')
    if (hk.denied.has(id)) return []
    const a = o.filter.date.startDate.getTime(), b = o.filter.date.endDate.getTime()
    return (hk.q.get(id) ?? []).filter(s => s.end >= a && s.start < b).map(s => ({ startDate: new Date(s.start), endDate: new Date(s.end), quantity: s.v, value: s.v, sourceRevision: src('Apple Watch') }))
  }
  return {
    AuthorizationRequestStatus: { unknown: 0, shouldRequest: 1, unnecessary: 2 }, UpdateFrequency: { hourly: 2 }, isHealthDataAvailable: () => true, isObjectTypeAvailable: () => true, isProtectedDataAvailable: () => true,
    getRequestStatusForAuthorization: async ({ toRead }: any) => (toRead.every((i: string) => hk.shown.has(i)) ? 2 : 1), requestAuthorization: async ({ toRead }: any) => { toRead.forEach((i: string) => hk.shown.add(i)); return true },
    queryCategorySamples: async (id: string, o: any) => get(id, o), queryQuantitySamples: async (id: string, o: any) => get(id, o), queryWorkoutSamples: async (o: any) => {
      get('HKWorkoutTypeIdentifier', o); const a = o.filter.date.startDate.getTime(), b = o.filter.date.endDate.getTime()
      return hk.runs.filter(r => r.end > a && r.start < b).map(r => ({
        toJSON: () => ({ uuid: r.id, workoutActivityType: r.type ?? 37, startDate: new Date(r.start), endDate: new Date(r.end), duration: { unit: 's', quantity: r.sec ?? (r.end - r.start) / 1000 }, totalDistance: { unit: 'meters', quantity: r.km * 1000 }, metadata: r.meta ?? {}, sourceRevision: src('Apple Watch') }),
        getWorkoutRoutes: async () => { hk.opened++; if (!hk.shown.has('HKWorkoutRouteTypeIdentifier')) throw new Error('Authorization not determined'); return hk.routes.has(r.id) ? [{ locations: hk.routes.get(r.id)! }] : [] }, dispose: () => { hk.disposed++ },
      }))
    },
    queryStatisticsCollectionForQuantity: async (id: string, _s: any, _a: any, _i: any, o: any) => get(id, o).map((s: any) => ({ startDate: s.startDate, endDate: s.endDate, sumQuantity: { quantity: s.quantity, unit: 'count' }, sources: [] })),
    subscribeToChanges: (_: string, f: () => void) => { hk.subs.push(f); return { remove: () => true } }, configureBackgroundTypes: async () => true, clearBackgroundTypes: async () => true,
  }
})
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK: 0, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1, getItemAsync: async () => null, setItemAsync: async () => {} })); vi.mock('expo-crypto', () => ({})); vi.mock('expo-web-browser', () => ({}))
vi.mock('../mobile/src/db', () => import('./stubs/memdb'))
import * as health from '../mobile/src/health.ios'
import { addDays, CALC, dateKey, dayStartOf, makeTrack, type ImportedSession } from '../core/index'
import * as imports from '../mobile/src/imports'
import * as journal from '../mobile/src/journal'
import { line, mem, wipe } from './stubs/memdb'

const today = dayStartOf(Date.now()), STEP = 'HKQuantityTypeIdentifierStepCount', one = (ago: number, v: number) => ({ start: addDays(today, -ago), end: addDays(today, -ago) + 300_000, v }), steps = (ago: number) => mem.facts.get(dateKey(addDays(today, -ago)))?.steps ?? null
const ask = async (t: Parameters<typeof health.askFor>[0]) => { await health.askFor(t); await health.sync() }
beforeEach(async () => { await health.sync(); hk.q.clear(); hk.shown.clear(); hk.denied.clear(); hk.locked = false; hk.reads = hk.opened = hk.disposed = 0; hk.runs = []; hk.routes.clear(); await wipe() })

describe('Apple Health sync', () => {
  it('reads nothing before the permission sheet was shown', async () => { await health.sync(); expect(hk.reads).toBe(0); expect(await health.facts()).toEqual([]) })
  it('imports a year and reads only the types that were asked for', async () => {
    hk.q.set(STEP, Array.from({ length: 364 }, (_, i) => one(i, 1000 + i))); await ask(['Steps'])
    expect([steps(0), steps(100), steps(363)]).toEqual([1000, 1100, 1363]); expect((await health.facts()).length).toBe(364); expect((await health.status()).error).toBeNull()
  })
  it('picks up changes and deletions of the last days', async () => {
    hk.q.set(STEP, [one(0, 100), one(1, 200)]); await ask(['Steps']); hk.q.set(STEP, [one(0, 150)]); await health.sync(); expect([steps(0), steps(1)]).toEqual([150, null])
  })
  it('re-reads two weeks on a new day', async () => {
    hk.q.set(STEP, [one(9, 100)]); await ask(['Steps']); hk.q.set(STEP, [one(9, 500)]); await health.sync(); expect(steps(9)).toBe(100)
    mem.kv.set('day', String(addDays(today, -1))); await health.sync(); expect(steps(9)).toBe(500)
  })
  it('does not claim to know what was allowed', async () => {
    hk.q.set(STEP, [one(0, 100)]); hk.denied.add(STEP); await ask(['Steps']); const s = await health.status(), t = s.types.find(x => x.type === 'Steps')!
    expect(s.grantsHidden).toBe(true); expect(t.lastAt).toBeNull(); expect(s.hrv).toBe('sdnn'); expect(await health.facts()).toEqual([])
  })
  it('ends quietly while the phone is locked and continues later', async () => {
    hk.q.set(STEP, [one(0, 100)]); hk.locked = true; await ask(['Steps']); expect(await health.status()).toMatchObject({ sync: 'idle', error: null, lastSync: null })
    hk.locked = false; await health.sync(); expect(steps(0)).toBe(100)
  })
  it('reads everything again when more types are added', async () => {
    hk.q.set(STEP, [one(200, 100)]); hk.q.set('HKQuantityTypeIdentifierRestingHeartRate', [one(200, 52)]); await ask(['Steps']); await ask(['RestingHeartRate'])
    expect(mem.facts.get(dateKey(addDays(today, -200)))).toMatchObject({ steps: 100, rhr: 52 })
  })
  it('stays empty after deleting until asked again', async () => {
    hk.q.set(STEP, [one(0, 100)]); await ask(['Steps']); await health.wipe(); await health.sync(); expect(mem.facts.size).toBe(0); await health.resume(); await health.sync(); expect(steps(0)).toBe(100)
  })
  it('calculates every day again after an update that changed the formulas', async () => {
    const H = 3_600_000, pulse = [1, 200].flatMap(ago => Array.from({ length: 60 }, (_, i) => { const t = addDays(today, -ago) + 10 * H + i * 60_000; return { start: t, end: t, v: 125 } })), day = (ago: number) => mem.facts.get(dateKey(addDays(today, -ago)))
    hk.q.set('HKQuantityTypeIdentifierHeartRate', pulse); hk.q.set('HKQuantityTypeIdentifierRestingHeartRate', [one(1, 55), one(200, 55)]); await ask(['HeartRate', 'RestingHeartRate']); const load = day(1).load; expect(load).toBeGreaterThan(60); expect(day(200).load).toBeCloseTo(load, 6)
    for (const f of mem.facts.values()) { delete f.v; f.load = 9 } mem.kv.delete('calc'); await health.prepare(); await health.sync(); expect(day(1)).toMatchObject({ v: CALC, load }); expect(day(200)).toMatchObject({ v: CALC, load }); hk.reads = 0; await health.prepare(); expect(hk.reads).toBe(0)
  })
  it('exports a file the app can import again', async () => {
    hk.q.set(STEP, [one(0, 100), one(40, 70)]); await ask(['Steps']); const j = JSON.parse(await health.exportAll([])); expect(j).toMatchObject({ format: 'kontur-export', hrv: 'sdnn' }); expect(j.days.length).toBe(41); expect(j.days[0].steps[0].v).toBe(70)
  })
})

describe('Apple Health routes', () => {
  const run = (id: string, ago: number, o: object = {}) => { const start = addDays(today, -ago) + 7 * 3_600_000, end = start + 30 * 60_000; hk.runs.push({ id, start, end, km: 5, ...o }); return line(start, 30, 5).map(p => ({ date: new Date(p.t), latitude: p.lat, longitude: p.lon, altitude: p.alt, horizontalAccuracy: 4, verticalAccuracy: 3 })) }
  const session = (ago: number) => mem.facts.get(dateKey(addDays(today, -ago)))?.workouts[0]
  it('reads each route once and calculates kilometres, height and outline from it', async () => {
    hk.routes.set('a', run('a', 1, { meta: { HKElevationAscended: { unit: 'm', quantity: 63 } } })); hk.routes.set('b', run('b', 100)); await ask(['ExerciseSession'])
    expect(session(1)).toMatchObject({ type: 'Run', route: 'yes', climbM: 63 }); expect(session(1).splits.length).toBe(5); expect(session(1).splits[2].sec).toBeGreaterThan(355); expect(session(1).splits[2].sec).toBeLessThan(365)
    expect(session(100).climbM).toBeGreaterThan(14); expect(session(100).shape.length).toBeGreaterThan(3); expect((await health.track('', 'a', false))!.lat.length).toBeGreaterThan(200)
    expect(hk.opened).toBe(2); await health.sync(); expect(hk.opened).toBe(2); expect(hk.disposed).toBeGreaterThanOrEqual(2)
  })
  it('looks again for a route that arrives after the session', async () => {
    const l = run('a', 0), r = hk.runs[0]; r.end = Date.now() - 60_000; r.start = r.end - 30 * 60_000; await ask(['ExerciseSession']); const day = dateKey(r.start), get = () => mem.facts.get(day)?.workouts[0]
    expect(get().route).toBeUndefined(); hk.routes.set('a', l.map((p, i) => ({ ...p, date: new Date(r.start + i * 5000) }))); await health.sync(); expect(get().route).toBe('yes')
  })
  it('remembers for good that an old session has no route', async () => { run('a', 5); await ask(['ExerciseSession']); expect(session(5).route).toBeUndefined(); const n = hk.opened; mem.kv.set('day', String(addDays(today, -1))); await health.sync(); expect(hk.opened).toBe(n) })
  it('does not look for routes indoors and leaves out pauses', async () => { run('a', 1, { meta: { HKIndoorWorkout: true }, sec: 1500 }); await ask(['ExerciseSession']); expect(session(1)).toMatchObject({ type: 'Treadmill run', movingSec: 1500 }); expect(hk.opened).toBe(0) })
})

describe('sessions from files with Apple Health', () => {
  const at = (ago: number) => addDays(today, -ago) + 8 * 3_600_000, file = (ago: number): ImportedSession => { const s = at(ago), e = s + 1_800_000; return { id: `own-${s / 1000}`, type: 'Run', name: `Run ${ago}`, start: s, end: e, distanceKm: 6, climbM: null, activeSec: null, kcal: null, source: 'Strava', hr: [], track: makeTrack(line(s, 30, 6), s, e) } }, day = (ago: number) => mem.facts.get(dateKey(addDays(today, -ago)))
  it('joins them at once, keeps them through every sync and gives the days back', async () => {
    hk.runs = [{ id: 'w', start: at(3), end: at(3) + 1_800_000, km: 5.8 }]; hk.q.set(STEP, [one(3, 40), one(50, 60)]); await ask(['ExerciseSession', 'Steps']); expect(day(3).workouts[0]).toMatchObject({ id: 'w', distanceKm: 5.8 })
    await imports.add([file(3), file(50)]); await health.imported(); expect(day(3).workouts).toMatchObject([{ also: 'w', name: 'Run 3', route: 'yes', distanceKm: 6 }]); expect(day(50).workouts[0]).toMatchObject({ name: 'Run 50', route: 'yes' }); await health.sync(); expect(await imports.open()).toEqual([])
    mem.kv.delete('day'); mem.kv.delete('week'); await health.sync(); expect([day(3).workouts[0].name, day(50).workouts[0].name, day(50).steps]).toEqual(['Run 3', 'Run 50', 60]); expect((await health.records(dateKey(addDays(today, -3)))).workouts[0].name).toBe('Run 3'); expect((await health.track('', file(50).id, false))!.t.length).toBeGreaterThan(300)
    await imports.forget(); await health.imported(); await health.sync(); expect(day(3).workouts[0]).toMatchObject({ id: 'w', distanceKm: 5.8 }); expect(day(50).workouts).toEqual([]); await journal.wipe()
  })
})
