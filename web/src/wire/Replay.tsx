// SPDX-License-Identifier: GPL-3.0-or-later
// After a trial flight: a timeline to play it again, the log of every run, and what one step or connection got and returned.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { Block, Route } from '../api'
import { phaseName, useLang } from '../lang'
import { variant } from '../project'
import { Mark } from '../ui'
import { colorOf, describe, eventOrigin, moduleOf, sayCondition, sayValue, sensor, step, type Origin, type Scope } from './catalog'
import { Icon, signOf } from './icons'
import { causeOf, indexAt, usedIn, verdicts, type Flow, type Ran, type Run, type Seen, type Trial } from './replay'

type Common = { scope: Scope; blocks: Map<string, Block>; routes: Map<string, Route>; trial: Trial }
export type Player = { k: number; t: number; playing: boolean; fast: number; seek: (t: number) => void; go: (k: number) => void; play: (on: boolean) => void; speed: (x: number) => void }

const HOP = 340 // ms a connection takes while playing
const quiet = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Walks through a trial flight. The flight time stops while a run is shown step by step, so that one can see what starts what. */
export function usePlayer(trial: Trial | null): Player {
  const [at, show] = useState({ k: 0, t: 0 }), pos = useRef(at), setAt = (p: { k: number; t: number }) => { pos.current = p; show(p) }, [playing, setPlaying] = useState(false), [fast, setFast] = useState(1)
  const ran = trial?.ran ?? [], end = Math.max(trial?.curve.at(-1)?.time ?? 0, ran.at(-1)?.time ?? 0)
  useEffect(() => {
    if (!trial) return
    setFast([1, 2, 5, 10, 20].find(x => end / x <= 20) ?? 20)
    if (quiet()) { setAt({ k: ran.length, t: end }); setPlaying(false) } else { setAt({ k: 0, t: 0 }); setPlaying(true) }
  }, [trial]) // eslint-disable-line
  useEffect(() => {
    if (!playing) return
    let frame = 0, last = performance.now(), wait = 0
    const shown = new Map<string, number>(), first = new Map<number, string>()
    const loop = (now: number) => {
      const dt = Math.min(100, now - last); last = now
      const p = pos.current, next = ran[p.k]
      if (p.k >= ran.length && p.t >= end) { setPlaying(false); return }
      if ((wait -= dt) <= 0) {
        if (next && next.time <= p.t + dt / 1000 * fast) {
          if (!first.has(next.run)) { const s = next.step ?? ''; first.set(next.run, s); shown.set(s, (shown.get(s) ?? 0) + 1) }
          // What repeats is shown slowly only the first two times
          wait = (shown.get(first.get(next.run)!) ?? 0) > 2 ? 0 : next.step ? HOP * 0.7 : HOP
          setAt({ k: p.k + 1, t: Math.max(p.t, next.time) })
        } else setAt({ k: p.k, t: Math.min(end, p.t + dt / 1000 * fast) })
      }
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [playing, fast, trial]) // eslint-disable-line
  return {
    ...at, playing, fast, speed: setFast,
    seek: t => { setPlaying(false); const x = Math.max(0, Math.min(end, t)); setAt({ t: x, k: indexAt(ran, x) }) },
    go: k => { setPlaying(false); const x = Math.max(0, Math.min(ran.length, k)); setAt({ k: x, t: x ? Math.max(0, ran[x - 1].time) : 0 }) },
    play: on => { if (on && at.k >= ran.length && at.t >= end) setAt({ k: 0, t: 0 }); setPlaying(on) },
  }
}

/** Height over time with the parts of the flight, and below one row per flow with a mark for every run. */
export function Timeline({ trial, player: p, flows, runs, blocks, scope, close }: Common & { player: Player; flows: Flow[]; runs: Run[]; close: () => void }) {
  const { L, N } = useLang(), box = useRef<HTMLDivElement>(null), [w, setW] = useState(600)
  useEffect(() => { const o = new ResizeObserver(() => setW(box.current?.clientWidth || 600)); o.observe(box.current!); return () => o.disconnect() }, [])
  const curve = trial.curve, end = Math.max(1, curve.at(-1)?.time ?? 1, trial.ran.at(-1)?.time ?? 0), top = Math.max(1, ...curve.map(c => c.height))
  const l = 28, r = 12, H = 64, head = 16, row = 13, h = head + H + 6 + flows.length * row, X = (t: number) => l + Math.max(0, t) / end * (w - l - r), Y = (v: number) => head + (1 - Math.max(0, v) / top) * H
  const phases = curve.filter((c, i) => !i || c.phase !== curve[i - 1].phase).filter(c => c.phase !== 'HOLD' && c.phase !== 'GAP' && c.phase !== 'BLIND')
  // Only names that have room
  let free = -1
  const names = phases.map(c => { const text = L(phaseName(c.phase, variant(scope.rocket))), x = X(c.time), show = x > free && x + text.length * 6 < w; if (show) free = x + text.length * 6.2 + 8; return { x, text, show } })
  const seek = (e: PointerEvent) => { const b = box.current!.getBoundingClientRect(); p.seek((e.clientX - b.left - l) / (w - l - r) * end) }
  const key = (e: KeyboardEvent) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); p.go(p.k + d) } }
  const now = curve.reduce((a, c) => (c.time <= p.t ? c : a), curve[0])
  return <section className="replay" aria-label={L('Wiedergabe des Probelaufs', 'Replay of the trial flight')}>
    <div className="replay-bar">
      <button className="icon go" id="replay-play" onClick={() => p.play(!p.playing)} aria-label={p.playing ? L('Anhalten', 'Pause') : L('Abspielen', 'Play')}><Icon name={p.playing ? 'pause' : 'play'} size={16} /></button>
      <button className="icon" id="replay-back" onClick={() => p.go(p.k - 1)} disabled={!p.k} aria-label={L('Ein Schritt zurück', 'One step back')}><Icon name="back" size={16} /></button>
      <button className="icon" id="replay-next" onClick={() => p.go(p.k + 1)} disabled={p.k >= trial.ran.length} aria-label={L('Ein Schritt weiter', 'One step on')}><Icon name="next" size={16} /></button>
      <select id="replay-speed" value={p.fast} onChange={e => p.speed(+e.target.value)} aria-label={L('Tempo der Flugzeit', 'Speed of the flight time')}>{[1, 2, 5, 10, 20].map(x => <option key={x} value={x}>{x}x</option>)}</select>
      <span className="clock"><b>T+{N(p.t, 1)} s</b>{now && <> {N(now.height, 1)} m, {N(now.speed, 1)} m/s</>}</span>
      <span className="quiet">{L('Schritt', 'Step')} {p.k} / {trial.ran.length}</span>
      {trial.cut && <span className="problem">{L('Zu viele Schritte, das Ende fehlt in der Aufzeichnung.', 'Too many steps, the end is missing in the record.')}</span>}
      <button className="flat" onClick={close}>{L('Schließen', 'Close')}</button>
    </div>
    <div ref={box} className="track" role="slider" tabIndex={0} aria-label={L('Flugzeit', 'Flight time')} aria-valuemin={0} aria-valuemax={Math.round(end)} aria-valuenow={Math.round(p.t)} aria-valuetext={`T+${N(p.t, 1)} s`} onKeyDown={key}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); seek(e) }} onPointerMove={e => { if (e.buttons) seek(e) }}>
      <svg width={w} height={h}>
        {names.map((n, i) => <g key={i}><line x1={n.x} x2={n.x} y1={head} y2={h} className="phase" />{n.show && <text x={n.x + 2} y={11}>{n.text}</text>}</g>)}
        <path className="area" d={`M${X(curve[0]?.time ?? 0)} ${Y(0)}${curve.map(c => `L${X(c.time).toFixed(1)} ${Y(c.height).toFixed(1)}`).join('')}L${X(curve.at(-1)?.time ?? 0)} ${Y(0)}Z`} />
        <text x={l + 4} y={head + 11} className="top">{N(top, 0)} m</text>
        {flows.map((f, i) => { const y = head + H + 6 + i * row
          return <g key={f.id}><text x={4} y={y + 10} className="no">{i + 1}</text><line x1={l} x2={w - r} y1={y + 6} y2={y + 6} className="lane" />
            {runs.filter(x => f.steps.includes(x.trigger)).map(x => { const b = blocks.get(x.trigger)
              return <rect key={x.run} x={X(x.time) - 2} y={y + 1} width={5} height={10} fill={b ? colorOf(moduleOf(b, scope)) : '#566065'} opacity={x.start < p.k ? 1 : 0.35} /> })}</g> })}
        <line x1={X(p.t)} x2={X(p.t)} y1={2} y2={h} className="head" />
      </svg>
    </div>
  </section>
}

