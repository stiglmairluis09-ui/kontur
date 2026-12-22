/**
 * Sleep stages and heart rate on one shared time axis with one shared cursor.
 * Stages are drawn as a dive: awake is the surface, deep sleep the deepest point. Vertical
 * edges sit exactly on the recorded transition times. The cursor shows real readings only,
 * with their own timestamp when it differs from the cursor.
 */
import { between, dur0, mean, MIN, nearest, type Sample, type SleepSession, type Stage } from '@core'
import { scaleLinear } from 'd3-scale'
import { memo, useId, useMemo } from 'react'
import { haptic, time } from '../store'
import { C, STAGE, STAGE_NAME, useSize } from '../ui'
import { bandPath, echoes, gapOf, path, runs, swell, timeTicks, useScrub, type P } from './base'

type Key = 'awake' | 'rem' | 'light' | 'deep'
const LANES: Key[] = ['awake', 'rem', 'light', 'deep']
const lane = (s: Stage) => (s === 'asleep' ? 2 : LANES.indexOf(s))
interface Props { s: SleepSession; hr: Sample[]; hrv: Sample[]; rr: Sample[]; pick: Key | null; onPick: (k: Key | null) => void; typical: Partial<Record<Key, number | null>> }

export function SleepStudio({ s, hr: allHr, hrv, rr, pick, onPick, typical }: Props) {
  const [ref, W] = useSize<HTMLDivElement>(), wide = W > 640, left = wide ? 58 : 46
  const HY = wide ? 280 : 236, HR = wide ? 176 : 148, gap = 34, iw = Math.max(1, W - left)
  const cur = useScrub(s.start, s.end, left, iw, 5 * MIN)
  const hr = useMemo(() => between(allHr, s.start, s.end + 1), [allHr, s])
  const x = useMemo(() => scaleLinear([s.start, s.end], [left, left + iw]), [s, iw])
  const hs = useMemo(() => { const v = hr.map(h => h.v), lo = v.length ? Math.min(...v) : 40, hi = v.length ? Math.max(...v) : 80; return scaleLinear([lo - 4, hi + 3], [HR - 6, 14]) }, [hr, HR])
  const stage = cur.t === null ? null : s.stages.find(g => cur.t! >= g.start && cur.t! < g.end) ?? s.stages.find(g => Math.abs(g.end - cur.t!) < MIN) ?? null
  const h = cur.t === null ? null : nearest(hr, cur.t, 10 * MIN), v = cur.t === null ? null : nearest(hrv, cur.t, 6 * MIN), b = cur.t === null ? null : nearest(rr, cur.t, 6 * MIN)
  const cx = cur.t === null ? 0 : x(cur.t)
  const byStage = useMemo(() => Object.fromEntries(LANES.map(k => [k, mean(s.stages.filter(g => g.stage === k).flatMap(g => between(hr, g.start, g.end).map(q => q.v)))])) as Record<Key, number | null>, [s, hr])
  const total = (k: Key) => s.stages.filter(g => g.stage === k).reduce((a, g) => a + (g.end - g.start) / MIN, 0)
  const all = (s.end - s.start) / MIN, staged = s.stages.some(g => g.stage === 'deep' || g.stage === 'rem')
  const read = cur.t !== null && <>
    <b>{time(cur.t)}</b>
    <em>{stage ? <><i style={{ background: STAGE[stage.stage] }} />{STAGE_NAME[stage.stage]}</> : 'No stage recorded'}</em>
    <dl>
      <div><dt>Heart rate</dt><dd>{h ? <>{h.v} <small>bpm</small></> : 'No reading'}</dd></div>
      <div><dt>HRV</dt><dd>{v ? <>{Math.round(v.v)} <small>ms</small></> : 'No reading'}</dd></div>
      <div><dt>Breathing</dt><dd>{b ? <>{b.v.toFixed(1)} <small>/min</small></> : 'No reading'}</dd></div>
    </dl>
    {h && Math.abs(h.t - cur.t) >= MIN && <p>Heart rate measured at {time(h.t)}</p>}
  </>
  const tip = wide && !cur.touch
  return <div className="studio" ref={ref}>
    {!tip && <div className={`dock ${read ? 'on' : ''}`} aria-live="polite">{read}</div>}
    {W > 0 && <div className="plot" style={{ height: HY + gap + HR + 26 }} {...cur.on} tabIndex={0} role="slider" aria-label="Position in the night" aria-valuemin={s.start} aria-valuemax={s.end} aria-valuenow={cur.t ?? s.start} aria-valuetext={cur.t !== null ? `${time(cur.t)}, ${stage ? STAGE_NAME[stage.stage] : 'no stage recorded'}, ${h ? `${h.v} beats per minute` : 'no heart rate'}` : 'Use arrow keys to move through the night'}>
      <Night s={s} x={x} H={HY} W={W} pick={pick} />
      <Pulse s={s} hr={hr} x={x} y={hs} H={HR} W={W} top={HY + gap} />
      {cur.t !== null && <svg className="cur" width={W} height={HY + gap + HR + 26} aria-hidden="true">
        <line x1={cx} x2={cx} y1={4} y2={HY + gap + HR} />
        {stage && <circle cx={cx} cy={laneY(lane(stage.stage), HY)} r="6.500" fill={STAGE[stage.stage]} />}
        {h && <><circle className="ping" cx={x(h.t)} cy={HY + gap + hs(h.v)} r="6" /><circle cx={x(h.t)} cy={HY + gap + hs(h.v)} r="5.500" fill={C.ink} /></>}
      </svg>}
      {tip && read && <div className="tip" style={{ transform: `translate(${Math.min(W - 214, Math.max(4, cx > W - 240 ? cx - 224 : cx + 20))}px, ${HY * 0.18}px)` }}>{read}</div>}
    </div>}
    <p className="hint">{tip ? 'Move' : 'Drag'} along the night to read stage, heart rate, HRV and breathing at any minute.</p>
    {staged && <div className="stages" role="group" aria-label="Sleep stages. Select one to highlight it">
      {LANES.map(k => { const m = total(k), t = typical[k]; return <button key={k} aria-pressed={pick === k} onClick={() => { haptic(); onPick(pick === k ? null : k) }} style={{ '--c': STAGE[k], flexGrow: 1 } as React.CSSProperties}>
        <span className="bar"><i style={{ width: `${(m / all) * 100}%` }} />{t != null && <u style={{ left: `${(t / all) * 100}%` }} title="Your average" />}</span>
        <strong>{STAGE_NAME[k]}</strong><b>{dur0(m)}</b><span>{Math.round((m / all) * 100)}% of the night</span><span>{byStage[k] !== null ? `Pulse ${Math.round(byStage[k]!)} bpm` : 'No pulse data'}</span></button> })}
    </div>}
    {staged && <p className="note">The upright mark on each bar is your 30-day average.</p>}
  </div>
}

