/** Heart rate, pace and height of one session on one shared axis. The cursor is shared with the map. */
import { mmss, reserve, valueAt, zoneOf, type Course, type Sample, type Track } from '@core'
import { scaleLinear } from 'd3-scale'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { time } from '../store'
import { C, Seg, useSize, ZONE, ZONE_NAME } from '../ui'
import { echoes, path, runs, thin, timeTicks, useScrub, type P } from './base'
import { EDGES } from './Zones'

interface Props { start: number; end: number; hr: Sample[]; k: Track | null; c: Course | null; rest: number; maxHr: number; ride: boolean; t: number | null; onT: (t: number | null) => void; onTouch: (on: boolean) => void }

export function Along({ start, end, hr, k, c, rest, maxHr, ride, t, onT, onTouch }: Props) {
  const [ref, W] = useSize<HTMLDivElement>(), id = useId(), [axis, setAxis] = useState<'km' | 'time'>(c ? 'km' : 'time'), km = axis === 'km' && !!c && !!k
  const right = 40, iw = Math.max(1, W - right), total = c ? c.d[c.d.length - 1] : 0
  const x = useMemo(() => scaleLinear(km ? [0, total] : [start, end], [0, iw]), [km, total, start, end, iw]), at = (q: number) => (km ? x(valueAt(k!.t, c!.d, q)) : x(q))
  const cur = useScrub(km ? 0 : start, km ? total : end, 0, iw, km ? total / 200 : (end - start) / 200)
  // The scrubbing hook speaks the unit of the axis, everything else speaks time
  const put = (v: number | null) => onT(v === null ? null : km ? valueAt(c!.d, k!.t, v) : v)
  // After a touch the values stay for a moment, then the heading comes back
  const off = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), lift = (e: React.PointerEvent) => { cur.on.onPointerUp(e); if (e.pointerType === 'mouse') return; onTouch(false); clearTimeout(off.current); off.current = setTimeout(() => onT(null), 2600) }
  useEffect(() => () => clearTimeout(off.current), [])
  const on = { ...cur.on, onPointerUp: lift, onPointerCancel: lift, onPointerDown: (e: React.PointerEvent) => { clearTimeout(off.current); cur.on.onPointerDown(e); if (e.pointerType !== 'mouse') onTouch(true); put(pos(e)) }, onPointerMove: (e: React.PointerEvent) => { cur.on.onPointerMove(e); if (e.pointerType === 'mouse' || e.buttons || e.pressure > 0) put(pos(e)) }, onPointerLeave: (e: React.PointerEvent) => { cur.on.onPointerLeave(e); if (e.pointerType === 'mouse') onT(null) }, onKeyDown: (e: React.KeyboardEvent) => { const s = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (e.key === 'Escape') onT(null); if (s) { e.preventDefault(); onT(Math.min(end, Math.max(start, (t ?? (start + end) / 2) + s * ((end - start) / 100) * (e.shiftKey ? 5 : 1)))) } } }
  const pos = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(), q = Math.min(1, Math.max(0, (e.clientX - r.left) / iw)); return km ? q * total : start + q * (end - start) }

  const lo = hr.length ? Math.min(...hr.map(h => h.v)) : 60, hi = hr.length ? Math.max(...hr.map(h => h.v)) : 160, bpm = (q: number) => rest + q * (maxHr - rest)
  const HH = hr.length ? 178 : 0, PH = c ? 112 : 0, AH = c?.alt ? 84 : 0, gap = 34, y1 = HH ? 22 : 0, y2 = HH + (HH ? gap : 22), y3 = y2 + PH + gap, H = (AH ? y3 + AH : PH ? y2 + PH : HH) + 26
  const yh = scaleLinear([Math.max(rest, lo - 6), hi + 5], [HH - 4, y1])
  const lines = useMemo(() => runs(hr, 90_000).map(g => thin(g, W * 1.3).map(h => [at(h.t), yh(h.v)] as P)), [hr, W, km])
  const mean = hr.length ? hr.reduce((a, h) => a + h.v, 0) / hr.length : 0, peak = hr.reduce<Sample | null>((a, h) => (!a || h.v > a.v ? h : a), null)

  // Pace keeps the scale of speed, so equal steps mean equal effort; the labels show minutes per kilometre
  const v = useMemo(() => (c ? c.v.map((s, i) => { const q = c.v.slice(Math.max(0, i - 3), i + 4).filter((z): z is number => z !== null); return s === null || !q.length ? null : q.reduce((a, b) => a + b, 0) / q.length }) : []), [c]), sorted = useMemo(() => v.filter((s): s is number => s !== null).sort((a, b) => a - b), [v])
  const vLo = sorted[Math.floor(sorted.length * 0.03)] ?? 1, vHi = sorted[Math.ceil(sorted.length * 0.985) - 1] ?? 4, pad = (vHi - vLo || 0.5) * 0.18, yv = scaleLinear([Math.max(0, vLo - pad), vHi + pad], [PH - 4, 8]).clamp(true), vMean = c && k ? total / (c.moving[c.moving.length - 1] || 1) : 0
  const vRuns = useMemo(() => { if (!c || !k) return []; const s = v.flatMap((q, i) => (q === null ? [] : [{ t: k.t[i], v: q }])); return runs(s, 25_000).filter(g => g.length > 1).map(g => thin(g, W).map(q => [at(q.t), yv(q.v)] as P)) }, [c, k, v, W, km])
  const vTicks = ride ? yv.ticks(3).map(q => ({ q, l: String(Math.round(q * 3.6)) })) : (() => { const a = 1000 / (vHi + pad), b = 1000 / Math.max(0.6, vLo - pad), step = [10, 15, 30, 60, 120, 300].find(s => (b - a) / s <= 4.4) ?? 600, out = []; for (let s = Math.ceil(a / step) * step; s <= b; s += step) out.push({ q: 1000 / s, l: mmss(s) }); return out })()
  const alt = c?.alt, aLo = alt ? Math.min(...alt) : 0, aHi = alt ? Math.max(...alt) : 1, ya = scaleLinear([aLo - Math.max(3, (aHi - aLo) * 0.12), Math.max(aHi, aLo + 12)], [AH - 2, 8])
  const land = useMemo(() => (alt && k ? thin(alt.map((q, i) => ({ t: k.t[i], v: q })), W).map(q => [at(q.t), ya(q.v)] as P) : []), [alt, k, W, km])

  const h = t === null || !hr.length ? null : hr.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)), i = t === null || !k ? null : k.t.reduce((a, q, j) => (Math.abs(q - t) < Math.abs(k.t[a] - t) ? j : a), 0), z = h ? zoneOf(reserve(h.v, rest, maxHr)) : 0, near = h && t !== null && Math.abs(h.t - t) < 90_000 ? h : null
  const cx = t === null ? 0 : Math.min(iw, Math.max(0, at(t))), sec = t === null ? 0 : Math.max(0, (t - start) / 1000)
  return <div className="along" ref={ref}>
    <div className={`swap ${t !== null ? 'on' : ''}`}>
      <header className="sec"><h2>Along the way</h2>{c && <Seg className="mini" label="Axis" items={[['km', 'Distance'], ['time', 'Time']]} value={axis} on={setAxis} />}</header>
      <dl aria-live="polite">{t !== null && <><div><dt>{c ? <>{(c.d[i!] / 1000).toFixed(2)}<small>km</small></> : mmss(sec)}</dt><dd>{c ? `after ${mmss(sec)}` : time(t)}</dd></div><div><dt>{near ? <>{near.v}<small>bpm</small></> : '–'}</dt><dd>{near ? (z ? ZONE_NAME[z - 1] : 'At rest') : 'No pulse'}</dd></div>
        {c && <div><dt>{v[i!] === null ? '–' : ride ? <>{(v[i!]! * 3.6).toFixed(1)}<small>km/h</small></> : <>{mmss(1000 / v[i!]!)}<small>/km</small></>}</dt><dd>{v[i!] === null ? 'Standing' : ride ? 'Speed' : 'Pace'}</dd></div>}{alt && <div><dt>{Math.round(alt[i!])}<small>m</small></dt><dd>Height</dd></div>}</>}</dl>
    </div>
    {W > 0 && <div className="plot" style={{ height: H }} {...on} tabIndex={0} role="slider" aria-label="Position in the session" aria-valuemin={0} aria-valuemax={Math.round((end - start) / 1000)} aria-valuenow={Math.round(sec)} aria-valuetext={t === null ? 'Use arrow keys to move through the session' : `${c ? `${(c.d[i!] / 1000).toFixed(1)} kilometres, ` : ''}${near ? `${near.v} beats per minute` : 'no heart rate'}`}>
      <svg width={W} height={H} aria-hidden="true">
        <defs><linearGradient id={`${id}z`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={yh(bpm(1))} y2={yh(bpm(0))}>{[1, .9, .8, .65, .5, .3, 0].flatMap((q, j, a) => (j ? [<stop key={`${j}a`} offset={1 - a[j - 1]} stopColor={j === 6 ? '#59627F' : ZONE[5 - j]} />, <stop key={`${j}b`} offset={1 - q} stopColor={j === 6 ? '#59627F' : ZONE[5 - j]} />] : []))}</linearGradient></defs>
        {HH > 0 && <g>
          <text className="lanel hi" x="0" y="10">Heart rate</text>
          {EDGES.map((q, j) => { const a = yh(bpm(q)), b = j < 4 ? yh(bpm(EDGES[j + 1])) : yh(bpm(1)), top = Math.max(y1, b), bot = Math.min(HH - 4, a); return bot - top < 1 ? null : <g key={q}><rect x="0" width={iw} y={top} height={bot - top} fill={ZONE[j]} opacity=".07" />{a > y1 + 6 && a < HH - 6 && <text className="lanel" x={W} y={a + 4} textAnchor="end">{Math.round(bpm(q))}</text>}{a > y1 && a < HH - 4 && <line className="lane" x1="0" x2={iw} y1={a} y2={a} />}</g> })}
          {lines.map((p, j) => <g key={j}>{echoes(p, HH - 4, 7).map((d, n) => <path key={n} d={d} fill="none" stroke={`url(#${id}z)`} strokeWidth=".9" opacity={0.4 - n * 0.05} />)}<path d={path(p)} fill="none" stroke={`url(#${id}z)`} strokeWidth="2.600" strokeLinejoin="round" strokeLinecap="round" /></g>)}
          <line className="avg" x1="0" x2={iw} y1={yh(mean)} y2={yh(mean)} />
          {peak && t === null && <g><circle cx={at(peak.t)} cy={yh(peak.v)} r="4" fill={C.ink} stroke="#000" strokeWidth="1.500" /><text className="lanel hi halo" x={Math.min(iw - 18, Math.max(18, at(peak.t)))} y={yh(peak.v) - 9} textAnchor="middle">{peak.v}</text></g>}
        </g>}
        {PH > 0 && <g transform={`translate(0 ${y2})`}>
          <text className="lanel hi" x="0" y="-6">{ride ? 'Speed, km/h' : 'Pace, min per km'}</text>
          {vTicks.map(q => <g key={q.l}><line className="lane" x1="0" x2={iw} y1={yv(q.q)} y2={yv(q.q)} /><text className="lanel" x={W} y={yv(q.q) + 4} textAnchor="end">{q.l}</text></g>)}
          {vRuns.map((p, j) => <g key={j}>{echoes(p, PH - 2, 6).map((d, n) => <path key={n} d={d} fill="none" stroke={C.strain} strokeWidth=".8" opacity={0.36 - n * 0.05} />)}<path d={path(p)} fill="none" stroke={C.strain} strokeWidth="2.200" strokeLinejoin="round" /></g>)}
          <line className="avg" x1="0" x2={iw} y1={yv(vMean)} y2={yv(vMean)} />
        </g>}
        {AH > 0 && <g transform={`translate(0 ${y3})`}>
          <text className="lanel hi" x="0" y="-6">Height, m</text>{[aLo, aHi].map(q => <text key={q} className="lanel" x={W} y={ya(q) + 4} textAnchor="end">{Math.round(q)}</text>)}
          {echoes(land, AH, 7).map((d, n) => <path key={n} d={d} fill="none" stroke={C.ink2} strokeWidth=".8" opacity={0.5 - n * 0.055} />)}<path d={path(land)} fill="none" stroke={C.ink2} strokeWidth="1.800" />
        </g>}
        {(km ? x.ticks(Math.max(2, Math.floor(iw / 56))).filter(q => Number.isInteger(q / 1000)).map(q => ({ p: x(q), l: q ? String(q / 1000) : '0 km' })) : timeTicks(start, end, iw).map(q => ({ p: x(q.t), l: q.l }))).map(q => <text key={q.l} className="tick" x={Math.min(iw - 14, Math.max(km ? 14 : 18, q.p))} y={H - 4} textAnchor="middle">{q.l}</text>)}
        {t !== null && <g className="cur"><line x1={cx} x2={cx} y1={HH ? y1 : 0} y2={H - 22} />{near && <circle cx={at(near.t)} cy={yh(near.v)} r="5.500" fill={z ? ZONE[z - 1] : C.ink} />}{i !== null && v[i] !== null && <circle cx={cx} cy={y2 + yv(v[i]!)} r="5" fill={C.strain} />}{i !== null && alt && <circle cx={cx} cy={y3 + ya(alt[i])} r="4.500" fill={C.ink} />}</g>}
      </svg></div>}
  </div>
}
