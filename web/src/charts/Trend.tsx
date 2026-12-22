/** Long-term charts: one metric with its evolving personal range, load against recovery. */
import { addDays, mean, METRICS, movingAverage, nums, type Day, type MetricKey } from '@core'
import { scaleLinear } from 'd3-scale'
import { useEffect, useId, useMemo, useRef } from 'react'
import { date, full } from '../store'
import { C, colorOf, useSize } from '../ui'
import { bandPath, echoes, Overview, overPath, pathGap, path, useScrub, useWindow, useZoomGestures, type P } from './base'

const DAY = 86_400_000
export const RANGES: [number, string][] = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [182, '6 mo'], [365, '1 yr']]

export function dayTicks(a: number, b: number, W: number) {
  const n = (b - a) / DAY, want = Math.max(2, W / 66), out: { t: number; l: string }[] = [], d0 = new Date(a)
  if (n > 70) { const every = Math.max(1, Math.ceil(n / 30.4 / want)); for (let m = new Date(d0.getFullYear(), d0.getMonth() + 1, 1), i = 0; m.getTime() < b; m = new Date(m.getFullYear(), m.getMonth() + 1, 1), i++) if (i % every === 0) out.push({ t: m.getTime(), l: date(m.getTime(), { month: 'short' }) }); return out }
  const every = Math.max(1, Math.ceil(n / want)); for (let t = addDays(a, 1); t < b; t = addDays(t, every)) out.push({ t, l: date(t, n < 9 ? { weekday: 'short' } : { day: 'numeric', month: 'short' }) })
  return out
}

