/** The day on one zoomable time axis. Stress mode: stress, heart rate and HRV from the beginning of the night. Strain mode: heart rate by zone and strain building up. */
import { between, effort, HOUR, lowerBound, mainSleep, MIN, nearest, reserve, STRESS_AT, STRESS_BIN, strainFromLoad, strainTop, stressPhases, ZONES, zoneBpm, zoneOf, type Day, type DayRecords, type StressBin } from '@core'
import { scaleLinear } from 'd3-scale'
import { useEffect, useId, useMemo, useRef } from 'react'
import { dur, haptic, time, useStore } from '../store'
import { C, Seg, STRESS, useSize, ZONE, ZONE_NAME } from '../ui'
import { bandPath, echoes, gapOf, Overview, overPath, path, runs, swell, thin, timeTicks, useScrub, useWindow, useZoomGestures, type P } from './base'

const LEVEL_WORD = { low: 'Low stress', medium: 'Medium stress', high: 'High stress' } as const
const [MED, HIGH] = STRESS_AT
/** Colours change at the borders between the levels */
const Levels = ({ id, y }: { id: string; y: (v: number) => number }) => <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={y(100)} y2={y(0)}>{([[100, 'high'], [HIGH + 3, 'high'], [HIGH - 3, 'medium'], [MED + 3, 'medium'], [MED - 3, 'low'], [0, 'low']] as const).map(([v, k]) => <stop key={v} offset={1 - v / 100} stopColor={STRESS[k]} />)}</linearGradient>
/** The night that belongs to a day, when the curve can show it */
const nightOf = (r: DayRecords) => { const s = mainSleep(r.sleep); return s && s.end > r.dayStart ? s : null }