const Yes = ({ ok }: { ok: boolean }) => <Mark kind={ok ? 'good' : 'bad'} />

/** Values a step or filter has looked at, in this moment. */
function Inputs({ seen, scope }: { seen: Seen[]; scope: Scope }) {
  const { L, N } = useLang()
  return <dl className="io">{seen.map(s => <div key={s.id}><dt>{scope.values.find(v => v.id === s.id)?.name ?? s.id}</dt><dd>{sayValue(s.id, s.value, scope, L, N)}</dd></div>)}</dl>
}
/** Every condition of a filter with the value it met. */
export function Why({ route, entry, scope }: { route: Route; entry: Ran; scope: Scope }) {
  const { L, N } = useLang(), list = verdicts(route.filter, entry.seen)
  if (route.else) return <p className="quiet">{L('Kein anderer Filter hat gestimmt, deshalb ging es hier weiter.', 'No other filter was true, so it continued here.')}</p>
  if (!route.filter) return <p className="quiet">{entry.passed ? L('Ohne Filter: Es geht immer weiter.', 'No filter: it always continues.') : L('Schon ein anderer Weg wurde genommen.', 'Another route was already taken.')}</p>
  return <>{list ? <ul className="why">{list.map((v, i) => { const x = scope.values.find(a => a.id === v.value); return <li key={i}><Yes ok={v.ok} /><span>{x?.name ?? v.value}</span><b>{sayValue(v.value, String(v.actual), scope, L, N)}</b><span>{v.op} {N(+v.than, (v.than.split('.')[1] ?? '').length)}</span></li> })}</ul>
    : <><code>{route.filter}</code><Inputs seen={entry.seen ?? []} scope={scope} /></>}
    {!entry.passed && list?.every(v => v.ok) && <p className="quiet">{L('Die Bedingung stimmt, aber der Router hat schon einen Weg davor genommen.', 'The condition is true, but the router has already taken an earlier route.')}</p>}</>
}