const laneY = (l: number, H: number) => 26 + (l * (H - 26 - 30)) / 3 + 7
const Night = memo(function Night({ s, x, H, W, pick }: { s: SleepSession; x: (t: number) => number; H: number; W: number; pick: Key | null }) {
  const id = useId(), th = 13, top = 8
  const g = s.stages.map(q => ({ ...q, a: x(q.start), b: x(q.end), l: lane(q.stage) }))
  // One connected outline: the lower edge follows the stage depth, corners rounded around the exact transition
  // Time without recorded stages stays empty instead of being bridged
  let d = '', edge = ''; const yb = (l: number) => laneY(l, H) + th / 2, joined = (i: number) => !!g[i] && !!g[i + 1] && g[i + 1].start - g[i].end < 2 * MIN
  g.forEach((q, i) => {
    const y = yb(q.l), n = joined(i) ? g[i + 1] : undefined
    if (!joined(i - 1)) { d += `M${q.a} ${top}V${y}`; edge += `M${q.a} ${y}` }
    if (n) { const r = Math.min(5, (q.b - q.a) / 2, (n.b - n.a) / 2), yn = yb(n.l), sg = Math.sign(yn - y); const e = `H${q.b - r}Q${q.b} ${y} ${q.b} ${y + sg * r}V${yn - sg * r}Q${q.b} ${yn} ${q.b + r} ${yn}`; d += e; edge += e } else { d += `H${q.b}V${top}Z`; edge += `H${q.b}` }
  })
  const stops = LANES.map((k, i) => ({ k, o: laneY(i, H) / H }))
  return <svg width={W} height={H} className="night" aria-hidden="true">
    <defs>
      <linearGradient id={`${id}f`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={H}><stop offset="0" stopColor={STAGE.awake} stopOpacity="0" />{stops.map((q, i) => <stop key={q.k} offset={q.o} stopColor={STAGE[q.k]} stopOpacity={0.05 + i * 0.15} />)}</linearGradient>
      <linearGradient id={`${id}l`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={H}>{stops.map(q => <stop key={q.k} offset={q.o} stopColor={STAGE[q.k]} />)}</linearGradient>
      <clipPath id={`${id}c`}><path d={d} /></clipPath>
    </defs>
    {LANES.map((k, i) => <line key={k} className="lane" x1={x(s.start)} x2={W} y1={laneY(i, H)} y2={laneY(i, H)} />)}
    <path d={d} fill={`url(#${id}f)`} opacity={pick ? 0.45 : 1} />
    <g clipPath={`url(#${id}c)`} opacity={pick ? 0.15 : 0.5}>{Array.from({ length: Math.floor(H / 9) }, (_, i) => <line key={i} x1={x(s.start)} x2={W} y1={i * 9 + 4} y2={i * 9 + 4} stroke={`url(#${id}l)`} strokeWidth=".7" opacity={0.15 + (i * 9) / H * 0.55} />)}</g>
    <path d={edge} fill="none" stroke={`url(#${id}l)`} strokeWidth="1.400" opacity={pick ? 0.25 : 0.8} />
    {g.map((q, i) => <rect key={i} className="cap" x={q.a} y={laneY(q.l, H) - th / 2} width={Math.max(1, q.b - q.a)} height={th} rx={Math.min(4.5, (q.b - q.a) / 2)} fill={STAGE[q.stage]} opacity={pick && pick !== q.stage ? 0.14 : 1} />)}
    {LANES.map((k, i) => <text key={k} className="lanel hi" x="0" y={laneY(i, H) + 4}>{STAGE_NAME[k].replace(' sleep', '')}</text>)}
  </svg>
})
const Pulse = memo(function Pulse({ s, hr, x, y, H, W, top }: { s: SleepSession; hr: Sample[]; x: (t: number) => number; y: ReturnType<typeof scaleLinear<number>>; H: number; W: number; top: number }) {
  const id = useId(), g = s.stages, span = s.end - s.start
  const segs = runs(hr, gapOf(hr)).map(r => { const v = swell(r, span / Math.max(1, x(s.end) - x(s.start))); return { p: v.map(q => [x(q.t), y(q.v)] as P), band: v.map(q => ({ x: x(q.t), a: y(q.lo), b: y(q.hi) })) } })
  const low = hr.length ? hr.reduce((a, b) => (b.v < a.v ? b : a)) : null, avg = mean(hr.map(h => h.v))
  return <svg width={W} height={H + 26} className="pulse" style={{ top }} aria-hidden="true">
    <defs><linearGradient id={id} gradientUnits="userSpaceOnUse" x1={x(s.start)} x2={x(s.end)}>{g.flatMap((q, i) => [<stop key={`${i}a`} offset={(q.start - s.start) / span} stopColor={STAGE[q.stage]} />, <stop key={`${i}b`} offset={(q.end - s.start) / span} stopColor={STAGE[q.stage]} />])}</linearGradient></defs>
    {y.ticks(3).map(t => <g key={t}><line className="lane" x1={x(s.start)} x2={W} y1={y(t)} y2={y(t)} /><text className="lanel" x="0" y={y(t) + 4}>{t}</text></g>)}
    <text className="lanel hi" x="0" y="-6">Heart rate, bpm</text>
    {segs.map(({ p, band }, i) => <g key={i}><path d={bandPath(band)} fill={`url(#${id})`} opacity=".24" />{echoes(p, H + 4, 7).map((d, j) => <path key={j} d={d} fill="none" stroke={`url(#${id})`} strokeWidth=".8" opacity={0.34 - j * 0.042} />)}<path d={path(p)} fill="none" stroke={`url(#${id})`} strokeWidth="2.400" strokeLinejoin="round" strokeLinecap="round" /></g>)}
    {avg !== null && <line className="avg" x1={x(s.start)} x2={W} y1={y(avg)} y2={y(avg)} />}
    {low && <g><circle cx={x(low.t)} cy={y(low.v)} r="3.500" fill={C.ink} /><text className="lanel hi" x={Math.min(W - 60, Math.max(30, x(low.t)))} y={Math.min(H + 2, y(low.v) + 17)} textAnchor="middle">Lowest {low.v}</text></g>}
    {!hr.length && <text className="lanel" x={W / 2} y={H / 2} textAnchor="middle">No heart rate was recorded this night</text>}
    {timeTicks(s.start, s.end, W - x(s.start)).map(t => <text key={t.t} className="tick" x={Math.min(W - 18, Math.max(x(s.start) + 16, x(t.t)))} y={H + 22} textAnchor="middle">{t.l}</text>)}
  </svg>
})
