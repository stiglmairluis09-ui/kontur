import { dur } from '../store'
import { ZONE, ZONE_NAME } from '../ui'

/** Where each zone begins, as a share of heart-rate reserve */
export const EDGES = [0.3, 0.5, 0.65, 0.8, 0.9]
/** Minutes per zone: one bar for the proportions, one line per zone for the numbers */
export function ZoneBar({ z, rest, maxHr }: { z: number[]; rest: number; maxHr: number }) {
  const sum = z.reduce((a, b) => a + b, 0); if (!sum) return <p className="quiet">Heart rate stayed below the training zones.</p>
  const at = (q: number) => Math.round(rest + q * (maxHr - rest))
  return <div className="zonebar"><div role="img" aria-label={z.map((v, i) => `${ZONE_NAME[i]} ${v} minutes`).join(', ')}>{z.map((v, i) => v > 0 && <i key={i} style={{ flexGrow: v, background: ZONE[i] }} />)}</div>
    <ul>{z.map((v, i) => ({ v, i })).reverse().map(({ v, i }) => <li key={i} className={v ? '' : 'nil'}><i style={{ background: ZONE[i] }} /><span>{ZONE_NAME[i]}</span><small>{i === 4 ? `over ${at(EDGES[4])}` : `${at(EDGES[i])} to ${at(EDGES[i + 1])}`} bpm</small><b>{v ? dur(v) : '–'}</b></li>)}</ul></div>
}
