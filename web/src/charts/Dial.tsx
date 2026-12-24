/**
 * The day as a ring with 24 hours, midnight at the top. Inside is what was measured: last night and
 * the effort of the day. Outside is what lies ahead: tonight's sleep, with two handles, and the time
 * in which training still fits.
 */
import { clamp, HOUR, MIN, reserve, zoneOf, type DayRecords, type NightPlan, type SleepFacts } from '@core'
import { useMemo, useRef, useState } from 'react'
import { dur, haptic, hourLabel, time } from '../store'
import { C, ZONE } from '../ui'

const S = 360, M = S / 2, R = 145, IN = 101
const frac = (t: number) => { const d = new Date(t); return (d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60) / 1440 }
const at = (f: number, r: number): [number, number] => { const a = f * Math.PI * 2; return [M + Math.sin(a) * r, M - Math.cos(a) * r] }
function arc(a: number, b: number, r: number) { let s = b - a; if (s < 0) s += 1; const [x, y] = at(a, r), [u, v] = at(a + s, r); return `M${x} ${y}A${r} ${r} 0 ${s > 0.5 ? 1 : 0} 1 ${u} ${v}` }

/** Keeps the page from scrolling while a knob is dragged, also in browsers whose touch-action does not reach into an SVG */
const hold = (el: SVGGElement | null) => { if (!el) return; const f = (e: TouchEvent) => e.preventDefault(); el.addEventListener('touchstart', f, { passive: false }); return () => el.removeEventListener('touchstart', f) }