export function Timeline({ mode, d, r, bins }: { mode: 'stress' | 'strain'; d: Day; r: DayRecords; bins: StressBin[] }) {
  const { settings, now } = useStore(), [ref, W] = useSize<HTMLDivElement>(), plot = useRef<HTMLDivElement>(null), id = useId(), stress = mode === 'stress'
  const night = useMemo(() => nightOf(r), [r]), wake = night?.end ?? r.dayStart, from = stress ? Math.min(night?.start ?? r.dayStart, r.dayStart) : wake
  const end = Math.min(r.dayEnd, Math.max(now, wake + 2 * HOUR)), full: [number, number] = [from, end], span = end - from
  const w = useWindow(full, full, 20 * MIN); useZoomGestures(plot, w, 0, W - 32)
  useEffect(() => { w.jump(full) }, [d.date])
  const [a, b] = w.win, iw = Math.max(1, W - 32), x = useMemo(() => scaleLinear([a, b], [0, iw]), [a, b, iw]), cur = useScrub(a, b, 0, iw, Math.max(MIN, (b - a) / 200))
  const max = settings.maxHr, rest = d.rhr ?? d.base.rhr?.mean ?? 60, vary = stress && r.hrv.length > 0, A = stress ? 190 : 210, B = 110, D = vary ? 74 : 0, gap = 30, H = A + gap + B + (D ? gap + D : 0) + 26
  const phases = useMemo(() => stressPhases(bins, r.workouts), [bins, r])
  const pad = (b - a) * 0.05, hr = useMemo(() => between(r.hr, a - pad, b + pad), [r, a, b])
  const day = useMemo(() => between(r.hr, wake, end), [r, wake, end]), top = Math.max(100, d.maxHr ?? 100)
  // Strain so far at every reading of the day
  const build = useMemo(() => { let l = 0; return day.map((h, i) => { const p = day[i - 1], dt = p ? (h.t - p.t) / MIN : 0; if (p && dt <= 10) l += effort(p.v, rest, max) * dt; return { t: h.t, v: strainFromLoad(l) } }) }, [day, rest, max])
  const roof = strainTop(d.strain, d.target?.[1]), yS = scaleLinear([0, 100], [A - 4, 16]), yH = scaleLinear([Math.min(rest - 4, 50), top + 6], stress ? [B - 4, 12] : [A - 4, 14]), yV = scaleLinear([0, Math.max(60, ...r.hrv.map(q => q.v))], [D - 4, 10]), yB = scaleLinear([0, roof], [B - 4, 12])
  const vis = bins.filter(q => q.t > a - 10 * MIN && q.t < b + 5 * MIN)
  const st = runs(vis.filter(q => q.score !== null).map(q => ({ ...q, v: q.score! })), 6 * MIN).filter(g => g.length > 1).map(g => g.map(q => [x(q.t + 2.5 * MIN), yS(q.v)] as P))
  const t = cur.t, bin = t === null || !bins.length ? null : bins[Math.min(bins.length - 1, Math.max(0, Math.floor((t - bins[0].t) / STRESS_BIN)))]
  const h = t === null ? null : nearest(r.hr, t, 10 * MIN), v = t === null ? null : nearest(r.hrv, t, 15 * MIN), bl = t === null || !build.length ? null : build[Math.min(build.length - 1, lowerBound(build, t))]
  const work = t === null ? null : r.workouts.find(q => t >= q.start && t < q.end), zone = h ? zoneOf(h.v, max) : 0
  const word = !bin || bin.kind === 'none' ? 'No heart rate' : bin.kind === 'active' ? (work ? `${work.type}, not rated` : 'Cooling down, not rated') : `${bin.asleep ? 'Asleep, ' : ''}${bin.asleep ? LEVEL_WORD[bin.kind].toLowerCase() : LEVEL_WORD[bin.kind]}`
  const zones: [string, string][] = [[String(span), stress ? 'All' : 'Whole day'], [String(6 * HOUR), '6 hours'], [String(2 * HOUR), '2 hours'], [String(30 * MIN), '30 min']]
  const near = zones.reduce((p, q) => (Math.abs(+q[0] - (b - a)) < Math.abs(+p[0] - (b - a)) ? q : p))[0]
  const setSpan = (s: number) => { const c = t ?? (a + b) / 2, e = s < span && t === null && b === end ? end - s / 2 : c; w.fly([e - s / 2, e + s / 2]) }
  const hrRuns = runs(hr, gapOf(hr)).map(g => swell(g, (b - a) / iw)), y0 = stress ? A + gap : 0
  return <div className="tl" ref={ref}>
    <div className={`dock ${t !== null ? 'on' : ''}`} aria-live="polite">{t !== null && <>
      <b>{time(t)}</b>{stress ? <em><i style={{ background: bin?.asleep ? C.sleep : STRESS[bin?.kind ?? 'none'] }} />{word}</em> : <em><i style={{ background: C.strain }} />{work ? work.type : 'Everyday movement'}</em>}
      <dl>{stress ? <div><dt>Stress</dt><dd>{bin?.score != null ? Math.round(bin.score) : '–'}</dd></div> : <div><dt>Strain so far</dt><dd>{bl ? <>{Math.round(bl.v)}<small>%</small></> : '–'}</dd></div>}
        <div><dt>Heart rate</dt><dd>{h ? <>{h.v} <small>bpm</small></> : 'No reading'}</dd></div>
        {!stress ? <div><dt>Zone</dt><dd>{h ? (zone ? ZONE_NAME[zone - 1] : 'Below zone 1') : '–'}</dd></div> : vary && <div><dt>HRV</dt><dd>{v ? <>{Math.round(v.v)} <small>ms{Math.abs(v.t - t) > 2 * MIN ? `, ${time(v.t)}` : ''}</small></> : 'No reading'}</dd></div>}</dl></>}
    </div>
    {W > 0 && <div ref={plot} className="plot" style={{ height: H }} {...cur.on} tabIndex={0} role="slider" aria-label="Position in the day" aria-valuemin={a} aria-valuemax={b} aria-valuenow={t ?? a} aria-valuetext={t !== null ? `${time(t)}, ${stress ? `${word}${bin?.score != null ? ` ${Math.round(bin.score)}` : ''}` : `strain ${bl ? Math.round(bl.v) : 0} per cent`}, ${h ? `${h.v} beats per minute` : 'no heart rate'}` : 'Use arrow keys to move through the day'}>
      <svg width={W} height={H} aria-hidden="true">
        <defs><Levels id={`${id}s`} y={yS} />
          <linearGradient id={`${id}z`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={yH(max)} y2={yH(0)}>{[1, .9, .8, .7, .6, .5, 0].flatMap((q, i, z) => i ? [<stop key={`${i}a`} offset={1 - z[i - 1]} stopColor={i === 6 ? '#59627F' : ZONE[5 - i]} />, <stop key={`${i}b`} offset={1 - q} stopColor={i === 6 ? '#59627F' : ZONE[5 - i]} />] : [])}</linearGradient>
          <clipPath id={`${id}c`}><rect x="0" y="-6" width={iw + 1} height={H + 6} /></clipPath></defs>
        <g clipPath={`url(#${id}c)`}>
          {stress && night && night.end > a && <g><rect x={x(night.start)} width={Math.max(2, x(night.end) - x(night.start))} y="0" height={H - 26} fill={C.sleep} opacity=".1" />{x(night.end) - Math.max(0, x(night.start)) > 58 && <text className="lanel hi halo" x={Math.max(0, x(night.start)) + 4} y="13">Asleep</text>}</g>}
          {r.workouts.filter(q => q.end > a && q.start < b).map(q => { const l = Math.max(0, x(q.start)); return <g key={q.id}><rect x={x(q.start)} width={Math.max(2, x(q.end) - x(q.start))} y="0" height={H - 26} className="work" /><text className="lanel hi halo" x={l > iw - 60 ? iw - 2 : l + 4} y={stress ? 13 : l > 76 ? 9 : 28} textAnchor={l > iw - 60 ? 'end' : undefined}>{q.type}</text></g> })}
          {stress && <>
            {STRESS_AT.map(q => <line key={q} className="lane" x1="0" x2={iw} y1={yS(q)} y2={yS(q)} />)}
            <Physical bins={vis} x={x} y={yS} rest={rest} max={max} />
            {st.map((p, i) => <g key={i}>{echoes(p, yS(0), 8).map((q, j) => <path key={j} d={q} fill="none" stroke={`url(#${id}s)`} strokeWidth=".9" opacity={0.5 - j * 0.05} />)}<path d={path(p)} fill="none" stroke={`url(#${id}s)`} strokeWidth="2.600" strokeLinecap="round" /></g>)}
          </>}
          <g transform={`translate(0 ${y0})`}>
            {stress ? yH.ticks(3).map(q => <line key={q} className="lane" x1="0" x2={iw} y1={yH(q)} y2={yH(q)} />) : ZONES.map((q, i) => { const lo = yH(q * max), hi = Math.max(14, i < 4 ? yH(ZONES[i + 1] * max) : 14); return lo < 20 ? null : <g key={q}><rect x="0" width={iw} y={hi} height={Math.max(0, lo - hi)} fill={ZONE[i]} opacity=".07" /><line className="lane" x1="0" x2={iw} y1={lo} y2={lo} /></g> })}
            {hrRuns.map((g, i) => { const p = g.map(q => [x(q.t), yH(q.v)] as P), ink = stress ? C.ink2 : `url(#${id}z)`; return <g key={i}><path d={bandPath(g.map(q => ({ x: x(q.t), a: yH(q.lo), b: yH(q.hi) })))} fill={ink} opacity=".26" />{!stress && echoes(p, A - 4, 8).map((q, j) => <path key={j} d={q} fill="none" stroke={ink} strokeWidth=".9" opacity={0.42 - j * 0.045} />)}<path d={path(p)} fill="none" stroke={ink} strokeWidth={stress ? 1.8 : 2.4} strokeLinejoin="round" strokeLinecap="round" /></g> })}
            <text className="lanel hi" x="0" y={stress ? 0 : 8}>Heart rate{stress ? ', bpm' : ''}</text>
          </g>
          {vary && <g transform={`translate(0 ${A + gap + B + gap})`}><text className="lanel hi" x="0" y="2">HRV, ms</text><line className="lane" x1="0" x2={iw} y1={D - 4} y2={D - 4} />{r.hrv.filter(q => q.t > a && q.t < b).map((q, i, l) => { const wide = !i || x(q.t) - x(l[i - 1].t) > 5; return <g key={q.t}>{wide && <line x1={x(q.t)} x2={x(q.t)} y1={D - 4} y2={yV(q.v)} stroke={C.recovery} opacity=".3" />}<circle cx={x(q.t)} cy={yV(q.v)} r={wide ? 3 : 1.6} fill={C.recovery} /></g> })}</g>}
          {!stress && <g transform={`translate(0 ${A + gap})`}><text className="lanel hi" x="0" y="2">Strain so far, %</text>{d.target && <><rect x="0" width={iw} y={yB(d.target[1])} height={yB(d.target[0]) - yB(d.target[1])} fill={C.recovery} opacity=".1" /><text className="lanel" x={iw - 2} y={yB(d.target[1]) - 5} textAnchor="end">Target {d.target[0]} to {d.target[1]}</text></>}<line className="lane" x1="0" x2={iw} y1={yB(0)} y2={yB(0)} />{(() => { const p = thin(build.filter(q => q.t > a - pad && q.t < b + pad), W).map(q => [x(q.t), yB(q.v)] as P); return p.length > 1 && <>{echoes(p, yB(0), 5).map((q, j) => <path key={j} d={q} fill="none" stroke={C.strain} strokeWidth=".8" opacity={0.4 - j * 0.06} />)}<path d={path(p)} fill="none" stroke={C.strain} strokeWidth="2.200" /></> })()}</g>}
        </g>
        {stress && ([['High', 100], ['Medium', HIGH], ['Low', MED]] as const).map(([l, q]) => <text key={l} className="lanel halo" x={W} y={yS(q) + (q === 100 ? 4 : 14)} textAnchor="end">{l}</text>)}
        <g transform={`translate(0 ${y0})`}>{(stress ? yH.ticks(3) : [Math.round(rest), ...ZONES.map((_, i) => zoneBpm(i, max)[0])].filter(q => yH(q) > 18)).map(q => <text key={q} className="lanel" x={W} y={yH(q) + 4} textAnchor="end">{q}</text>)}</g>
        {!stress && [0, 50, 100, ...(roof >= 150 ? [150] : [])].map(q => <text key={q} className="lanel" x={W} y={A + gap + yB(q) + 4} textAnchor="end">{q}</text>)}
        {timeTicks(a, b, iw).map(q => <text key={q.t} className="tick" x={Math.min(iw - 16, Math.max(18, x(q.t)))} y={H - 4} textAnchor="middle">{q.l}</text>)}
        {t !== null && <g className="cur"><line x1={x(t)} x2={x(t)} y1="0" y2={H - 24} />
          {stress && bin?.score != null && bin.kind !== 'none' && <circle cx={x(bin.t + 2.5 * MIN)} cy={yS(bin.score)} r="5.500" fill={STRESS[bin.kind]} />}
          {h && <circle cx={x(h.t)} cy={y0 + yH(h.v)} r="4.500" fill={C.ink} />}{!stress && bl && <circle cx={x(bl.t)} cy={A + gap + yB(bl.v)} r="4.500" fill={C.strain} />}</g>}
      </svg>
    </div>}
    <p className="hint">Drag to read any minute. Pinch, or use the buttons, to zoom in.</p>
    <div className="zoom"><Seg label="Zoom" items={zones.filter((q, i) => !i || +q[0] < span)} value={near} on={q => setSpan(+q)} /><Overview label="Visible part of the day" full={full} w={w} d={overPath(stress ? bins.filter(q => q.score !== null).map(q => ({ t: q.t, v: q.score! })) : thin(day, 300), full)} /></div>
    {stress && phases.length > 0 && <ol className="phases">{phases.map(q => <li key={q.start}><button onClick={() => { haptic(); const c = (q.start + q.end) / 2, s = Math.max(HOUR, (q.end - q.start) * 1.6); w.fly([c - s / 2, c + s / 2]); cur.set(c) }} style={{ '--c': q.asleep ? C.sleep : STRESS[q.kind] } as React.CSSProperties}><i /><b>{time(q.start)}</b><span>{q.label}</span><small>{dur((q.end - q.start) / MIN)}{q.score !== null ? `, avg ${Math.round(q.score)}` : ''}</small></button></li>)}</ol>}
  </div>
}

/** Exercise and the minutes after it: drawn as their own blue ridge from heart rate, never rated as stress */
function Physical({ bins, x, y, rest, max }: { bins: StressBin[]; x: (t: number) => number; y: (v: number) => number; rest: number; max: number }) {
  const g = runs(bins.filter(b => b.kind === 'active' && b.hr !== null), 6 * MIN)
  return <>{g.map((q, i) => { const p = q.map(b => [x(b.t + 2.5 * MIN), y(6 + reserve(b.hr!, rest, max) * 92)] as P), a = x(q[0].t), z = x(q[q.length - 1].t + 5 * MIN), f: P[] = [[a, y(1)], ...p, [z, y(1)]]; return <g key={i}><path d={path(f)} fill={C.strain} opacity=".1" />{echoes(f, y(0), 9).map((e, j) => <path key={j} d={e} fill="none" stroke={C.strain} strokeWidth=".9" opacity={0.55 - j * 0.05} />)}<path d={path(f)} fill="none" stroke={C.strain} strokeWidth="1.600" strokeDasharray="1.500 4" strokeLinecap="round" /></g> })}</>
}

/** Compact stress curve for the home screen, night included */
export function StressRiver({ bins, r, d }: { bins: StressBin[]; r: DayRecords; d: Day }) {
  const { now, settings } = useStore(), [ref, W] = useSize<HTMLDivElement>(), id = useId(), H = 188, night = useMemo(() => nightOf(r), [r])
  const first = bins.find(b => b.kind !== 'none')?.t ?? r.dayStart + 7 * HOUR, last0 = Math.min(r.dayEnd, Math.max(now + HOUR, first + 6 * HOUR)), x = scaleLinear([Math.min(first, r.dayStart + 8 * HOUR), last0], [0, W]), y = scaleLinear([0, 100], [H - 30, 18])
  const v = bins.filter(b => b.score !== null).map(b => ({ ...b, v: b.score! })), g = runs(v, 6 * MIN).filter(q => q.length > 1), last = v[v.length - 1]
  return <div ref={ref} className="river">{W > 0 && <svg width={W} height={H} role="img" aria-label="Estimated stress across the night and the day">
    <defs><Levels id={id} y={y} /></defs>
    {STRESS_AT.map((q, i) => <g key={q}><line className="lane" x1="0" x2={W} y1={y(q)} y2={y(q)} /><text className="lanel halo" x="16" y={y(q) - 5}>{i ? 'High' : 'Medium'}</text></g>)}
    <line x1={x(Math.min(now, r.dayEnd))} x2={W} y1={y(0)} y2={y(0)} stroke={C.ink3} strokeDasharray="1 7" strokeLinecap="round" strokeWidth="2" opacity=".6" />
    {night && <g><rect x={x(night.start)} width={Math.max(2, x(night.end) - x(night.start))} y={y(0) - 1} height="4" rx="2" fill={C.sleep} />{x(night.end) - x(night.start) > 74 && <text className="lanel hi" x={(x(night.start) + x(night.end)) / 2} y="14" textAnchor="middle">Asleep</text>}</g>}
    <Physical bins={bins} x={x} y={y} rest={d.rhr ?? d.base.rhr?.mean ?? 60} max={settings.maxHr} />
    {r.workouts.map(q => <text key={q.id} className="lanel hi halo" x={Math.min(W - 60, (x(q.start) + x(q.end)) / 2)} y="14" textAnchor="middle">{q.type}</text>)}
    {g.map((q, i) => { const p = q.map(b => [x(b.t + 2.5 * MIN), y(b.v)] as P); return <g key={i} className="wash">{echoes(p, y(0), 11).map((e, j) => <path key={j} d={e} fill="none" stroke={`url(#${id})`} strokeWidth=".9" opacity={0.55 - j * 0.042} />)}<path d={path(p)} fill="none" stroke={`url(#${id})`} strokeWidth="2.800" strokeLinecap="round" strokeLinejoin="round" /></g> })}
    {last && <g transform={`translate(${x(last.t + 2.5 * MIN)} ${y(last.v)})`}><circle className="ping" r="7" /><circle r="5.500" fill={STRESS[last.kind]} stroke="#000" strokeWidth="2" /></g>}
    {timeTicks(x.domain()[0], last0 - 1, W).filter(q => x(q.t) > 8 && x(q.t) < W - 8).map(q => <text key={q.t} className="tick" x={Math.max(31, Math.min(W - 31, x(q.t)))} y={H - 8} textAnchor="middle">{q.l}</text>)}
  </svg>}</div>
}
