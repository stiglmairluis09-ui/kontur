/** Routes: from raw GPS points to kilometres, pace, climbs and records, and the map underneath */
import { describe, expect, it } from 'vitest'
import { bestEfforts, bests, climb, course, dropAfter, emptyDay, halvesOf, inSquare, makeTrack, metres, scoreDays, sessionNotes, shapeOf, splitsOf, summarizeDay, summarizeWorkout, type RawPoint, type Sample, type Workout } from '../core/index'
import { decodeTile, GRID, gridX, gridY, tilesFor } from '../web/src/map/geo'
import { line } from './stubs/memdb'

const T = new Date(2026, 11, 22, 7).getTime(), H = 3_600_000, flat = (l: RawPoint[]) => l.map(p => ({ ...p, alt: 300 }))
const track = (l: RawPoint[], min = 30) => makeTrack(l, T, T + min * 60_000)!

describe('cleaning', () => {
  it('drops imprecise points and jumps', () => {
    const l: RawPoint[] = line(T, 30, 5); l[50] = { ...l[50], lat: l[50].lat + 0.05 }; l[80] = { ...l[80], acc: 200, lon: 12 }
    const k = track(l); expect(Math.max(...k.lat)).toBeLessThan(l[360].lat + 1e-5); expect(Math.max(...k.lon)).toBeLessThan(11.6)
  })
  it('gives no route for a treadmill or a handful of points', () => { expect(makeTrack(line(T, 30, 0.02), T, T + H)).toBeNull(); expect(makeTrack(line(T, 30, 5).slice(0, 5), T, T + H)).toBeNull(); expect(makeTrack([], T, T + H)).toBeNull() })
  it('keeps heights only when every point has one', () => { const l: RawPoint[] = line(T, 30, 5); expect(track(l).alt!.length).toBe(track(l).t.length); l[40] = { ...l[40], alt: null }; expect(track(l).alt).toBeNull() })
})
describe('distance and pace', () => {
  it('measures the distance to one percent', () => { const k = track(line(T, 30, 5)), c = course(k, null); expect(c.d.at(-1)! / 1000).toBeCloseTo(5, 1); expect(metres(50, 11, 51, 11)).toBeCloseTo(111_195, -1) })
  it('follows the distance of the watch, but not a wrong one', () => { const k = track(line(T, 30, 5)); expect(course(k, 5.2).d.at(-1)).toBeCloseTo(5200, 0); expect(course(k, 9).d.at(-1)! / 1000).toBeCloseTo(5, 1) })
  it('splits add up to the whole and share its pace', () => {
    const k = track(line(T, 30, 5.4)), c = course(k, 5.4), s = splitsOf(k, c, []); expect(s.map(q => q.km)).toEqual([1, 1, 1, 1, 1, 0.4]); expect(s.reduce((a, q) => a + q.sec, 0)).toBeCloseTo(1800, -1); for (const q of s) expect(q.sec / q.km).toBeCloseTo(1800 / 5.4, -1)
  })
  it('takes standing still out of the moving time', () => {
    const a = line(T, 10, 2), hold = Array.from({ length: 60 }, (_, i) => ({ ...a.at(-1)!, t: a.at(-1)!.t + (i + 1) * 5000 })), b = line(hold.at(-1)!.t + 5000, 10, 2, a.at(-1)!.lat), k = track([...a, ...hold, ...b]), c = course(k, 4)
    expect(c.moving.at(-1)).toBeGreaterThan(1180); expect(c.moving.at(-1)).toBeLessThan(1240); expect((k.t.at(-1)! - k.t[0]) / 1000).toBeGreaterThan(1490)
  })
  it('finds the fastest kilometre wherever it lies', () => {
    const a = line(T, 12, 2), b = line(a.at(-1)!.t + 5000, 5, 1, a.at(-1)!.lat), c = line(b.at(-1)!.t + 5000, 12, 2, b.at(-1)!.lat), k = track([...a, ...b, ...c]), r = bests(k, course(k, 5), [1, 5, 10])
    expect(r['1']).toBeGreaterThan(292); expect(r['1']).toBeLessThan(312); expect(r['10']).toBeUndefined(); expect(r['5']).toBeGreaterThan(r['1'] * 5)
  })
  it('compares the two halves', () => { const a = line(T, 12, 2), b = line(a.at(-1)!.t + 5000, 10, 2, a.at(-1)!.lat), k = track([...a, ...b]), [p, q] = halvesOf(k, course(k, 4), [])!; expect(p.paceSec).toBeCloseTo(360, -1); expect(q.paceSec).toBeCloseTo(300, -1) })
})
describe('climbs and shapes', () => {
  it('counts climbs and ignores noise', () => { expect(climb(Array.from({ length: 300 }, (_, i) => 300 + (i % 2)))).toBe(0); expect(climb([300, 310, 320, 315, 330])).toBe(35); expect(climb(null)).toBeNull() })
  it('draws the outline with north up and few points', () => {
    const k = track(line(T, 30, 5)), p = inSquare(k); expect(p[0][1]).toBeCloseTo(100, 3); expect(p.at(-1)![1]).toBeCloseTo(0, 3)
    const loop = track(Array.from({ length: 700 }, (_, i) => ({ t: T + i * 5000, lat: 50 + 0.01 * Math.sin(i / 111) + 0.0008 * Math.sin(i / 4), lon: 11 + 0.015 * Math.cos(i / 111) })), 60), s = shapeOf(loop); expect(s.length).toBeLessThanOrEqual(112); expect(Math.min(...s)).toBeGreaterThanOrEqual(0); expect(Math.max(...s)).toBeLessThanOrEqual(100)
  })
  it('reads the fall in heart rate only from real readings', () => { const hr: Sample[] = [{ t: T, v: 170 }, { t: T + 60_000, v: 142 }]; expect(dropAfter(hr, T)).toBe(28); expect(dropAfter([hr[0], { t: T + 300_000, v: 90 }], T)).toBeNull(); expect(dropAfter([hr[1]], T)).toBeNull() })
})
describe('a session', () => {
  const w = (o: Partial<Workout> = {}): Workout => ({ id: 'w', type: 'Run', start: T, end: T + 30 * 60_000, source: 's', kcal: null, distanceKm: 5, ...o }), hr = Array.from({ length: 360 }, (_, i) => ({ t: T + i * 5000, v: 150 })), r = { hr, steps: [{ start: T - 5 * 60_000, end: T + 5 * 60_000, v: 1600 }, { start: T + 5 * 60_000, end: T + 30 * 60_000, v: 4000 }] }
  it('works without a route', () => expect(summarizeWorkout(w(), r, 50, 190)).toMatchObject({ distanceKm: 5, movingSec: 1800, steps: 4800, splits: [], shape: null, halves: null, avgHr: 150 }))
  it('prefers what the watch measured over GPS', () => { const k = track(line(T, 30, 5)); expect(summarizeWorkout(w({ climbM: 7 }), r, 50, 190, k)).toMatchObject({ climbM: 7, distanceKm: 5, route: 'yes' }); expect(summarizeWorkout(w({ distanceKm: null }), r, 50, 190, k).distanceKm).toBeCloseTo(5, 1) })
  it('distinguishes "no route" from "not asked yet"', () => { expect(summarizeWorkout(w({ route: 'ask' }), r, 50, 190).route).toBe('ask'); expect(summarizeWorkout(w({ route: 'ask' }), r, 50, 190, null).route).toBeUndefined() })
  it('names a record only when it is one', () => {
    const goals = { sleepMin: 465, steps: 9000, activeKcal: 600, activeMin: 45 }, day = (i: number, min: number) => { const t = new Date(2026, 10, 1 + i).getTime(), a = t + 7 * H; return summarizeDay({ ...emptyDay(t), workouts: [w({ id: `w${i}`, start: a, end: a + min * 60_000 })] }, { rhr: 50, hrv: null, maxHr: 190 }, a + 1e8, { [`w${i}`]: makeTrack(flat(line(a, min, 5)), a, a + min * 60_000) }) }
    const D = scoreDays([day(0, 30), day(2, 29), day(4, 31), day(6, 27), day(8, 28)], goals), n = (i: number) => sessionNotes(D, D[i], D[i].workouts[0]).map(q => q.id); expect(n(3)).toContain('best'); expect(n(4)).not.toContain('best')
    expect(bestEfforts(D, 'run').find(b => b.km === '5')).toMatchObject({ i: 0, day: D[3] })
  })
})

