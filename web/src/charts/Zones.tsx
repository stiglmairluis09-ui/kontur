import { zoneBpm } from '@core'
import type { ReactNode } from 'react'
import { dur } from '../store'
import { ZONE, ZONE_FEEL, ZONE_NAME } from '../ui'

/** One bar for the proportions, one line per part for the numbers. Rows run from the top level down. */
function Shares({ rows, label, empty }: { rows: { name: string; sub: ReactNode; color: string; min: number }[]; label: string; empty: string }) {
  if (!rows.some(q => q.min)) return <p className="quiet">{empty}</p>
  return <div className="zonebar"><div role="img" aria-label={`${label}: ${rows.map(q => `${q.name} ${q.min} minutes`).join(', ')}`}>{rows.map(q => q.min > 0 && <i key={q.name} style={{ flexGrow: q.min, background: q.color }} />)}</div>
    <ul>{[...rows].reverse().map(q => <li key={q.name} className={q.min ? '' : 'nil'}><i style={{ background: q.color }} /><span>{q.name}</span><small>{q.sub}</small><b>{q.min ? dur(q.min) : '–'}</b></li>)}</ul></div>
}
/** Minutes per heart-rate zone */
export function ZoneBar({ z, maxHr }: { z: number[]; maxHr: number }) {
  return <Shares label="Time in heart-rate zones" empty="Heart rate stayed below the training zones." rows={z.map((min, i) => { const [a, b] = zoneBpm(i, maxHr); return { name: ZONE_NAME[i], sub: <><em className="zf">{ZONE_FEEL[i]}, </em>{b === null ? `from ${a}` : `${a} to ${b}`} bpm</>, color: ZONE[i], min } })} />
}
/** Minutes at each stress level */
export const LevelBar = Shares
