// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Issue, RocketConfig } from './api'
import { sensor, type Origin } from './wire/catalog'
import { useLang } from './lang'

export function Issues({ list, empty, fix }: { list: Issue[]; empty?: string; fix?: (r: RocketConfig) => void }) {
  const { L } = useLang()
  const order = { error: 0, warning: 1, info: 2 }
  const names = { error: L('Fehler', 'Error'), warning: L('Achtung', 'Caution'), info: L('Hinweis', 'Note') }
  if (!list.length) return empty ? <p className="ok-line"><Mark kind="good" />{empty}</p> : null
  return <ul className="issues">{[...list].sort((a, b) => order[a.level] - order[b.level]).map((i, k) =>
    <li key={k} className={i.level}><Mark kind={i.level === 'error' ? 'bad' : i.level === 'warning' ? 'warn' : 'info'} /><span><b>{names[i.level]}: </b>{L(i.text)}
      {fix && !!i.fixes?.length && <span className="fixes">{L('So geht es:', 'This works:')}{i.fixes.map(f => <button key={f.text.en} onClick={() => fix(f.rocket)}>{L(f.text)}</button>)}</span>}</span></li>)}</ul>
}

/** Status sign. Shape and colour both carry the meaning. */
export function Mark({ kind }: { kind: 'good' | 'bad' | 'warn' | 'info' | 'wait' | 'busy' }) {
  const p = { good: 'M4.500 8.300l2.400 2.400 4.600-5.200', bad: 'M5.300 5.300l5.400 5.400M10.700 5.300l-5.400 5.400', warn: 'M8 4.300v4.500M8 11.300v.4', info: 'M8 7.300v4.300M8 4.500v.4', wait: '', busy: '' }[kind]
  return <svg className={'mark ' + kind} viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><circle cx="8" cy="8" r="7" /><path d={p} /></svg>
}

export function Figure({ label, value, unit, note }: { label: string; value: string; unit?: string; note?: string }) {
  return <div className="figure" title={note}><dt>{label}</dt><dd>{value}{unit && <small> {unit}</small>}</dd></div>
}

export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; note?: string }[]; onChange: (v: T) => void }) {
  return <fieldset className="choice"><legend>{label}</legend><div>{options.map(o =>
    <label key={o.value} className={o.value === value ? 'on' : ''}><input type="radio" name={label} checked={o.value === value} onChange={() => onChange(o.value)} /><span>{o.label}{o.note && <small>{o.note}</small>}</span></label>)}</div></fieldset>
}

export function Slider({ label, value, min, max, step, show, onChange, id }: { id: string; label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  return <div className="slider"><label htmlFor={id}>{label}<output>{show}</output></label>
    <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(+e.target.value)} /></div>
}

export function Panel({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return <section className={'panel ' + className}><h2>{title}</h2>{children}</section>
}

type Pt = { t: number; v: number }
/** Which sensors an event or value comes from, and by which rule */
export function From({ origin }: { origin?: Origin }) {
  const { L } = useLang()
  return origin ? <div className="from"><p>{origin.from.map(s => <span key={s} className={s === 'program' ? 'order' : ''} title={L(sensor(s).where)}>{L(sensor(s).name)}</span>)}</p><small>{L(origin.rule)}</small></div> : null
}

/** One measured value over time, with flight phases and a crosshair. */
export function Chart({ from = 0, title, unit, data, marks, cursor, onCursor, digits = 1 }: {
  from?: number; title: string; unit: string; data: Pt[]; marks: { t: number; label: string }[]; cursor: number | null; onCursor?: (t: number | null) => void; digits?: number
}) {
  const { N } = useLang()
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(300)
  useEffect(() => { const o = new ResizeObserver(() => setW(box.current?.clientWidth || 300)); o.observe(box.current!); return () => o.disconnect() }, [])
  const H = 118, l = 42, r = 8, top = 8, bottom = 18
  const t0 = from, t1 = Math.max(t0 + 12, data.at(-1)?.t ?? 0), vs = data.map(d => d.v)
  const step = (span: number) => { const p = 10 ** Math.floor(Math.log10(span / 3)); return [1, 2, 5, 10].map(m => m * p).find(s => span / s <= 4) ?? span }
  let lo = Math.min(0, ...vs), hi = Math.max(5, ...vs)
  const s = step(hi - lo); lo = Math.floor(lo / s) * s; hi = Math.ceil(hi / s) * s
  const X = (t: number) => l + ((t - t0) / (t1 - t0)) * (w - l - r), Y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * (H - top - bottom)
  const ticks: number[] = []; for (let v = lo; v <= hi + 1e-6; v += s) ticks.push(v)
  const times: number[] = []; for (let g = step(t1 - t0), t = Math.ceil(t0 / g) * g; t <= t1; t += g) times.push(t)
  const at = cursor === null || !data.length ? null : data.reduce((a, b) => (Math.abs(b.t - cursor) < Math.abs(a.t - cursor) ? b : a))
  const move = (e: React.PointerEvent) => { const b = e.currentTarget.getBoundingClientRect(); onCursor?.(Math.min(t1, Math.max(t0, t0 + ((e.clientX - b.left - l) / (w - l - r)) * (t1 - t0)))) }
  return <div className="chart" ref={box}>
    <div className="chart-head"><h3>{title}</h3><span>{at ? `${N(at.v, digits)} ${unit} · ${N(at.t, 1)} s` : unit}</span></div>
    <svg width={w} height={H} role="img" aria-label={title} onPointerMove={move} onPointerLeave={() => onCursor?.(null)}>
      {ticks.map(v => <g key={v}><line x1={l} x2={w - r} y1={Y(v)} y2={Y(v)} className={v === 0 ? 'axis' : 'grid'} /><text x={l - 6} y={Y(v) + 4} textAnchor="end">{N(v)}</text></g>)}
      {times.map(t => <text key={t} x={X(t)} y={H - 4} textAnchor="middle">{t}</text>)}
      {marks.filter(m => m.t >= t0).map((m, i) => <line key={i} x1={X(m.t)} x2={X(m.t)} y1={top} y2={H - bottom} className="phase"><title>{m.label}</title></line>)}
      {data.length > 1 && <path className="line" d={'M' + data.map(d => X(d.t).toFixed(1) + ',' + Y(d.v).toFixed(1)).join('L')} />}
      {at && <><line x1={X(at.t)} x2={X(at.t)} y1={top} y2={H - bottom} className="cross" /><circle cx={X(at.t)} cy={Y(at.v)} r="4.500" className="dot" /></>}
    </svg>
  </div>
}