interface Props { now: number; plan: NightPlan; bed: number; wake: number; onBed: (t: number) => void; onWake: (t: number) => void; last: SleepFacts | null; r: DayRecords | null | undefined; rest: number; maxHr: number; train: number | null; label: string }
export function Dial({ now, plan, bed, wake, onBed, onWake, last, r, rest, maxHr, train, label }: Props) {
  const svg = useRef<SVGSVGElement>(null), [drag, setDrag] = useState<'bed' | 'wake' | null>(null)
  const ticks = useMemo(() => {
    if (!r) return []
    const from = last && last.end > r.dayStart ? last.end : r.dayStart, n = new Map<number, [number, number]>()
    for (const h of r.hr) if (h.t >= from && h.t <= now) { const k = Math.floor((h.t - r.dayStart) / (7.5 * MIN)), o = n.get(k) ?? [0, 0]; n.set(k, [o[0] + h.v, o[1] + 1]) }
    return [...n.entries()].map(([k, [s, c]]) => ({ f: (k + 0.5) / 192, x: reserve(s / c, rest, maxHr), z: zoneOf(s / c, maxHr) }))
  }, [r, last, now, rest, maxHr])
  const move = (which: 'bed' | 'wake', e: React.PointerEvent) => {
    const b = svg.current!.getBoundingClientRect(), a = Math.atan2(e.clientX - b.left - b.width / 2, b.top + b.height / 2 - e.clientY), min = Math.round((((a / (Math.PI * 2) + 1) % 1) * 1440) / 5) * 5, cur = which === 'bed' ? bed : wake, d = new Date(cur)
    let t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, min).getTime(); if (t > cur + 12 * HOUR) t -= 24 * HOUR; if (t < cur - 12 * HOUR) t += 24 * HOUR
    t = which === 'bed' ? clamp(t, wake - 14 * HOUR, wake - 3 * HOUR) : clamp(t, plan.morning + 3 * HOUR, plan.morning + 14 * HOUR)
    if (t !== cur) { haptic(); which === 'bed' ? onBed(t) : onWake(t) }
  }
  const knob = (which: 'bed' | 'wake', t: number, name: string) => {
    const [x, y] = at(frac(t), R)
    return <g ref={hold} className={`knob ${drag === which ? 'on' : ''}`} transform={`translate(${x} ${y})`} role="slider" tabIndex={0} aria-label={name} aria-valuemin={0} aria-valuemax={1440} aria-valuenow={Math.round(frac(t) * 1440)} aria-valuetext={time(t)}
      onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag(which); haptic('soft') }} onPointerMove={e => { if (drag === which) move(which, e) }} onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)}
      onKeyDown={e => { const k = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 5 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -5 : 0; if (k) { e.preventDefault(); which === 'bed' ? onBed(t + k * MIN) : onWake(t + k * MIN) } }}>
      <circle r="30" fill="transparent" /><circle r="17" fill="#EFF1FA" />{which === 'bed' ? <path d="M4.800 2.700A6.800 6.800 0 1 1-2.300-6.200 5.400 5.400 0 0 0 4.800 2.700z" fill="#1B1236" /> : <g stroke="#1B1236" strokeWidth="1.900" strokeLinecap="round"><circle r="3.400" fill="#1B1236" />{Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return <path key={i} d={`M${Math.cos(a) * 6} ${Math.sin(a) * 6}L${Math.cos(a) * 8} ${Math.sin(a) * 8}`} /> })}</g>}
    </g>
  }
  const fb = frac(bed), fw = frac(wake), left = bed - now, [nx, ny] = at(frac(now), IN - 14), [mx, my] = at(frac(now), R + 15)
  return <div className="dial"><svg ref={svg} viewBox={`0 0 ${S} ${S}`}>
    <circle cx={M} cy={M} r={R} fill="none" stroke="rgba(160,174,255,.075)" strokeWidth="30" />
    {Array.from({ length: 96 }, (_, i) => { const [a, b] = at(i / 96, R - 15), [c, d] = at(i / 96, R - (i % 4 ? 11 : 6)); return <path key={i} d={`M${a} ${b}L${c} ${d}`} stroke="rgba(176,188,255,.2)" strokeWidth="1" /> })}
    {train !== null && train > now && <g fill="none" stroke={C.strain}><path d={arc(frac(now), frac(train), R)} strokeWidth="30" opacity=".16" />{[-9, -3, 3, 9].map(o => <path key={o} d={arc(frac(now), frac(train), R + o)} strokeWidth="1.300" opacity=".75" strokeDasharray="1 5" strokeLinecap="round" />)}</g>}
    <g fill="none" stroke={C.sleep}><path d={arc(fb, fw, R)} strokeWidth="30" opacity=".26" />{[-13, -8.500, -4, .500, 5, 9.500].map((o, i) => <path key={o} d={arc(fb, fw, R + o)} strokeWidth="1.100" opacity={0.4 + i * 0.09} />)}<path d={arc(fb, fw, R + 14)} strokeWidth="2.600" /></g>
    <circle cx={M} cy={M} r={IN} fill="none" stroke="rgba(176,188,255,.14)" />
    {last && <path d={arc(frac(last.start), frac(last.end), IN)} fill="none" stroke={C.sleep} strokeWidth="5" strokeLinecap="round" opacity=".75" />}
    {ticks.map(q => { const { z } = q, l = 2 + Math.max(0, q.x - 0.05) * 23, [a, b] = at(q.f, IN - 2), [c, d] = at(q.f, IN + l * 0.95); return <path key={q.f} d={`M${a} ${b}L${c} ${d}`} stroke={z ? ZONE[z - 1] : '#59627F'} strokeWidth="2" strokeLinecap="round" /> })}
    <path d={`M${nx} ${ny}L${mx} ${my}`} stroke="#fff" strokeWidth="1.500" opacity=".85" /><circle cx={nx} cy={ny} r="3" fill="#fff" />
    {[0, 6, 12, 18].map(h => { const [a, b] = at(h / 24, IN - 22); return <text key={h} className="tick" x={a} y={b + 4} textAnchor="middle">{hourLabel(h)}</text> })}
    {knob('bed', bed, 'Bedtime')}{knob('wake', wake, 'Wake-up time')}
  </svg><div className="dialmid" aria-live="polite"><span>{drag === 'wake' ? 'Wake up' : label}</span><b>{time(drag === 'wake' ? wake : bed)}</b><small>{drag === 'wake' ? `then lights out at ${time(bed)}` : left > 90_000 ? `in ${dur(left / MIN)}` : 'now'}</small></div></div>
}
