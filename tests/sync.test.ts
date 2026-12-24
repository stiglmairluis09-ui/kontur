/** Runs the real sync code against a fake Health Connect and an in-memory store. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const hc = vi.hoisted(() => ({ records: new Map<string, any[]>(), granted: new Set<string>(), log: [] as any[], cursor: 0, tokens: new Map<string, { types: string[]; at: number }>(), expired: false, fail: 0, reads: [] as string[], routes: new Map<string, any[]>(), all: false, refuse: false, asked: 0, opened: 0 }))

// Like the real library, the list of rights leaves out the one for older data. Only the system knows it.
vi.mock('react-native', () => ({ Platform: { OS: 'android', Version: 34 }, PermissionsAndroid: { check: async (p: string) => p === 'android.permission.health.READ_HEALTH_DATA_HISTORY' && hc.granted.has('ReadHealthDataHistory') } }))
vi.mock('react-native-health-connect', () => ({
  SdkAvailabilityStatus: { SDK_UNAVAILABLE: 1, SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: 2, SDK_AVAILABLE: 3 }, FeatureStatus: { UNAVAILABLE: 1, AVAILABLE: 2 }, HealthConnectFeature: { READ_HEALTH_DATA_IN_BACKGROUND: 1, SKIN_TEMPERATURE: 2, READ_HEALTH_DATA_HISTORY: 4 },
  getSdkStatus: async () => 3, initialize: async () => true, getFeatureStatus: async () => 2, openHealthConnectSettings: () => {},
  getGrantedPermissions: async () => [...hc.granted].filter(t => t !== 'ReadHealthDataHistory').map(recordType => ({ accessType: 'read', recordType })), requestPermission: async (l: any[]) => { l.forEach(p => hc.granted.add(p.recordType)); return l },
  readRecord: async (type: string, id: string) => { hc.opened++; const r = (hc.records.get(type) ?? []).find(q => q.metadata.id === id); if (!r) throw new Error('not found'); return hc.all && hc.routes.has(id) ? { ...r, exerciseRoute: { type: 'DATA', route: hc.routes.get(id) } } : r },
  requestExerciseRoute: async (id: string) => { hc.asked++; if (hc.refuse) throw new Error('Request to access exercise route denied'); return hc.routes.get(id) },
  readRecords: async (type: string, o: any) => {
    if (hc.fail > 0) { hc.fail--; throw new Error('API call quota exceeded') }
    hc.reads.push(type)
    const a = Date.parse(o.timeRangeFilter.startTime), b = Date.parse(o.timeRangeFilter.endTime), all = (hc.records.get(type) ?? []).filter(r => { const s = Date.parse(r.startTime ?? r.time); return s >= a && s < b }), i = Number(o.pageToken ?? 0)
    return { records: all.slice(i, i + 5), pageToken: i + 5 < all.length ? String(i + 5) : undefined }
  },
  getChanges: async (q: any) => {
    if (!q.changesToken) { const t = `t${++hc.cursor}`; hc.tokens.set(t, { types: q.recordTypes, at: hc.log.length }); return { upsertionChanges: [], deletionChanges: [], nextChangesToken: t, changesTokenExpired: false, hasMore: false } }
    if (hc.expired) { hc.expired = false; return { upsertionChanges: [], deletionChanges: [], nextChangesToken: '', changesTokenExpired: true, hasMore: false } }
    const k = hc.tokens.get(q.changesToken)!, l = hc.log.slice(k.at).filter(c => k.types.includes(c.type)), t = `t${++hc.cursor}`; hc.tokens.set(t, { types: k.types, at: hc.log.length })
    return { upsertionChanges: l.filter(c => c.record).map(c => ({ record: { ...c.record, recordType: c.type } })), deletionChanges: l.filter(c => c.gone).map(c => ({ recordId: c.gone })), nextChangesToken: t, changesTokenExpired: false, hasMore: false }
  },
}))
vi.mock('../mobile/src/db', () => import('./stubs/memdb'))
import * as health from '../mobile/src/health.android'
import { addDays, CALC, dateKey, dayStartOf, makeTrack, parseExport, type ImportedSession } from '../core/index'
import * as imports from '../mobile/src/imports'
import * as journal from '../mobile/src/journal'
import { line, mem, wipe } from './stubs/memdb'

const today = dayStartOf(Date.now()), step = (id: string, daysAgo: number, count: number) => { const s = addDays(today, -daysAgo); return { startTime: new Date(s).toISOString(), endTime: new Date(s + 60_000).toISOString(), count, metadata: { id, dataOrigin: 'watch' } } }
const steps = (ago: number) => mem.facts.get(dateKey(addDays(today, -ago)))?.steps ?? null
beforeEach(() => { hc.records.clear(); hc.granted.clear(); hc.log = []; hc.tokens.clear(); hc.expired = false; hc.fail = 0; hc.reads = []; hc.routes.clear(); hc.all = hc.refuse = false; hc.asked = hc.opened = 0; void wipe() })

describe('sync', () => {
  it('does nothing without permission', async () => { await health.sync(); expect(mem.kv.has('lastSync')).toBe(false); expect(await health.facts()).toEqual([]) })
  it('imports 30 days, and a year once older data is allowed', async () => {
    hc.records.set('Steps', Array.from({ length: 200 }, (_, i) => step(`s${i}`, i, 1000 + i))); hc.granted.add('Steps')
    await health.sync(); expect(steps(0)).toBe(1000); expect(steps(28)).toBe(1028); expect(steps(60)).toBeNull()
    hc.granted.add('ReadHealthDataHistory'); await health.sync(); expect(steps(60)).toBe(1060); expect(steps(199)).toBe(1199); expect((await health.facts()).length).toBeGreaterThanOrEqual(200)
  })
  it('applies new, changed and deleted records without a new import', async () => {
    hc.records.set('Steps', [step('a', 1, 500), step('b', 2, 700)]); hc.granted.add('Steps'); await health.sync(); hc.reads = []
    hc.log.push({ type: 'Steps', record: step('a', 1, 900) }, { type: 'Steps', gone: 'b' }, { type: 'Steps', record: step('c', 0, 50) }); await health.sync()
    expect([steps(1), steps(2), steps(0)]).toEqual([900, null, 50]); expect(hc.reads).toEqual([])
  })
  it('recovers from an expired token, including deletions', async () => {
    hc.records.set('Steps', [step('a', 1, 500), step('b', 0, 700)]); hc.granted.add('Steps'); await health.sync()
    hc.records.set('Steps', [step('b', 0, 800)]); hc.expired = true; await health.sync(); expect([steps(1), steps(0)]).toEqual([null, 800])
  })
  it('removes data when a permission is withdrawn', async () => {
    hc.records.set('Steps', [step('a', 1, 500)]); hc.granted.add('Steps').add('HeartRate'); await health.sync(); hc.granted.delete('Steps'); await health.sync(); expect(steps(1)).toBeNull()
  })
  it('waits and retries when Health Connect limits reads', async () => { vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 }); hc.records.set('Steps', [step('a', 1, 500)]); hc.granted.add('Steps'); hc.fail = 2; await health.sync(); vi.useRealTimers(); expect(steps(1)).toBe(500) }, 20000)
  it('stays empty after deleting everything until asked again', async () => {
    hc.records.set('Steps', [step('a', 1, 500)]); hc.granted.add('Steps'); await health.sync(); await health.wipe(); await health.sync(); expect(mem.rec.size).toBe(0)
    await health.resume(); await health.sync(); expect(steps(1)).toBe(500)
  })
  it('calculates the last days at once and the rest with the next sync after an update that changed the formulas', async () => {
    const pulse = (ago: number) => { const t = addDays(today, -ago) + 36_000_000; return { startTime: new Date(t).toISOString(), endTime: new Date(t + 3_600_000).toISOString(), samples: Array.from({ length: 60 }, (_, i) => ({ time: new Date(t + i * 60_000).toISOString(), beatsPerMinute: 125 })), metadata: { id: `h${ago}`, dataOrigin: 'watch' } } }, rest = (ago: number) => ({ time: new Date(addDays(today, -ago) + 1000).toISOString(), beatsPerMinute: 55, metadata: { id: `r${ago}`, dataOrigin: 'watch' } })
    const day = (ago: number) => mem.facts.get(dateKey(addDays(today, -ago))), days = [1, 2, 3, 5, 8, 11, 14, 17, 20, 23]; hc.records.set('HeartRate', days.map(pulse)); hc.records.set('RestingHeartRate', days.map(rest)); hc.granted.add('HeartRate').add('RestingHeartRate'); await health.sync(); const load = day(1).load; expect(load).toBeGreaterThan(60)
    for (const f of mem.facts.values()) { delete f.v; f.load = 9 } mem.kv.delete('calc'); hc.reads = []; await health.prepare(); expect(day(1)).toMatchObject({ v: CALC, load }); expect(day(23).load).toBe(9); await health.sync(); expect(day(23)).toMatchObject({ v: CALC, load }); expect(hc.reads).toEqual([])
  })
  it('shares one run between parallel calls', async () => { hc.records.set('Steps', [step('a', 1, 500)]); hc.granted.add('Steps'); await Promise.all([health.sync(), health.sync()]); expect(hc.reads.length).toBe(3) })
})

describe('routes', () => {
  const run = (id: string, ago: number, type = 'CONSENT_REQUIRED') => { const s = addDays(today, -ago) + 7 * 3_600_000; hc.routes.set(id, line(s, 30, 5).map(p => ({ time: new Date(p.t).toISOString(), latitude: p.lat, longitude: p.lon, altitude: { inMeters: p.alt }, horizontalAccuracy: { inMeters: 5 } }))); return { startTime: new Date(s).toISOString(), endTime: new Date(s + 30 * 60_000).toISOString(), exerciseType: 56, segments: [], exerciseRoute: { type, route: type === 'DATA' ? hc.routes.get(id) : [] }, metadata: { id, dataOrigin: 'watch' } } }
  const session = (ago: number) => mem.facts.get(dateKey(addDays(today, -ago)))?.workouts[0]
  it('asks for a private route only when you open the session, and keeps it', async () => {
    hc.records.set('ExerciseSession', [run('a', 1), run('b', 2)]); hc.granted.add('ExerciseSession'); await health.sync()
    expect(session(1)).toMatchObject({ type: 'Run', route: 'ask', shape: null, splits: [] }); expect(hc.asked).toBe(0); expect(await health.track('', 'a', false)).toBeNull()
    const k = await health.track('', 'a', true); expect(k!.t.length).toBeGreaterThan(200); expect(session(1)).toMatchObject({ route: 'yes' }); expect(session(1).splits.length).toBe(5); expect(session(1).distanceKm).toBeCloseTo(5, 1)
    expect(session(2).route).toBe('ask'); await health.track('', 'a', true); expect(hc.asked).toBe(1)
  })
  it('reads all routes once you allowed all of them', async () => {
    hc.records.set('ExerciseSession', [run('a', 1), run('b', 2), run('c', 9)]); hc.granted.add('ExerciseSession'); await health.sync(); expect(hc.opened).toBe(1)
    hc.all = true; await health.track('', 'a', true); await vi.waitFor(() => expect(session(9).route).toBe('yes')); expect(session(2).route).toBe('yes'); expect(hc.asked).toBe(1)
  })
  it('says so when you decline and leaves everything as it was', async () => {
    hc.records.set('ExerciseSession', [run('a', 1)]); hc.granted.add('ExerciseSession'); await health.sync(); hc.refuse = true
    await expect(health.track('', 'a', true)).rejects.toThrow('You did not allow this route.'); expect(session(1).route).toBe('ask'); expect(mem.tracks.size).toBe(0)
  })
  it('takes open routes as they come, forgets them with their session and exports them', async () => {
    hc.records.set('ExerciseSession', [run('a', 1, 'DATA')]); hc.granted.add('ExerciseSession'); await health.sync(); expect(session(1).route).toBe('yes')
    const f = parseExport(await health.exportAll([{ date: '2026-12-01', tags: ['sauna'], feel: 4 }])); expect(Object.keys(f.tracks!)).toEqual(['a']); expect(f.journal).toEqual([{ date: '2026-12-01', tags: ['sauna'], feel: 4 }])
    hc.log.push({ type: 'ExerciseSession', gone: 'a' }); await health.sync(); expect(mem.tracks.size).toBe(0); expect(session(1)).toBeUndefined()
  })
  it('leaves pauses out of the duration', async () => {
    const r = run('a', 1, 'NO_DATA'), t = Date.parse(r.startTime); r.segments = [{ segmentType: 39, startTime: new Date(t + 600_000).toISOString(), endTime: new Date(t + 900_000).toISOString(), repetitions: 0 }] as never[]
    hc.records.set('ExerciseSession', [r]); hc.granted.add('ExerciseSession'); await health.sync(); expect(session(1).movingSec).toBe(25 * 60); expect(session(1).route).toBeUndefined()
  })
})

describe('sessions from files with Health Connect', () => {
  it('joins them at once and gives the days back', async () => {
    const at = addDays(today, -5) + 8 * 3_600_000, file: ImportedSession = { id: `own-${at / 1000}`, type: 'Run', name: 'Park', start: at, end: at + 1_800_000, distanceKm: 6, climbM: null, activeSec: null, kcal: null, source: 'Strava', hr: [], track: makeTrack(line(at, 30, 6), at, at + 1_800_000) }, day = () => mem.facts.get(dateKey(addDays(today, -5)))
    hc.records.set('Steps', [step('a', 5, 500)]); hc.granted.add('Steps'); await health.sync(); await imports.add([file]); await health.imported(); expect(day()).toMatchObject({ steps: 500, workouts: [{ name: 'Park', route: 'yes' }] }); expect((await health.records(dateKey(addDays(today, -5)))).workouts[0].name).toBe('Park'); expect((await health.track('', file.id, false))!.t.length).toBeGreaterThan(300)
    await health.setMaxHr(180); expect(day().workouts[0].name).toBe('Park'); expect(Object.keys(parseExport(await health.exportAll([])).tracks!)).toEqual([file.id]); await imports.forget(); await health.imported(); expect(day()).toMatchObject({ steps: 500, workouts: [] }); await journal.wipe()
  })
})
