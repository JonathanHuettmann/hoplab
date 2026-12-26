// SPDX-License-Identifier: GPL-3.0-or-later
// Several values of the same unit over time, in one chart.
import { useEffect, useRef, useState } from 'react'
import { useLang } from '../lang'
import { clock, pieces, scale, type Point } from '../TimeChart'

/** Fixed order, checked for colour vision deficiencies. A sixth curve gets a chart of its own. */
export const COLOURS = ['#fe3a04', '#1f6fb2', '#c98500', '#00937d', '#8a4fbf']
const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200]

export type Series = { id: string; name: string; digits: number; points: Point[] }

export function Plot({ series, unit, from, to, marks, cursor, onCursor, onTime, onPick, height }: {
  series: Series[]; unit: string; from: number; to: number; marks: { t: number; text: string }[]; cursor: number | null; onCursor: (t: number | null) => void
  onTime?: (t: number) => void; onPick?: (a: number, b: number) => void; height: number
}) {
  const { N } = useLang(), box = useRef<HTMLDivElement>(null), [w, setW] = useState(400), [drag, setDrag] = useState<[number, number] | null>(null)
  useEffect(() => { const o = new ResizeObserver(() => setW((box.current?.clientWidth || 412) - 12)); o.observe(box.current!); return () => o.disconnect() }, [])
  const H = Math.max(70, height - 28), top = 8, bottom = 18, r = 8, digits = Math.max(...series.map(s => s.digits)), y = scale(series.flatMap(s => s.points.map(p => p[1])), digits), span = Math.max(0.1, to - from)
  const ticks: number[] = []; for (let i = 0; i <= Math.round((y.hi - y.lo) / y.step); i++) ticks.push(y.lo + i * y.step)
  const label = (v: number) => N(v, y.digits), l = 10 + Math.max(...ticks.map(v => label(v).length)) * 7
  const X = (t: number) => l + ((t - from) / span) * (w - l - r), Y = (v: number) => top + (1 - (v - y.lo) / (y.hi - y.lo)) * (H - top - bottom)
  const g = STEPS.find(s => span / s <= Math.max(2, (w - l) / 80)) ?? span, times: number[] = []
  for (let i = Math.ceil(from / g - 1e-6); i * g <= to + 1e-6; i++) times.push(i * g)
  const timeAt = (e: React.PointerEvent) => { const b = e.currentTarget.getBoundingClientRect(); return Math.min(to, Math.max(from, from + ((e.clientX - b.left - l) / (w - l - r)) * span)) }
  const value = (s: Series) => {
    if (!s.points.length) return null
    if (cursor === null) return s.points.at(-1)!
    const p = s.points.reduce((a, b) => (Math.abs(b[0] - cursor) < Math.abs(a[0] - cursor) ? b : a))
    return Math.abs(p[0] - cursor) < span / 20 ? p : null
  }
  const drop = () => {
    if (drag && onPick && Math.abs(drag[1] - drag[0]) > span / 60) onPick(Math.min(...drag), Math.max(...drag)); else if (drag) onTime?.(drag[1])
    setDrag(null)
  }
  return <div className="plot" ref={box}>
    <div className="plot-head">{series.map((s, i) => { const v = value(s); return <span key={s.id}><i style={{ background: COLOURS[i] }} />{s.name} <b>{v ? N(v[1], s.digits) : '-'}</b></span> })}<small>{unit}</small></div>
    <svg width={w} height={H} role="img" aria-label={series.map(s => s.name).join(', ') + (unit && ', ' + unit)} className={onPick ? 'pickable' : ''}
      onPointerDown={e => { if (e.button === 0 && (onPick || onTime)) { e.currentTarget.setPointerCapture(e.pointerId); const t = timeAt(e); setDrag([t, t]) } }}
      onPointerMove={e => { const t = timeAt(e); onCursor(t); if (drag) setDrag([drag[0], t]) }} onPointerUp={drop} onPointerCancel={() => setDrag(null)} onPointerLeave={() => onCursor(null)}>
      {ticks.map(v => <g key={v}><line x1={l} x2={w - r} y1={Y(v)} y2={Y(v)} className="grid" /><text x={l - 6} y={Y(v) + 4} textAnchor="end">{label(v)}</text></g>)}
      {times.map(t => <text key={t} x={Math.min(X(t), w - r)} y={H - 4} textAnchor={X(t) > w - r - 22 ? 'end' : 'middle'}>{clock(t, span)}</text>)}
      {marks.filter(m => m.t >= from && m.t <= to).map((m, i) => <line key={i} x1={X(m.t)} x2={X(m.t)} y1={top} y2={H - bottom} className="phase"><title>{m.text}</title></line>)}
      {drag && Math.abs(drag[1] - drag[0]) > span / 60 && <rect className="section" x={X(Math.min(...drag))} width={Math.abs(X(drag[1]) - X(drag[0]))} y={top} height={H - top - bottom} />}
      {series.map((s, i) => pieces(s.points, 0.5).map((p, k) => p.length > 1 && <path key={s.id + k} className="line" style={{ stroke: COLOURS[i] }} d={'M' + p.map(d => X(d[0]).toFixed(1) + ',' + Y(d[1]).toFixed(1)).join('L')} />))}
      {cursor !== null && cursor >= from && cursor <= to && <line x1={X(cursor)} x2={X(cursor)} y1={top} y2={H - bottom} className="cross" />}
    </svg>
  </div>
}