/** One step: run by run what started it, what it got and what it returned. */
export function StepRuns({ id, trial, blocks, scope, player }: Common & { id: string; player: Player }) {
  const { L, N } = useLang(), list: number[] = []
  trial.ran.forEach((r, i) => { if (r.step === id) list.push(i) })
  if (!list.length) return <section><h3>{L('Im Probelauf', 'In the trial flight')}</h3><p className="quiet">{L('Dieser Schritt ist nicht gelaufen.', 'This step did not run.')}</p></section>
  let n = list.findLastIndex(i => i < player.k); if (n < 0) n = 0
  const i = list[n], r = trial.ran[i], c = causeOf(trial.ran, i), cause = c >= 0 ? trial.ran[c] : null, from = cause && blocks.get(cause.step!), b = blocks.get(id)!
  const reads = b.type === 'phase' ? eventOrigin(b.phase, scope.rocket)?.reads ?? [] : null, seen = (r.seen ?? []).filter(s => !reads || reads.includes(s.id))
  return <section className="run-detail"><h3>{L('Im Probelauf', 'In the trial flight')}</h3>
    <Pager n={n} of={list.length} go={k => player.go(list[k] + 1)} />
    <dl className="io"><div><dt>{L('Wann', 'When')}</dt><dd>T+{N(r.time, 1)} s, {N(r.height, 1)} m</dd></div>
      <div><dt>{L('Ausgelöst von', 'Started by')}</dt><dd>{from ? <button className="flat" onClick={() => player.go(c + 1)}>{describe(from, scope, L, N).title}: {describe(from, scope, L, N).line}</button> : L('dem Flug selbst', 'the flight itself')}</dd></div></dl>
    {!!seen.length && <><h4>{L('Eingang', 'Input')}</h4><Inputs seen={seen} scope={scope} /></>}
    {r.value !== undefined && <><h4>{L('Ergebnis', 'Output')}</h4><p className="result">{sayValue(b.type === 'value' ? b.signal : undefined, r.value, scope, L, N)}</p></>}
  </section>
}
function Pager({ n, of, go }: { n: number; of: number; go: (k: number) => void }) {
  const { L } = useLang()
  return <div className="pager"><button className="icon" disabled={!n} onClick={() => go(n - 1)} aria-label={L('Vorheriges Mal', 'Previous time')}><Icon name="back" size={14} /></button>
    <span>{L(`${n + 1}. von ${of} Mal`, `Time ${n + 1} of ${of}`)}</span><button className="icon" disabled={n >= of - 1} onClick={() => go(n + 1)} aria-label={L('Nächstes Mal', 'Next time')}><Icon name="next" size={14} /></button></div>
}
/** One connection: which times it let through, and why not the others. */
export function RouteRuns({ id, trial, routes, scope, player }: Common & { id: string; player: Player }) {
  const { L, N } = useLang(), list: number[] = [], route = routes.get(id)!
  trial.ran.forEach((r, i) => { if (!r.step && r.from + '>' + r.to === id) list.push(i) })
  if (!list.length) return <section><h3>{L('Im Probelauf', 'In the trial flight')}</h3><p className="quiet">{route.else ? L('Immer hat ein anderer Weg gepasst.', 'Another route was always true.') : L('Bis hierher kam der Ablauf nicht.', 'The flow did not get here.')}</p></section>
  let n = list.findLastIndex(i => i < player.k); if (n < 0) n = 0
  const r = trial.ran[list[n]], ok = list.filter(i => trial.ran[i].passed).length
  return <section className="run-detail"><h3>{L('Im Probelauf', 'In the trial flight')}</h3><p>{L(`${ok} von ${list.length} Mal durchgelassen`, `Passed ${ok} of ${list.length} times`)}</p>
    <Pager n={n} of={list.length} go={k => player.go(list[k] + 1)} />
    <p className="verdict"><Yes ok={r.passed} /> T+{N(r.time, 1)} s, {N(r.height, 1)} m: {r.passed ? L('durchgelassen', 'passed') : L('hier war Schluss', 'stopped here')}</p>
    <Why route={route} entry={r} scope={scope} /></section>
}

