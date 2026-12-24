/**
 * Recorded sessions from files: GPX, TCX and FIT, as watches and sport apps such as Strava hand them out.
 * Pure functions on bytes and text that are already on the device. Missing values stay null.
 */
import { climb, makeTrack, metres, type RawPoint } from './track'
import type { Sample, Track } from './types'

/** One session as a file tells it */
export interface Recording { sport: string | null; name: string | null; start: number; end: number; distanceKm: number | null; climbM: number | null; activeSec: number | null; kcal: number | null; hr: Sample[]; points: RawPoint[]; maker: string | null }
/** One session from a file, ready to be joined with a day */
export interface ImportedSession { id: string; type: string; name: string | null; start: number; end: number; distanceKm: number | null; climbM: number | null; activeSec: number | null; kcal: number | null; source: string; hr: Sample[]; track: Track | null }

/* ---------- Sports ---------- */

const OLD: Record<string, string> = { 1: 'Ride', 4: 'Hike', 9: 'Run', 10: 'Walk' }
/** Order matters: "Langlauf" is skiing and "Eislauf" is skating, although both hold the German word for run. "Wanderung" even holds the English one. */
const SPORTS: [RegExp, string][] = [
  [/langlauf|nordic|cross.?country.?ski|backcountry|roller.?ski/, 'Cross-country skiing'], [/snow.?board/, 'Snowboarding'], [/snow.?shoe|schneeschuh/, 'Hike'], [/\bski|alpine/, 'Skiing'], [/skat|eislauf/, 'Skating'],
  [/treadmill|laufband/, 'Treadmill run'], [/(indoor|virtual|virtuell).{0,3}(cycl|ride|rad|bik)|spinning/, 'Indoor ride'], [/hik|wander|mountaineer/, 'Hike'], [/run|lauf|jog/, 'Run'], [/walk|spazier/, 'Walk'], [/ride|cycl|bik|radfahr|radtour/, 'Ride'],
  [/swim|schwimm/, 'Swim'], [/\brow|virtual.?row|ruder/, 'Rowing'], [/weight|strength|kraft|gewicht/, 'Strength'], [/hiit|high.?intensity/, 'HIIT'], [/yoga/, 'Yoga'], [/pilates/, 'Pilates'], [/elliptic|crosstrainer/, 'Elliptical'], [/stair|floor.?climb|treppe/, 'Stairs'],
  [/climb|kletter/, 'Climbing'], [/soccer|fu(ß|ss)ball/, 'Football'], [/table.?tennis|tischtennis/, 'Table tennis'], [/tennis/, 'Tennis'], [/badminton/, 'Badminton'], [/squash/, 'Squash'], [/golf/, 'Golf'], [/cross.?fit/, 'Cross training'], [/kaya|kaja|canoe|kanu|paddl/, 'Paddling'], [/box/, 'Boxing'], [/basketball/, 'Basketball'],
]
/** The name Kontur uses for a sport. Null when the text names none. */
export function sportOf(s: string | null | undefined): string | null { const t = (s ?? '').trim().toLowerCase().replace(/_/g, ' '); return OLD[t] ?? SPORTS.find(([r]) => r.test(t))?.[1] ?? null }