export function TrendChart({ days, k, range, onRange, height = 260, overview = true }: { days: Day[]; k: MetricKey; range: number; onRange?: (n: number) => void; height?: number; overview?: boolean }) {
  const [ref, W] = useSize<HTMLDivElement>(), plot = useRef<HTMLDivElement>(null), id = useId(), H = height, m = METRICS[k], col = colorOf(k)
  const s = useMemo(() => days.map(d => ({ t: d.dayStart, v: m.get(d), b: d.base[k] ?? null })), [days, k])
  const first = s[0].t - DAY / 2, last = s[s.length - 1].t + DAY / 2, fullD: [number, number] = [first, last]
  const w = useWindow(fullD, [last - range * DAY, last], 6 * DAY); useZoomGestures(plot, w, 0, W - 36)
  const seen = useRef(range); useEffect(() => { if (seen.current !== range) { seen.current = range; w.fly([last - range * DAY, last]) } }, [range])
  const [a, b] = w.win, n = (b - a) / DAY, iw = Math.max(1, W - 36), x = scaleLinear([a, b], [0, iw])
  const smoothN = n > 200 ? 14 : n > 50 ? 7 : 1
  const avg = useMemo(() => movingAverage(s.map(q => q.v), smoothN), [s, smoothN])
  const i0 = Math.max(0, Math.floor((a - s[0].t) / DAY) - 1), i1 = Math.min(s.length, Math.ceil((b - s[0].t) / DAY) + 2)
  const V = s.slice(i0, i1).map((q, i) => ({ ...q, m: avg[i0 + i], i: i0 + i })), inWin = V.filter(q => q.t >= a && q.t <= b), vals = nums(inWin.map(q => q.v)), all = [...vals, ...inWin.flatMap(q => (q.b ? [q.b.mean - q.b.sd, q.b.mean + q.b.sd] : []))]
  const lo = Math.min(...all), hi = Math.max(...all), p = (hi - lo || 1) * 0.12, y = scaleLinear([lo - p, hi + p], [H - 30, 12]).nice(4), mu = mean(vals)
  const cur = useScrub(a, b, 0, iw, DAY), hit = cur.t === null ? null : inWin.reduce<(typeof inWin)[number] | null>((o, q) => (q.v !== null && (!o || Math.abs(q.t - cur.t!) < Math.abs(o.t - cur.t!)) ? q : o), null)
  const state = (q: { v: number | null; b: { mean: number; sd: number } | null }) => (q.v === null || !q.b || !m.good ? 0 : q.v > q.b.mean + q.b.sd ? m.good : q.v < q.b.mean - q.b.sd ? -m.good : 0)
  const pts = V.map(q => (q.m === null ? null : ([x(q.t), y(q.m)] as P))), solid = pts.filter((q): q is P => q !== null), base = y.range()[0]
  const near = RANGES.reduce((o, q) => (Math.abs(q[0] - n) < Math.abs(o - n) ? q[0] : o), 7)
  if (!vals.length) return <div ref={ref} className="nodata">No {m.name.toLowerCase()} in this period. Needs: {m.needs}.</div>
  return <div className="trend" ref={ref}>
    <div className={`dock ${hit ? 'on' : ''}`} aria-live="polite">{hit ? <><b>{date(hit.t, { weekday: 'short', day: 'numeric', month: 'short' })}</b><em><i style={{ background: col }} />{full(k, hit.v)}</em><p>{hit.b ? `Your normal range then: ${full(k, hit.b.mean - hit.b.sd)} to ${full(k, hit.b.mean + hit.b.sd)}` : 'Your normal range was still being learned.'}{smoothN > 1 && hit.m !== null ? ` ${smoothN}-day average ${full(k, hit.m)}.` : ''}</p></> : null}</div>
    {W > 0 && <div ref={plot} className="plot" style={{ height: H }} {...cur.on} tabIndex={0} role="slider" aria-label={`${m.name} over time`} aria-valuemin={a} aria-valuemax={b} aria-valuenow={hit?.t ?? a} aria-valuetext={hit ? `${date(hit.t)}, ${full(k, hit.v)}` : `Average ${full(k, mu)}. Use arrow keys to move through the days`}>
      <svg width={W} height={H} aria-hidden="true"><defs><clipPath id={id}><rect x="-6" width={iw + 12} height={H} /></clipPath></defs>
        {y.ticks(4).map(t => <g key={t}><line className="lane" x1="0" x2={iw} y1={y(t)} y2={y(t)} /><text className="lanel" x={W} y={y(t) + 4} textAnchor="end">{m.unit === 'min' ? `${+(t / 60).toFixed(1)} h` : t}</text></g>)}
        <g clipPath={`url(#${id})`}>
          <path d={bandPath(V.filter(q => q.b).map(q => ({ x: x(q.t), a: y(q.b!.mean - q.b!.sd), b: y(q.b!.mean + q.b!.sd) })))} fill={col} opacity=".13" />
          {echoes(solid, base, 6).map((d, i) => <path key={i} d={d} fill="none" stroke={col} strokeWidth=".8" opacity={0.3 - i * 0.04} />)}
          {mu !== null && <line className="avg" x1="0" x2={iw} y1={y(mu)} y2={y(mu)} />}
          {V.map(q => { if (q.v === null) return null; const st = state(q), big = smoothN === 1; return <circle key={q.t} cx={x(q.t)} cy={y(q.v)} r={big ? (n > 40 ? 2.6 : 4) : st ? 2.6 : 1.5} fill={st > 0 ? C.recovery : st < 0 ? C.alert : col} opacity={big ? 1 : st ? 0.85 : 0.38} stroke={big && n <= 40 ? '#000' : 'none'} strokeWidth="1.500" /> })}
          <path d={pathGap(pts)} fill="none" stroke={col} strokeWidth="2.400" strokeLinejoin="round" style={{ mixBlendMode: 'screen' }} />
          {hit && <g className="cur"><line x1={x(hit.t)} x2={x(hit.t)} y1="4" y2={base} /><circle cx={x(hit.t)} cy={y(hit.v!)} r="6" fill={C.ink} /></g>}
        </g>
        {mu !== null && <text className="lanel hi halo" x="2" y={y(mu) - 6}>Average {full(k, mu)}</text>}
        {dayTicks(a, b, iw).map(t => <text key={t.t} className="tick" x={Math.min(iw - 16, Math.max(20, x(t.t)))} y={H - 6} textAnchor="middle">{t.l}</text>)}
      </svg></div>}
    {overview && <Overview label="Visible period" full={fullD} w={w} d={overPath(movingAverage(s.map(q => q.v), 7).flatMap((v, i) => (v === null ? [] : [{ t: s[i].t, v }])), fullD)} />}
    <p className="hint">{smoothN > 1 ? `The line is a ${smoothN}-day average, dots are single days.` : 'Every dot is one day.'} The shaded area is your personal normal range.</p>
    {m.good !== 0 && <p className="note"><i className="k" style={{ background: C.recovery }} />Better than your range<i className="k" style={{ background: C.alert }} />Worse than your range{onRange && near !== range ? <button className="link" onClick={() => w.fly([last - range * DAY, last])}>Back to the latest {RANGES.find(q => q[0] === range)?.[1] ?? 'days'}</button> : null}</p>}
  </div>
}