/** Everything in the order it happened, one entry per run. The run at the playhead is open. */
export function Log({ trial, runs, blocks, routes, scope, player, flowNo }: Common & { runs: Run[]; player: Player; flowNo: (step: string) => number }) {
  const { L, N } = useLang(), run = trial.ran[player.k - 1]?.run, here = runs.findIndex(x => x.run === run), list = useRef<HTMLOListElement>(null)
  useEffect(() => { const l = list.current, e = l?.querySelector<HTMLElement>('[data-now]'); if (l && e) l.scrollTop = e.offsetTop - l.offsetTop - 40 }, [here, player.k])
  // Long flights: only what is near the playhead
  const from = Math.max(0, Math.min(here - 60, runs.length - 150)), part = runs.slice(from, from + 150)
  return <section className="flightlog"><h3>{L('Was der Reihe nach passiert ist', 'What happened, in order')}</h3>
    {!runs.length && <p className="quiet">{L('Kein Auslöser hat gestartet.', 'No trigger started.')}</p>}
    {from > 0 && <p className="quiet">{L(`${from} frühere`, `${from} earlier`)}</p>}
    <ol ref={list}>{part.map(x => { const b = blocks.get(x.trigger), d = b && describe(b, scope, L, N), open = x.run === run
      return <li key={x.run} className={open ? 'open' : x.start < player.k ? '' : 'later'} data-now={open ? '' : undefined}>
        <button onClick={() => player.go(x.start + 1)} aria-expanded={open}><time>T+{N(x.time, 1)}</time><i>{flowNo(x.trigger)}</i><span>{d?.line ?? x.trigger}</span></button>
        {open && <ul>{x.entries.map(i => <Line key={i} i={i} entries={x.entries} {...{ trial, blocks, routes, scope, player, start: x.time }} />)}</ul>}</li> })}</ol>
    {from + part.length < runs.length && <p className="quiet">{L(`${runs.length - from - part.length} weitere`, `${runs.length - from - part.length} more`)}</p>}
  </section>
}
function Line({ i, entries, trial, blocks, routes, scope, player, start }: Common & { i: number; entries: number[]; player: Player; start: number }) {
  const { L, N } = useLang(), r = trial.ran[i]
  const row = (body: ReactNode) => <li className={i === player.k - 1 ? 'now' : i < player.k ? '' : 'later'}><button onClick={() => player.go(i + 1)}>{body}{r.time - start >= 0.1 && <time>+{N(r.time - start, 1)} s</time>}</button></li>
  if (r.step) {
    const b = blocks.get(r.step); if (!b) return null
    const d = describe(b, scope, L, N), m = moduleOf(b, scope)
    return row(<><i style={{ background: colorOf(m) }}><Icon name={signOf(b.type, m)} size={13} /></i><span><b>{d.title}</b> {step(b.type)?.kind === 'trigger' ? L('hat ausgelöst', 'started') : b.type === 'message' && r.value !== undefined ? '' : d.line}{r.value !== undefined && step(b.type)?.kind !== 'trigger' && <em>{sayValue(undefined, r.value, scope, L, N)}</em>}</span></>)
  }
  const route = routes.get(r.from + '>' + r.to), to = blocks.get(r.to!)
  if (!route || !to) return null
  const held = r.passed && ['if', 'once', 'limit'].includes(to.type) && !entries.some(j => j > i && trial.ran[j].step === r.to)
  if (held) return row(<><Yes ok={false} /><span>{L(`„${describe(to, scope, L, N).title}“ hält hier an`, `"${describe(to, scope, L, N).title}" stops here`)}</span></>)
  if (!route.filter && !route.else) return null
  const list = verdicts(route.filter, r.seen)
  return row(<><Yes ok={r.passed} /><span>{route.else ? L('Sonst-Weg', 'Else route') : <>Filter {route.label || sayCondition(route.filter!, scope, L, N)}</>}{list && <em>{list.map(v => sayValue(v.value, String(v.actual), scope, L, N)).join(', ')}</em>}</span></>)
}

