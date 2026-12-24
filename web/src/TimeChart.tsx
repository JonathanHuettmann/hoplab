// SPDX-License-Identifier: GPL-3.0-or-later
// One measured value over time. The scale follows the values, gaps stay gaps, and dragging picks a section.
import { useEffect, useRef, useState } from 'react'
import { useLang } from './lang'

export type Point = [t: number, v: number]

/** Keeps the lowest and highest point of each step, so that long series draw fast and no peak gets lost. */
export function thin(points: Point[], step: number): Point[] {
  const out: Point[] = []
  let slot = NaN, low: Point = [0, 0], high = low
  const flush = () => { if (Number.isNaN(slot)) return; out.push(low[0] <= high[0] ? low : high); if (low !== high) out.push(low[0] <= high[0] ? high : low) }
  for (const p of points) {
    const s = Math.floor(p[0] / step)
    if (s !== slot) { flush(); slot = s; low = high = p } else if (p[1] < low[1]) low = p; else if (p[1] >= high[1]) high = p
  }
  flush()
  return out
}

/** Splits a series where no values arrived for much longer than usual. */
export function pieces(points: Point[], every: number): Point[][] {
  const out: Point[][] = [], gap = Math.max(1.5, every * 6)
  points.forEach((p, i) => { if (!i || p[0] - points[i - 1][0] > gap) out.push([p]); else out.at(-1)!.push(p) })
  return out
}

/** Limits of the value axis: they leave room and do not blow up noise in the last digit. */
export function scale(values: number[], digits: number) {
  let lo = Infinity, hi = -Infinity
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v }
  if (lo > hi) { lo = 0; hi = 1 }
  const least = 8 * 10 ** -digits
  if (hi - lo < least) { const m = (hi + lo) / 2; lo = m - least / 2; hi = m + least / 2 }
  const raw = (hi - lo) / 3, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(m => m * p).find(s => s >= raw * 0.999)!
  const from = Math.floor(lo / step + 1e-9) * step, to = Math.ceil(hi / step - 1e-9) * step
  return { lo: from, hi: to, step, digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) }
}

const STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400, 172800, 604800]
/** 5 s, 2:05, 1:02:05. Only as precise as the section needs. */
export function clock(t: number, span: number): string {
  const s = Math.abs(t), digits = span < 3 ? 2 : span < 20 && s % 1 > 0.01 ? 1 : 0, sign = t < -1e-9 ? '-' : '', two = (n: number) => String(n).padStart(2, '0')
  if (span <= 120) return sign + s.toLocaleString(document.documentElement.lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }) + ' s'
  const r = Math.round(s), h = Math.floor(r / 3600), m = Math.floor(r / 60) % 60
  return sign + (h ? `${h}:${two(m)}:${two(r % 60)}` : `${m}:${two(r % 60)}`)
}

export function TimeChart({ title, sub, unit, digits, points, from, to, every, marks = [], cursor, onCursor, onPick, value }: {
  title: string; sub: string; unit: string; digits: number; points: Point[]; from: number; to: number; every: number
  marks?: { t: number; text: string }[]; cursor: number | null; onCursor: (t: number | null) => void; onPick?: (from: number, to: number) => void; value?: { v: number; old: boolean }
}) {
  const { N, L } = useLang(), box = useRef<HTMLDivElement>(null), [w, setW] = useState(400), [drag, setDrag] = useState<[number, number] | null>(null)
  useEffect(() => { const o = new ResizeObserver(() => setW((box.current?.clientWidth ?? 424) - 24)); o.observe(box.current!); return () => o.disconnect() }, [])
  const H = 170, r = 10, top = 10, bottom = 22, y = scale(points.map(p => p[1]), digits), label = (v: number) => N(v, y.digits), span = to - from
  const ticks: number[] = []; for (let i = 0; i <= Math.round((y.hi - y.lo) / y.step); i++) ticks.push(y.lo + i * y.step)
  const l = 12 + Math.max(...ticks.map(v => label(v).length)) * 7
  const X = (t: number) => l + ((t - from) / span) * (w - l - r), Y = (v: number) => top + (1 - (v - y.lo) / (y.hi - y.lo)) * (H - top - bottom)
  const g = STEPS.find(s => span / s <= Math.max(2, (w - l) / 90)) ?? span
  const times: number[] = []; for (let i = Math.ceil(from / g - 1e-6); i * g <= to + 1e-6; i++) times.push(i * g)
  const near = cursor === null || !points.length ? null : points.reduce((a, b) => (Math.abs(b[0] - cursor) < Math.abs(a[0] - cursor) ? b : a))
  const at = near && Math.abs(near[0] - cursor!) <= Math.max(every * 6, span / 40) ? near : null
  const timeAt = (e: React.PointerEvent) => { const b = e.currentTarget.getBoundingClientRect(); return Math.min(to, Math.max(from, from + ((e.clientX - b.left - l) / (w - l - r)) * span)) }
  const drop = () => { if (drag && onPick && Math.abs(drag[1] - drag[0]) > span / 100) onPick(Math.min(...drag), Math.max(...drag)); setDrag(null) }
  return <figure className="tchart" ref={box}>
    <figcaption><span><b>{title}</b>{sub && <small>{sub}</small>}</span>
      <span className={'now' + (value?.old && !at ? ' old' : '')}>{at ? <><strong>{N(at[1], digits)}</strong> {unit}<small>{clock(at[0], span)}</small></> : value ? <><strong>{N(value.v, digits)}</strong> {unit}{value.old && <small>{L('alter Wert', 'old value')}</small>}</> : unit}</span></figcaption>
    <svg width={w} height={H} role="img" aria-label={`${title}${unit && ', ' + unit}`} className={onPick ? 'pickable' : ''}
      onPointerDown={e => { if (onPick && e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); const t = timeAt(e); setDrag([t, t]) } }}
      onPointerMove={e => { const t = timeAt(e); onCursor(t); if (drag) setDrag([drag[0], t]) }} onPointerUp={drop} onPointerCancel={() => setDrag(null)} onPointerLeave={() => onCursor(null)}>
      {ticks.map(v => <g key={v}><line x1={l} x2={w - r} y1={Y(v)} y2={Y(v)} className="grid" /><text x={l - 7} y={Y(v) + 4} textAnchor="end">{label(v)}</text></g>)}
      {times.map(t => { const x = X(t); return <text key={t} x={Math.min(x, w - r)} y={H - 5} textAnchor={x > w - r - 24 ? 'end' : 'middle'}>{clock(t, span)}</text> })}
      {drag && <rect className="section" x={X(Math.min(...drag))} width={Math.abs(X(drag[1]) - X(drag[0]))} y={top} height={H - top - bottom} />}
      {marks.filter(m => m.t >= from && m.t <= to).map((m, i) => <line key={i} x1={X(m.t)} x2={X(m.t)} y1={top} y2={H - bottom} className="mark-line"><title>{m.text}</title></line>)}
      {pieces(points, every).map((p, i) => p.length > 1 ? <path key={i} className="line" d={'M' + p.map(d => X(d[0]).toFixed(1) + ',' + Y(d[1]).toFixed(1)).join('L')} /> : <circle key={i} className="dot" cx={X(p[0][0])} cy={Y(p[0][1])} r="2.500" />)}
      {at && <><line x1={X(at[0])} x2={X(at[0])} y1={top} y2={H - bottom} className="cross" /><circle cx={X(at[0])} cy={Y(at[1])} r="4.500" className="dot" /></>}
    </svg>
  </figure>
}