/** Strain upwards, recovery downwards, one column per day or week. */
export function Balance({ days, mode }: { days: Day[]; mode: 'days' | 'weeks' }) {
  const [ref, W] = useSize<HTMLDivElement>(), H = 236, mid = 118
  const cols = useMemo(() => {
    if (mode === 'days') return days.slice(-14).map(d => ({ t: d.dayStart, s: d.strain, r: d.recovery, g: d.target, l: date(d.dayStart, { weekday: 'narrow' }), name: date(d.dayStart, { weekday: 'short', day: 'numeric', month: 'short' }) }))
    return Array.from({ length: 12 }, (_, i) => { const w = days.slice(days.length - (12 - i) * 7, days.length - (11 - i) * 7); return { t: w[0]?.dayStart ?? i, s: mean(nums(w.map(d => d.strain))), r: mean(nums(w.map(d => d.recovery))), g: null as [number, number] | null, l: w[0] ? date(w[0].dayStart, { day: 'numeric', month: 'numeric' }) : '', name: w[0] ? `Week from ${date(w[0].dayStart, { day: 'numeric', month: 'short' })}` : '' } }).filter(c => c.name)
  }, [days, mode])
  const cw = W / cols.length, bw = Math.min(20, cw * 0.62), cur = useScrub(0, cols.length - 0.001, 0, W || 1, 1), i = cur.t === null ? null : Math.floor(cur.t), c = i === null ? null : cols[i], h = (v: number) => (v / 100) * (mid - 18)
  return <div className="balance" ref={ref}>
    <div className={`dock ${c ? 'on' : ''}`} aria-live="polite">{c ? <><b>{c.name}</b><dl><div><dt>Strain</dt><dd>{c.s === null ? 'No data' : Math.round(c.s)}</dd></div><div><dt>Recovery</dt><dd>{c.r === null ? 'No data' : Math.round(c.r)}</dd></div>{c.g && <div><dt>Range that fit</dt><dd>{c.g[0]} to {c.g[1]}</dd></div>}</dl></> : null}</div>
    {W > 0 && <div className="plot" style={{ height: H }} {...cur.on} tabIndex={0} role="slider" aria-label={`Strain and recovery by ${mode === 'days' ? 'day' : 'week'}`} aria-valuemin={0} aria-valuemax={cols.length - 1} aria-valuenow={i ?? 0} aria-valuetext={c ? `${c.name}, strain ${c.s === null ? 'no data' : Math.round(c.s)}, recovery ${c.r === null ? 'no data' : Math.round(c.r)}` : 'Use arrow keys'}>
      <svg width={W} height={H} aria-hidden="true">{cols.map((q, j) => { const x = cw * (j + 0.5), dim = i !== null && i !== j; return <g key={q.t} opacity={dim ? 0.35 : 1} className="col">
        {q.g && <rect x={x - bw / 2 - 3} width={bw + 6} y={mid - 2 - h(q.g[1])} height={h(q.g[1]) - h(q.g[0])} rx="3" fill={C.recovery} opacity=".22" />}
        {q.s !== null && Array.from({ length: Math.max(1, Math.round(h(q.s) / 4)) }, (_, n) => <rect key={n} x={x - bw / 2} width={bw} y={mid - 4 - n * 4} height="2.400" rx="1.200" fill={C.strain} opacity={0.45 + 0.55 * ((n + 1) / Math.round(h(q.s!) / 4 || 1))} />)}
        {q.r !== null && Array.from({ length: Math.max(1, Math.round(h(q.r) / 4)) }, (_, n) => <rect key={n} x={x - bw / 2} width={bw} y={mid + 2 + n * 4} height="2.400" rx="1.200" fill={C.recovery} opacity={0.35 + 0.65 * ((n + 1) / Math.round(h(q.r!) / 4 || 1))} />)}
        {q.s === null && q.r === null && <circle cx={x} cy={mid} r="2" fill={C.ink3} />}
        {(mode === 'days' || cols.length < 9 || j % 2 === cols.length % 2 || W > 560) && <text className="tick" x={x} y={H - 4} textAnchor="middle">{q.l}</text>}</g> })}</svg></div>}
    <p className="hint">Strain rises above the line, recovery hangs below it. {mode === 'days' ? 'The green mark is the strain range that fit that day.' : 'Each column is the average of a week.'}</p>
  </div>
}
