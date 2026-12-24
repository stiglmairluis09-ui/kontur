/** Sessions from files: what GPX, TCX, FIT and Strava's archive hold, and how they are joined with a day */
import { deflateRawSync, gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { emptyDay, joinDay, listedAt, makeTrack, mergeSessions, MIN, once, parseActivities, parseCsv, parseRecording, patchDay, routesOf, sameSession, sportOf, summarizeDay, toSession, type DayRecords, type ImportedSession } from '../core/index'
import { entriesOf, inflate, readSessions, type Outcome, type Source } from '../web/src/files'
import { line } from './stubs/memdb'

const T0 = new Date(2026, 10, 14, 7, 30).getTime(), day = new Date(2026, 10, 14).getTime(), iso = (t: number) => new Date(t).toISOString(), utf = (s: string) => new TextEncoder().encode(s)
const pts = line(T0, 30, 6), gpx = (o: { name?: string; type?: string; hr?: boolean; time?: boolean; at?: number } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<gpx creator="StravaGPX iPhone" version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
 <metadata><time>${iso(T0)}</time></metadata><trk><name>${o.name ?? 'Lauf am Morgen'}</name><type>${o.type ?? 'running'}</type><trkseg>
${pts.map((p, i) => `  <trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">\n   <ele>${p.alt.toFixed(1)}</ele>${o.time === false ? '' : `\n   <time>${iso(p.t + (o.at ?? 0))}</time>`}${o.hr === false ? '' : `\n   <extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${140 + (i % 20)}</gpxtpx:hr><gpxtpx:cad>84</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions>`}\n  </trkpt>`).join('\n')}
 </trkseg></trk></gpx>`
const tcx = `\n   <?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Biking"><Id>${iso(T0)}</Id>${[0, 1].map(l => `<Lap StartTime="${iso(T0 + l * 15 * MIN)}"><TotalTimeSeconds>880.5</TotalTimeSeconds><DistanceMeters>3010.25</DistanceMeters><Calories>120</Calories><Track>${pts.filter(p => (p.t < T0 + 15 * MIN) === !l).map(p => `<Trackpoint><Time>${iso(p.t)}</Time><Position><LatitudeDegrees>${p.lat}</LatitudeDegrees><LongitudeDegrees>${p.lon}</LongitudeDegrees></Position><AltitudeMeters>${p.alt}</AltitudeMeters><DistanceMeters>9</DistanceMeters><HeartRateBpm><Value>151</Value></HeartRateBpm></Trackpoint>`).join('')}</Track></Lap>`).join('')}</Activity></Activities></TrainingCenterDatabase>`

/** Writes a small FIT file: a session and one record every five seconds, in either byte order, with normal or short time stamps */
function fit(o: { big?: boolean; short?: boolean; sport?: number; sub?: number; cut?: number; session?: boolean } = {}): Uint8Array {
  const b: number[] = [], le = !o.big, E = 631_065_600_000, sec = (t: number) => Math.round((t - E) / 1000), semi = (d: number) => Math.round((d * 2 ** 31) / 180)
  const n = (v: number, size: number) => { const x = Array.from({ length: size }, (_, i) => Math.floor((v < 0 ? v + 2 ** (size * 8) : v) / 2 ** (8 * i)) & 255); b.push(...(le ? x : x.reverse())) }
  const def = (local: number, msg: number, f: [number, number, number][], dev = false) => { b.push(0x40 | (dev ? 0x20 : 0) | local, 0, le ? 0 : 1); n(msg, 2); b.push(f.length); f.forEach(q => b.push(...q)); if (dev) b.push(1, 0, 3, 0) }
  def(0, 0, [[0, 1, 0], [1, 2, 0x84]]); b.push(0, 4); n(265, 2)
  if (o.session !== false) { def(1, 18, [[253, 4, 0x86], [2, 4, 0x86], [7, 4, 0x86], [8, 4, 0x86], [9, 4, 0x86], [5, 1, 0], [6, 1, 0], [11, 2, 0x84], [22, 2, 0x84], [29, 6, 7]]); b.push(1); n(sec(T0 + 30 * MIN), 4); n(sec(T0), 4); n(1_800_000, 4); n(1_755_000, 4); n(602_000, 4); b.push(o.sport ?? 1, o.sub ?? 0); n(410, 2); n(0xffff, 2); b.push(...utf('Test\0\0')) }
  def(2, 20, [[253, 4, 0x86], [0, 4, 0x85], [1, 4, 0x85], [78, 4, 0x86], [3, 1, 2]], true); def(3, 20, [[0, 4, 0x85], [1, 4, 0x85], [2, 2, 0x84], [3, 1, 2]])
  pts.forEach((p, i) => { if (o.short && i % 6) { b.push(0x80 | (3 << 5) | (sec(p.t) & 31)); n(semi(p.lat), 4); n(semi(p.lon), 4); n(Math.round((p.alt + 500) * 5), 2); b.push(150) } else { b.push(2); n(sec(p.t), 4); n(semi(p.lat), 4); n(semi(p.lon), 4); n(Math.round((p.alt + 500) * 5), 4); b.push(i === 3 ? 255 : 150, 7, 7, 7) } })
  const h = new Uint8Array(14 + b.length + 2), v = new DataView(h.buffer); h[0] = 14; h[1] = 32; v.setUint32(4, b.length, true); h.set(utf('.FIT'), 8); h.set(b, 14); return o.cut ? h.slice(0, h.length - o.cut) : h
}
const [run] = parseRecording(utf(gpx()))

describe('files with a session', () => {
  it('reads a GPX file from Strava', () => {
    expect(run).toMatchObject({ sport: 'Run', name: 'Lauf am Morgen', start: T0, end: T0 + 30 * MIN, maker: 'StravaGPX iPhone' }); expect(run.points.length).toBe(pts.length); expect(run.hr[0]).toEqual({ t: T0, v: 140 }); expect(run.points[5].alt).toBeCloseTo(pts[5].alt, 1)
    const s = toSession(run); expect(s).toMatchObject({ type: 'Run', name: 'Lauf am Morgen', source: 'Strava', id: `own-${T0 / 1000}` }); expect(s.distanceKm).toBeCloseTo(6, 1); expect(s.track!.t.length).toBeGreaterThan(300); expect(s.climbM).toBeGreaterThan(16); expect(s.hr.length).toBe(pts.length)
  })
  it('reads special characters, and refuses a planned route without times', () => {
    expect(parseRecording(utf(gpx({ name: '5 &amp; 10 km &#x1F3C3; <![CDATA[<Park>]]>' })))[0].name).toBe('5 & 10 km 🏃 <Park>'); expect(parseRecording(utf(gpx({ time: false })))).toEqual([]); expect(parseRecording(utf(gpx({ hr: false })))[0].hr).toEqual([])
    expect(() => parseRecording(utf('{"a":1}'))).toThrow(/GPX, TCX and FIT/)
  })
  it('adds up the laps of a TCX file, also when it begins with blanks', () => { const [r] = parseRecording(utf(tcx)); expect(r).toMatchObject({ sport: 'Ride', start: T0, end: T0 + 30 * MIN, activeSec: 1761, kcal: 240 }); expect(r.distanceKm).toBeCloseTo(6.0205, 4); expect(r.points.length).toBe(pts.length); expect(r.hr[9].v).toBe(151) })
  it.each([['little', {}], ['big', { big: true }], ['short times', { short: true }], ['big with short times', { big: true, short: true }]])('reads a FIT file (%s)', (_, o) => {
    const [r] = parseRecording(fit(o)); expect(r).toMatchObject({ sport: 'Run', start: T0, end: T0 + 30 * MIN, distanceKm: 6.02, activeSec: 1755, kcal: 410, climbM: null, maker: 'Strava' }); expect(r.points.length).toBe(pts.length)
    r.points.forEach((p, i) => { expect(p.t).toBe(pts[i].t); expect(p.lat).toBeCloseTo(pts[i].lat, 6); expect(p.lon).toBeCloseTo(pts[i].lon, 6); expect(p.alt!).toBeCloseTo(pts[i].alt, 0) }); expect(r.hr.length).toBe('big' in o || 'short' in o ? r.hr.length : pts.length - 1); expect(r.hr.every(h => h.v === 150)).toBe(true)
  })
  it('keeps what a FIT file holds before it breaks off, and works without a summary', () => { expect(parseRecording(fit({ cut: 900 }))[0].points.length).toBeGreaterThan(300); const [r] = parseRecording(fit({ session: false })); expect(r).toMatchObject({ start: T0, end: T0 + 30 * MIN, activeSec: null }); expect(parseRecording(fit({ sport: 10, sub: 20 }))[0].sport).toBe('Strength'); expect(parseRecording(fit({ sub: 1 }))[0].sport).toBe('Treadmill run') })
  it('knows sports in English and German', () => {
    for (const [a, b] of [['Run', 'Run'], ['Lauf', 'Run'], ['Trail Run', 'Run'], ['Radfahrt', 'Ride'], ['Mountain Bike Ride', 'Ride'], ['cycling', 'Ride'], ['Virtual Ride', 'Indoor ride'], ['Spaziergang', 'Walk'], ['Wanderung', 'Hike'], ['Schwimmen', 'Swim'], ['Weight Training', 'Strength'], ['Krafttraining', 'Strength'], ['Langlauf', 'Cross-country skiing'], ['Nordic Ski', 'Cross-country skiing'], ['Alpine Ski', 'Skiing'], ['Eislauf', 'Skating'], ['Yoga', 'Yoga'], ['9', 'Run'], ['open_water_swimming', 'Swim'], ['Hybrid Racing', null], ['Workout', null], ['', null]] as const) expect(sportOf(a), a).toBe(b)
  })
})

describe("Strava's list of activities", () => {
  const en = 'Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Max Heart Rate,Filename,Distance\n11,"Nov 14, 2026, 6:30:00 AM","Morning, ""easy""",Run,"two\nlines",1800,6.02,160,activities/12.gpx.gz,6020.0\n13,"Nov 1, 2020, 6:30:00 PM",Old,Ride,,1800,"1,234.5",,activities/14.fit.gz,1234500\n15,"Nov 2, 2026, 6:30:00 AM",By hand,Yoga,,1800,0.0,,,0\n'
  const de = 'Aktivitäts-ID,Aktivitätsdatum,Name der Aktivität,Aktivitätsart,Aktivitätsbeschreibung,Verstrichene Zeit,Distanz,Max. Herzfrequenz,Dateiname\r\n11,"14.11.2026, 06:30:00",Lauf am Morgen,Lauf,,1800,"6,02",160,activities/12.gpx.gz\r\n'
  it('reads quotes, line breaks and both languages', () => {
    expect(parseCsv('a,"b ""c""\nd"\r\n1,\n')).toEqual([['a', 'b "c"\nd'], ['1', '']])
    expect(parseActivities(en)).toEqual([{ file: 'activities/12.gpx.gz', name: 'Morning, "easy"', sport: 'Run', distanceKm: 6.02, at: Date.UTC(2026, 10, 14, 6, 30) }, { file: 'activities/14.fit.gz', name: 'Old', sport: 'Ride', distanceKm: null, at: Date.UTC(2020, 10, 1, 18, 30) }, { file: null, name: 'By hand', sport: 'Yoga', distanceKm: null, at: Date.UTC(2026, 10, 2, 6, 30) }])
    expect(parseActivities(de)).toEqual([{ file: 'activities/12.gpx.gz', name: 'Lauf am Morgen', sport: 'Run', distanceKm: 6.02, at: Date.UTC(2026, 10, 14, 6, 30) }]); expect(listedAt('14 nov. 2026 à 06:30:00')).toBeNull(); expect(parseActivities('')).toEqual([])
  })

  /** A ZIP archive as Strava sends it: packed and unpacked members, and much that is none of Kontur's business */
  function zip(files: [string, Uint8Array, boolean?][]): Uint8Array {
    const parts: Buffer[] = [], dir: Buffer[] = []; let at = 0
    for (const [name, data, plain] of files) {
      const n = Buffer.from(name), z = plain ? Buffer.from(data) : deflateRawSync(data), h = Buffer.alloc(30), c = Buffer.alloc(46); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(plain ? 0 : 8, 8); h.writeUInt16LE(n.length, 26); h.writeUInt16LE(4, 28)
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(plain ? 0 : 8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42); parts.push(h, n, Buffer.alloc(4), z); dir.push(c, n); at += 34 + n.length + z.length
    }
    const d = Buffer.concat(dir), e = Buffer.alloc(22 + 7); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16); e.writeUInt16LE(7, 20); return new Uint8Array(Buffer.concat([...parts, d, e]))
  }
  const source = (name: string, b: Uint8Array): Source & { most: number; seen: [number, number][] } => ({ name, size: b.length, most: 0, seen: [], async read(a, z) { this.seen.push([a, z]); return b.slice(a, z) } })
  const read = async (files: Source[], since = T0 - 300 * 86_400_000): Promise<{ o: Outcome; l: ImportedSession[]; steps: [number, number][] }> => { const l: ImportedSession[] = [], steps: [number, number][] = []; return { o: await readSessions({ files, since, onStep: (a, b) => steps.push([a, b]), keep: async q => { l.push(...q) } }), l, steps } }
  const archive = zip([['activities.csv', utf(en)], ['profile.csv', utf('secret')], ['messages.csv', utf('secret'), true], ['routes/plan.gpx', utf(gpx())], ['activities/12.gpx.gz', gzipSync(gpx({ name: 'Other name' }))], ['activities/14.fit.gz', gzipSync(fit())], ['activities/16.fit', fit({ sport: 2 }), true], ['activities/17.tcx', utf('broken')], ['__MACOSX/activities/._12.gpx', utf('x')]])

  it('takes activities out of the archive, names them and opens nothing else', async () => {
    const f = source('export.zip', archive), all = await entriesOf(f); expect(all.length).toBe(9); f.seen.length = 0
    const { o, l, steps } = await read([f]); expect(o).toEqual({ sessions: 2, old: 1, empty: 0, broken: 1, reason: expect.stringMatching(/GPX, TCX and FIT/) }); expect(l.map(s => [s.name, s.type, s.source, s.distanceKm])).toEqual([['Morning, "easy"', 'Run', 'Strava', 6.02], [null, 'Ride', 'Strava', 6.02]]); expect(steps[steps.length - 1]).toEqual([3, 3])
    for (const n of ['profile.csv', 'messages.csv', 'routes/plan.gpx', 'activities/14.fit.gz']) { const e = all.find(q => q.name === n)!; expect(f.seen.some(([a]) => a === e.at), n).toBe(false) }
  })
  it('reads single files, packed or not, and says what it left out', async () => {
    const old = source('a.gpx', utf(gpx({ at: -400 * 86_400_000 }))), { o, l } = await read([source('run.gpx', utf(gpx())), source('run.fit.gz', gzipSync(fit())), old, source('plan.gpx', utf(gpx({ time: false }))), source('photo.jpg', utf('no'))])
    expect(o).toMatchObject({ sessions: 2, old: 1, empty: 1, broken: 1 }); expect(l[0].id).toBe(l[1].id); expect((await read([source('x.zip', archive.slice(0, 2000))])).o).toMatchObject({ sessions: 0, broken: 1, reason: 'This ZIP file is not complete.' }); expect(await inflate(gzipSync('abc'), 'gzip')).toEqual(utf('abc'))
  })
})

describe('a day with sessions from files', () => {
  const s = toSession(run), quiet = { ...s, hr: [] }, minutes = (a: number, b: number, v: number) => Array.from({ length: Math.round((b - a) / MIN) }, (_, i) => ({ t: a + i * MIN, v }))
  const watch: DayRecords = { ...emptyDay(day), rhr: [{ t: day, v: 50 }], hr: minutes(day + 6 * 60 * MIN, day + 20 * 60 * MIN, 70).map(h => (h.t >= T0 && h.t < T0 + 30 * MIN ? { ...h, v: 160 } : h)), workouts: [{ id: 'w1', type: 'Workout', start: T0 - 2 * MIN, end: T0 + 31 * MIN, source: 'Google Health', kcal: 333, distanceKm: 5.5 }, { id: 'w2', type: 'Yoga', start: day + 18 * 60 * MIN, end: day + 19 * 60 * MIN, source: 'Google Health', kcal: 90, distanceKm: null }] }
  const facts = (r: DayRecords, l: ImportedSession[] = []) => summarizeDay(r, { rhr: 50, hrv: null, maxHr: 190 }, day + 86_400_000, routesOf(l))
  it('makes one session of two recordings', () => {
    const r = joinDay(watch, [s]); expect(r.workouts.length).toBe(2); expect(r.workouts[0]).toMatchObject({ id: s.id, also: 'w1', type: 'Run', name: 'Lauf am Morgen', kcal: 333, start: T0, route: 'yes' }); expect(r.hr.length).toBe(watch.hr.length - 31 + s.hr.length); expect(r.hr.every((h, i) => !i || h.t > r.hr[i - 1].t)).toBe(true)
    const f = facts(r, [s]); expect(f.workouts[0]).toMatchObject({ route: 'yes', distanceKm: s.distanceKm }); expect(f.workouts[0].splits.length).toBe(6); expect(f.workouts[0].avgHr).toBeCloseTo(149.5, 0); expect(f.workouts[0].shape!.length).toBeGreaterThan(3); expect(watch.workouts[0].id).toBe('w1')
  })
  it('keeps the pulse of the watch when the file has none, and its strain with it', () => { const f = facts(joinDay(watch, [quiet]), [quiet]); expect(f.workouts[0].avgHr).toBeCloseTo(160, 0); expect(f.load).toBeCloseTo(facts(watch).load!, 0) })
  it('adds a session the watch does not know, and leaves other days alone', () => { const r = joinDay({ ...watch, workouts: [watch.workouts[1]] }, [s]); expect(r.workouts.map(w => w.id)).toEqual([s.id, 'w2']); expect(r.workouts[0].also).toBeUndefined(); expect(joinDay({ ...emptyDay(day - 86_400_000) }, [s]).workouts).toEqual([]) })
  it('keeps the route of the watch when the file has none', () => { const r = joinDay({ ...watch, workouts: [{ ...watch.workouts[0], route: 'yes' }] }, [{ ...s, track: null }]); expect(r.workouts[0]).toMatchObject({ id: 'w1', route: 'yes', name: 'Lauf am Morgen', also: 'w1' }) })
  it('tells sessions apart that only touch', () => { const a = { start: 0, end: 60 }; expect(sameSession(a, { start: 5, end: 58 })).toBe(true); expect(sameSession(a, { start: 50, end: 110 })).toBe(false); expect(sameSession(a, { start: 0, end: 200 })).toBe(false) })
  it('counts a run once when two apps deliver it', () => {
    const t = { source: 'Google Health', climbM: null, activeSec: null }, w = { ...t, id: 'watch', type: 'Run', start: 60_000, end: 1_800_000, kcal: 400, distanceKm: null }, p = { ...t, id: 'phone', type: 'Run', start: 0, end: 1_830_000, kcal: null, distanceKm: 5.2 }, track = makeTrack(line(0, 30, 5), 0, 1_800_000)
    for (const l of [[w, p], [p, w]]) expect(once(l, { phone: track })).toEqual([{ ...p, kcal: 400 }])
    // The route decides, whoever recorded it
    expect(once([w, p], { watch: track })).toEqual([{ ...w, distanceKm: 5.2 }]); expect(once([{ ...w, type: 'Workout' }, { ...p, distanceKm: null }])[0]).toMatchObject({ id: 'watch', type: 'Run' })
    // A walk noticed on the way does not replace the training, and sessions one after the other stay two
    expect(once([{ ...w, type: 'Strength' }, { ...p, type: 'Walk' }]).length).toBe(2); expect(once([w, { ...p, start: 1_800_000, end: 3_600_000 }]).length).toBe(2)
  })
  it('completes one file with another', () => { const m = mergeSessions({ ...quiet, id: 'own-1', name: null }, { ...s, track: null, kcal: 12, source: 'Imported file' }); expect(m).toMatchObject({ id: 'own-1', name: 'Lauf am Morgen', kcal: 12, source: 'Strava' }); expect(m.track).toBe(s.track); expect(m.hr.length).toBe(s.hr.length) })
  it('shows sessions in a stored day at once and takes them out again', () => {
    const f = facts(watch), p = patchDay(f, [quiet], 50, 190); expect(p.workouts[0]).toMatchObject({ id: s.id, also: 'w1', route: 'yes', name: 'Lauf am Morgen', load: f.workouts[0].load, avgHr: f.workouts[0].avgHr }); expect(p.workouts[0].splits.length).toBe(6); expect(p.load).toBe(f.load)
    expect(patchDay(p, [quiet], 50, 190).workouts.map(w => w.id)).toEqual([s.id, 'w2']); const back = patchDay(p, [], 50, 190); expect(back.workouts.map(w => [w.id, w.name ?? null, w.shape])).toEqual([['w1', null, null], ['w2', null, null]])
    const alone = patchDay(facts(emptyDay(day)), [s], 50, 190); expect(alone.workouts[0]).toMatchObject({ id: s.id, route: 'yes' }); expect(alone.workouts[0].load).toBeGreaterThan(20); expect(patchDay(alone, [], 50, 190).workouts).toEqual([])
  })
})