/** From the sensor over the calculated value to the rule: stands left of every trigger. */
export function chainOf(b: Block, scope: Scope): { origin: Origin; values: string[]; rule: string; own?: string } | null {
  const pick = (ids: string[]) => scope.values.filter(v => ids.includes(v.id))
  switch (b.type) {
    case 'phase': { const o = eventOrigin(b.phase, scope.rocket); return o ? { origin: o, values: o.reads ?? [], rule: '', own: o.own } : null }
    case 'value': { const v = pick([b.signal ?? ''])[0]; return v?.origin ? { origin: v.origin, values: [v.id], rule: `${v.id} ${b.op} ${b.value}` } : null }
    case 'when': { const v = pick(usedIn(b.expr ?? '', scope.values)); return v.length ? { origin: { from: [...new Set(v.flatMap(x => x.origin?.from ?? []))], rule: { de: '', en: '' } }, values: v.map(x => x.id), rule: b.expr ?? '' } : null }
    case 'timer': return { origin: { from: ['clock'], rule: { de: 'Von der Zündung bis zum Aufsetzen.', en: 'From ignition to touchdown.' } }, values: [], rule: '' }
  }
  return null
}
export function Chain({ block, scope, entry }: { block: Block; scope: Scope; entry?: Ran }) {
  const { L, N } = useLang(), c = chainOf(block, scope)
  if (!c) return null
  const rule = c.rule ? sayCondition(c.rule, scope, L, N) + (block.type === 'when' && block.value ? L(`, ${N(block.value, 1)} s lang`, ` for ${N(block.value, 1)} s`) : '') : L(c.origin.rule)
  return <div className="chain">
    <div><small>{c.origin.from.every(f => f === 'program' || f === 'clock') ? L('Quelle', 'Source') : L('Misst', 'Measures')}</small><p>{c.origin.from.map(f => <span key={f} title={L(sensor(f).where)}>{f === 'clock' ? L('Uhr im Flugregler', 'Clock in the flight controller') : L(sensor(f).name)}</span>)}</p></div>
    {!!c.values.length && <div><small>{L('Ergibt', 'Gives')}</small><p>{c.values.map(id => { const v = scope.values.find(x => x.id === id), s = entry?.seen?.find(x => x.id === id); return <b key={id}>{v?.name ?? id}{s && <em>{sayValue(id, s.value, scope, L, N)}</em>}</b> })}</p></div>}
    <div><small>{L('Regel', 'Rule')}</small><p>{rule}</p></div>
  </div>
}