/* A minimal writer for vector tiles, so that the reader is checked against the format and not against itself */
const vi = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...vi(Math.floor(n / 128))]), len = (tag: number, b: number[]) => [...vi((tag << 3) | 2), ...vi(b.length), ...b], str = (tag: number, s: string) => len(tag, [...new TextEncoder().encode(s)]), zig = (n: number) => (n < 0 ? -2 * n - 1 : 2 * n)
function geometry(rings: [number, number][][], close: boolean) { const o: number[] = []; let x = 0, y = 0; for (const r of rings) { r.forEach(([a, b], i) => { if (i === 0) o.push(9); if (i === 1) o.push(((r.length - 1) << 3) | 2); o.push(zig(a - x), zig(b - y)); x = a; y = b }); if (close) o.push(15) } return o.flatMap(vi) }
function layer(name: string, feats: { type: number; tags: Record<string, string>; rings: [number, number][][] }[]) {
  const keys = [...new Set(feats.flatMap(f => Object.keys(f.tags)))], vals = [...new Set(feats.flatMap(f => Object.values(f.tags)))]
  return len(3, [...str(1, name), ...feats.flatMap(f => len(2, [...len(2, Object.entries(f.tags).flatMap(([k, v]) => [...vi(keys.indexOf(k)), ...vi(vals.indexOf(v))])), ...vi(3 << 3), ...vi(f.type), ...len(4, geometry(f.rings, f.type === 3))])), ...keys.flatMap(k => str(3, k)), ...vals.flatMap(v => len(4, str(1, v))), ...vi(5 << 3), ...vi(4096), ...vi(15 << 3), ...vi(2)])
}
describe('map tiles', () => {
  const x = Math.floor(gridX(11.57) / 4096), y = Math.floor(gridY(49.95) / 4096), town = 'Bayreuth'
  it('places everything on the grid of the route', () => {
    const g = decodeTile(new Uint8Array([...layer('transportation', [{ type: 2, tags: { class: 'path' }, rings: [[[0, 0], [100, -20], [4096, 4096]]] }, { type: 2, tags: { class: 'primary', brunnel: 'tunnel' }, rings: [[[0, 0], [9, 9]]] }]), ...layer('landcover', [{ type: 3, tags: { class: 'wood' }, rings: [[[10, 10], [500, 10], [500, 500]]] }]), ...layer('place', [{ type: 1, tags: { class: 'town', name: town }, rings: [[[2048, 1024]]] }]), ...layer('mountain_peak', [{ type: 1, tags: { class: 'peak' }, rings: [[[1, 1]]] }])]), 14, x, y)
    expect(Array.from(g.lines.road3![0])).toEqual([x * 4096, y * 4096, x * 4096 + 100, y * 4096 - 20, (x + 1) * 4096, (y + 1) * 4096]); expect(g.lines.road0).toBeUndefined(); expect(g.fills.green!.length).toBe(1); expect(g.labels).toEqual([{ x: x * 4096 + 2048, y: y * 4096 + 1024, name: town, rank: 1 }])
  })
  it('scales coarser tiles and reports broken ones', () => { const g = decodeTile(new Uint8Array(layer('waterway', [{ type: 2, tags: { class: 'river' }, rings: [[[0, 0], [1, 1]]] }])), 12, 5, 6); expect(Array.from(g.lines.river![0])).toEqual([5 * 16384, 6 * 16384, 5 * 16384 + 4, 6 * 16384 + 4]); expect(() => decodeTile(new Uint8Array([26, 200, 1, 10]), 14, x, y)).toThrow() })
  it('covers an area with few tiles', () => {
    const b = (r: number) => tilesFor([gridX(11.57) - r, gridY(49.95) - r, gridX(11.57) + r, gridY(49.95) + r]); expect(b(3000).every(t => t.z === 14)).toBe(true); expect(b(3000).length).toBeLessThanOrEqual(9); expect(b(200_000).length).toBeLessThanOrEqual(12); expect(b(200_000)[0].z).toBeLessThan(12)
    for (const t of b(200_000)) { expect(t.x).toBeGreaterThanOrEqual(0); expect(t.x).toBeLessThan(2 ** t.z) } expect(gridX(180)).toBe(GRID); expect(gridY(0)).toBeCloseTo(GRID / 2, 3)
  })
})