/* ---------- XML: GPX and TCX ---------- */

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const plain = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => { const c = h ? parseInt(h, 16) : d ? +d : 0; return c ? (c <= 0x10ffff ? String.fromCodePoint(c) : '') : ENTITY[n] ?? m }).trim()
const text = (s: string, tag: string) => { const m = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`).exec(s); return m ? plain(m[1]) || null : null }
const num = (x: string | null | undefined) => { if (x == null || x === '') return null; const n = Number(x); return Number.isFinite(n) ? n : null }
const at = (s: string | null) => (s ? Date.parse(s) : NaN)
const pulse = (l: Sample[]) => l.filter(h => h.v >= 25 && h.v <= 250).sort((a, b) => a.t - b.t)
const span = (times: number[]): [number, number] | null => { let a = Infinity, b = -Infinity; for (const t of times) { if (t < a) a = t; if (t > b) b = t } return b > a ? [a, b] : null }

export function parseGpx(xml: string): Recording[] {
  const head = /<gpx\b[^>]*>/.exec(xml)?.[0] ?? '', first = xml.search(/<(?:\w+:)?trkpt\b/), trk = xml.slice(Math.max(0, xml.search(/<(?:\w+:)?trk[\s>]/)), first < 0 ? undefined : first), points: RawPoint[] = [], hr: Sample[] = [], times: number[] = []
  for (const [, a, b = ''] of xml.matchAll(/<(?:\w+:)?trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?trkpt>)/g)) {
    const t = at(text(b, 'time')); if (!Number.isFinite(t)) continue
    const lat = num(/\blat\s*=\s*["']([^"']+)/.exec(a)?.[1]), lon = num(/\blon\s*=\s*["']([^"']+)/.exec(a)?.[1]), v = num(text(b, 'hr') ?? text(b, 'heartrate')); times.push(t)
    if (lat !== null && lon !== null) points.push({ t, lat, lon, alt: num(text(b, 'ele')) }); if (v !== null) hr.push({ t, v })
  }
  const s = span(times); if (!s) return []
  return [{ sport: sportOf(text(trk, 'type')), name: text(trk, 'name'), start: s[0], end: s[1], distanceKm: null, climbM: null, activeSec: null, kcal: null, hr: pulse(hr), points, maker: /\bcreator\s*=\s*["']([^"']*)/.exec(head)?.[1] ?? null }]
}

/** A file can hold several activities. Laps add up to the figures the watch showed. */
export function parseTcx(xml: string): Recording[] {
  return [...xml.matchAll(/<(?:\w+:)?Activity\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?Activity>/g)].flatMap(([, a, body]): Recording[] => {
    const points: RawPoint[] = [], hr: Sample[] = [], times: number[] = []; let sec = 0, m = 0, kcal = 0
    for (const [, l] of body.matchAll(/<(?:\w+:)?Lap\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Lap>/g)) { const top = l.replace(/<(?:\w+:)?Track\b[\s\S]*<\/(?:\w+:)?Track>/, ''); sec += num(text(top, 'TotalTimeSeconds')) ?? 0; m += num(text(top, 'DistanceMeters')) ?? 0; kcal += num(text(top, 'Calories')) ?? 0 }
    for (const [, p] of body.matchAll(/<(?:\w+:)?Trackpoint\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Trackpoint>/g)) {
      const t = at(text(p, 'Time')); if (!Number.isFinite(t)) continue
      const lat = num(text(p, 'LatitudeDegrees')), lon = num(text(p, 'LongitudeDegrees')), v = num(text(text(p, 'HeartRateBpm') ?? '', 'Value')); times.push(t)
      if (lat !== null && lon !== null) points.push({ t, lat, lon, alt: num(text(p, 'AltitudeMeters')) }); if (v !== null) hr.push({ t, v })
    }
    const begin = at(text(body, 'Id')), s = span(times) ?? (Number.isFinite(begin) && sec > 0 ? [begin, begin + sec * 1000] as [number, number] : null); if (!s) return []
    return [{ sport: sportOf(text(body, 'ExerciseType')) ?? sportOf(/\bSport\s*=\s*["']([^"']*)/.exec(a)?.[1]), name: null, start: s[0], end: s[1], distanceKm: m > 0 ? m / 1000 : null, climbM: null, activeSec: sec > 0 ? sec : null, kcal: kcal > 0 ? kcal : null, hr: pulse(hr), points, maker: text(text(body, 'Creator') ?? '', 'Name') }]
  })
}

/* ---------- FIT, the binary format of Garmin and most other watches ---------- */

const EPOCH = 631_065_600_000, DEG = 180 / 2 ** 31
/** Sport and sub-sport of the FIT profile, as far as Kontur has a name for them */
const FIT: Record<number, string> = { 1: 'Run', 2: 'Ride', 5: 'Swim', 6: 'Basketball', 7: 'Football', 8: 'Tennis', 11: 'Walk', 12: 'Cross-country skiing', 13: 'Skiing', 14: 'Snowboarding', 15: 'Rowing', 16: 'Hike', 17: 'Hike', 19: 'Paddling', 21: 'Ride', 25: 'Golf', 30: 'Skating', 31: 'Climbing', 33: 'Skating', 35: 'Hike', 37: 'Paddling', 41: 'Paddling', 47: 'Boxing', 48: 'Stairs', 62: 'HIIT' }
const SUB: Record<number, string> = { 1: 'Treadmill run', 5: 'Indoor ride', 6: 'Indoor ride', 14: 'Rowing', 15: 'Elliptical', 16: 'Stairs', 20: 'Strength', 26: 'Cardio', 43: 'Yoga', 44: 'Pilates', 45: 'Treadmill run', 70: 'HIIT', 73: 'HIIT', 74: 'HIIT' }
interface Field { n: number; size: number; type: number }
interface Shape { msg: number; little: boolean; fields: Field[]; extra: number }
/** Plain numbers only. Text, arrays and values marked as invalid give null. */
function value(v: DataView, p: number, f: Field, le: boolean): number | null {
  const one = [1, 1, 1, 2, 2, 4, 4, 0, 4, 8, 1, 2, 4, 1, 8, 8, 8][f.type & 31]; if (!one || f.size !== one) return null
  switch (f.type & 31) {
    case 0: case 2: case 13: { const x = v.getUint8(p); return x === 255 ? null : x }
    case 1: { const x = v.getInt8(p); return x === 127 ? null : x }
    case 3: { const x = v.getInt16(p, le); return x === 0x7fff ? null : x }
    case 4: { const x = v.getUint16(p, le); return x === 0xffff ? null : x }
    case 5: { const x = v.getInt32(p, le); return x === 0x7fffffff ? null : x }
    case 6: { const x = v.getUint32(p, le); return x === 0xffffffff ? null : x }
    case 8: { const x = v.getFloat32(p, le); return Number.isFinite(x) ? x : null }
    case 9: { const x = v.getFloat64(p, le); return Number.isFinite(x) ? x : null }
    case 10: return v.getUint8(p) || null
    case 11: return v.getUint16(p, le) || null
    case 12: return v.getUint32(p, le) || null
    default: return null
  }
}
type Msg = Map<number, number>
/** Reads records and sessions. A file that ends early still gives everything before that point. */
export function parseFit(b: Uint8Array): Recording[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), sessions: Msg[] = [], records: Msg[] = [], sports: Msg[] = []; let p = 0, maker: number | null = null
  // Several files can follow one another in one
  while (p + 12 <= b.length && v.getUint32(p + 8, false) === 0x2e464954) {
    const from = p + v.getUint8(p), end = Math.min(b.length, from + v.getUint32(p + 4, true)), shapes = new Map<number, Shape>(); let last = 0; p = from
    try {
      while (p < end) {
        const h = v.getUint8(p++), short = h & 128
        if (!short && h & 64) {
          const little = v.getUint8(p + 1) === 0, msg = v.getUint16(p + 2, little), n = v.getUint8(p + 4), fields: Field[] = []; p += 5
          for (let i = 0; i < n; i++, p += 3) fields.push({ n: v.getUint8(p), size: v.getUint8(p + 1), type: v.getUint8(p + 2) })
          let extra = 0; if (h & 32) { const m = v.getUint8(p++); for (let i = 0; i < m; i++, p += 3) extra += v.getUint8(p + 1) }
          shapes.set(h & 15, { msg, little, fields, extra }); continue
        }
        const s = shapes.get(short ? (h >> 5) & 3 : h & 15); if (!s) throw new Error('This FIT file is damaged.')
        const want = s.msg === 20 ? records : s.msg === 18 ? sessions : s.msg === 12 ? sports : null, o: Msg = new Map()
        for (const f of s.fields) { if (want || f.n === 253 || (s.msg === 0 && f.n === 1)) { const x = p + f.size <= b.length ? value(v, p, f, s.little) : null; if (x !== null) o.set(f.n, x) } p += f.size }
        p += s.extra
        if (short) { const t = h & 31; last += (t - (last & 31) + 32) & 31; o.set(253, last) } else last = o.get(253) ?? last
        if (s.msg === 0) maker ??= o.get(1) ?? null
        if (p <= end) want?.push(o)
      }
    } catch (e) { if (!(e instanceof RangeError)) throw e }
    p = end + 2
  }
  const time = (x: number | undefined) => (x === undefined || x < 0x10000000 ? null : x * 1000 + EPOCH), all = records.flatMap(r => { const t = time(r.get(253)); return t === null ? [] : [{ t, r }] }).sort((x, y) => x.t - y.t)
  const make = (a: number, z: number, s: Msg | null, l: typeof all): Recording => {
    const points: RawPoint[] = [], hr: Sample[] = []; let far = 0
    for (const { t, r } of l) {
      const la = r.get(0), lo = r.get(1), h = r.get(3), up = r.get(78) ?? r.get(2), d = r.get(5); if (d !== undefined) far = Math.max(far, d / 100)
      if (la !== undefined && lo !== undefined) points.push({ t, lat: la * DEG, lon: lo * DEG, alt: up === undefined ? null : up / 5 - 500 }); if (h !== undefined) hr.push({ t, v: h })
    }
    const sum = s?.get(9), sec = s?.get(8), sp = s?.get(5) ?? sports[0]?.get(0), sub = s?.get(6) ?? sports[0]?.get(1)
    return { sport: (sub !== undefined && SUB[sub]) || (sp !== undefined && FIT[sp]) || null, name: null, start: a, end: z, distanceKm: sum ? sum / 1e5 : far > 0 ? far / 1000 : null, climbM: s?.get(22) ?? null, activeSec: sec ? sec / 1000 : null, kcal: s?.get(11) || null, hr: pulse(hr), points, maker: maker === 265 ? 'Strava' : null }
  }
  const out = sessions.flatMap(s => { const long = s.get(7) ?? s.get(8), z = time(s.get(253)), a = time(s.get(2)) ?? (z !== null && long ? z - long : null); if (a === null || !long) return []; return [make(a, a + long, s, all.filter(q => q.t >= a - 1000 && q.t <= a + long + 1000))] })
  const s = span(all.map(q => q.t)); return out.length ? out : s ? [make(s[0], s[1], null, all)] : []
}

/* ---------- From a file to a session ---------- */

const about = (b: Uint8Array) => new TextDecoder().decode(b.subarray(0, 2000))
/** Finds out by the content which kind of file it is. File names are often wrong or missing. */
export function parseRecording(b: Uint8Array): Recording[] {
  if (b.length > 12 && b[8] === 0x2e && b[9] === 0x46 && b[10] === 0x49 && b[11] === 0x54) return parseFit(b)
  const s = about(b); if (/<(?:\w+:)?gpx[\s>]/i.test(s)) return parseGpx(new TextDecoder().decode(b)); if (/<(?:\w+:)?TrainingCenterDatabase[\s>]/i.test(s)) return parseTcx(new TextDecoder().decode(b))
  throw new Error('Kontur reads GPX, TCX and FIT files, and the ZIP archive from Strava.')
}
/** Metres along all points of the file, for files that name no distance. Jumps of more than 30 m/s are errors of the GPS. */
function lengthOf(p: RawPoint[]): number | null {
  let m = 0; for (let i = 1; i < p.length; i++) { const d = metres(p[i - 1].lat, p[i - 1].lon, p[i].lat, p[i].lon), dt = (p[i].t - p[i - 1].t) / 1000; if (dt > 0 && d / dt <= 30) m += d }
  return m > 0 ? m / 1000 : null
}
/** Keeps at most one reading every four seconds. That is plenty for charts and zones. */
const thin = (l: Sample[], every = 3800) => { const o: Sample[] = []; for (const h of l) if (!o.length || h.t - o[o.length - 1].t >= every) o.push({ t: h.t, v: Math.round(h.v) }); return o }
export const isImported = (id: string) => id.startsWith('own-')
/** `more` is what a list of activities knows better than the file: the name you gave it, the sport and the distance */
export function toSession(r: Recording, more: { name?: string | null; sport?: string | null; distanceKm?: number | null; source?: string } = {}): ImportedSession {
  const track = makeTrack(r.points, r.start, r.end), name = (more.name ?? r.name)?.replace(/\s+/g, ' ').trim().slice(0, 80)
  return { id: `own-${Math.round(r.start / 1000)}`, type: more.sport && !(r.sport && r.sport.toLowerCase().includes(more.sport.toLowerCase())) ? more.sport : r.sport ?? more.sport ?? 'Workout', name: name || null, start: r.start, end: r.end, distanceKm: more.distanceKm ?? r.distanceKm ?? (track ? lengthOf(r.points) : null), climbM: r.climbM ?? (track ? climb(track.alt) : null), activeSec: r.activeSec, kcal: r.kcal, source: more.source ?? (/strava/i.test(r.maker ?? '') ? 'Strava' : 'Imported file'), hr: thin(r.hr), track }
}

/* ---------- The list of activities in Strava's archive ---------- */

/** Reads quoted fields with commas and line breaks inside */
export function parseCsv(s: string): string[][] {
  const out: string[][] = []; let row: string[] = [], f = '', q = false
  for (let i = s.charCodeAt(0) === 0xfeff ? 1 : 0; i < s.length; i++) {
    const c = s[i]
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++ } else q = false } else f += c } else if (c === '"') q = true
    else if (c === ',') { row.push(f); f = '' } else if (c === '\n') { row.push(f.replace(/\r$/, '')); out.push(row); row = []; f = '' } else f += c
  }
  if (f || row.length) { row.push(f); out.push(row) }
  return out
}
export interface Listed { file: string | null; name: string | null; sport: string | null; distanceKm: number | null; at: number | null }
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** Strava writes the time in UTC, in the format of the language of the account. An unknown format gives null. */
export function listedAt(s: string): number | null {
  const e = /^([a-z]{3})[a-z]* (\d{1,2}), (\d{4}),? (\d{1,2}):(\d\d):(\d\d)\s*([ap]m)?/i.exec(s)
  if (e) { const m = MONTHS.indexOf(e[1].toLowerCase()), h = e[7] ? (+e[4] % 12) + (/pm/i.test(e[7]) ? 12 : 0) : +e[4]; return m < 0 ? null : Date.UTC(+e[3], m, +e[2], h, +e[5], +e[6]) }
  const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4}),? (\d{1,2}):(\d\d):(\d\d)/.exec(s); return d ? Date.UTC(+d[3], +d[2] - 1, +d[1], +d[4], +d[5], +d[6]) : null
}
/** The columns are named in the language of the account, but the first seven always stand in the same order. */
export function parseActivities(csv: string): Listed[] {
  const [head, ...rows] = parseCsv(csv); if (!head || head.length < 7) return []
  const path = /(^|\/)activities\/.+\.(fit|gpx|tcx)(\.gz)?$/i, col = head.findIndex((_, i) => rows.some(r => path.test(r[i] ?? '')))
  return rows.filter(r => r.length > 6 && /^\d+$/.test(r[0])).map(r => { const km = /^\d+([.,]\d+)?$/.test(r[6]) ? Number(r[6].replace(',', '.')) : NaN, f = col < 0 ? '' : r[col] ?? ''; return { file: path.test(f) ? f : null, name: r[2] || null, sport: sportOf(r[3]), distanceKm: km > 0 && km < 1000 ? km : null, at: listedAt(r[1]) } })
}
