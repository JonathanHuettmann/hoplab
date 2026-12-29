// SPDX-License-Identifier: GPL-3.0-or-later
// What can be shown in the windows of the ground station.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FlightEvent, Pane } from '../api'
import { phaseName, useLang } from '../lang'
import { liveTime, now as live } from '../live'
import { sampleAt } from '../playhead'
import { HIGH, kitOf, variant, partOf } from '../project'
import { sayEvent, sayWhy, worthSaying } from '../say'
import type { RocketScene } from '../scene'
import { clock } from '../TimeChart'
import { View } from '../View'
import { useCurves, useStation, useTrack } from './data'
import { follow, glide } from './feed'
import { Plot, type Series } from './Plot'
import { convert, QUANTITIES, resolve, type Resolved } from './quantities'

export type PaneProps = { pane: Pane; change: (p: Partial<Pane>) => void; height: number; cursor: number | null; setCursor: (t: number | null) => void }

const SPINNING = ['SPOOL', 'BOOST', 'GAP', 'BOOST2', 'COAST', 'FALL', 'BRAKE', 'LAND', 'HOLD', 'BLIND', 'UNFOLD', 'FLIP', 'HOVER']

/** Big numbers. */
export function Numbers({ pane }: PaneProps) {
  const s = useStation(), { L, N } = useLang(), ids = pane.ids ?? []
  if (!ids.length) return <Choose />
  return <dl className="numbers">{ids.map(id => {
    const r = resolve(id, s.values, s.channels), v = s.values.get(r.key), old = !!v && s.live && v.age > 3
    return <div key={id} className={old ? 'old' : ''} title={old ? L(`Letzter Wert vor ${N(v.age)} s`, `Last value ${N(v.age)} s ago`) : r.key}><dt>{L(r.name)}</dt><dd>{s.live && v ? <Gliding key={r.key} r={r} /> : v ? N(convert(r, v.value), r.digits) : '-'}<small>{r.unit}</small></dd></div>
  })}</dl>
}
/** A live number. It moves with the picture and not with React, so many of them cost little. */
function Gliding({ r }: { r: Resolved }) {
  const s = useStation(), { N } = useLang(), box = useRef<HTMLSpanElement>(null), latest = useRef(s.values.get(r.key)?.value), say = useRef(N)
  latest.current = s.values.get(r.key)?.value; say.current = N
  // Counts and raw whole numbers, which may be codes, do not glide: there is nothing between 13 and 14 satellites
  const even = r.id !== 'sats' && !(r.raw && Number.isInteger(latest.current ?? 0))
  useEffect(() => {
    let shown = NaN, last = 0, drawn = 0
    return follow(s.id, [r.key], t => {
      const now = performance.now(), v = glide(r.key, t, even) ?? latest.current
      if (v === undefined || !box.current) return
      const x = convert(r, v), k = 1 - Math.exp((last - now) / 90)
      last = now
      // Radio delivers in small bursts, a short easing hides them
      shown = even && Math.abs(x - shown) < (r.unit === '°' ? 180 : Infinity) ? shown + (x - shown) * k : x
      if (now - drawn > 60) { drawn = now; const text = say.current(shown, r.digits); if (box.current.textContent !== text) box.current.textContent = text }
    })
  }, [s.id, r.key, r.id, r.factor, r.digits, even]) // eslint-disable-line
  return <span ref={box} />
}
const Choose = () => { const { L } = useLang(); return <p className="pane-empty">{L('Wähle oben im Fenster unter „Werte“, was hier stehen soll.', 'Choose what to show under "Values" at the top of this window.')}</p> }

/** Curves. Values with different units get charts of their own, with one scale each. */
export function CurvesPane({ pane, change, height, cursor, setCursor }: PaneProps) {
  const s = useStation(), { L } = useLang(), ids = pane.ids ?? [], span = pane.span ?? 60
  const [section, setSection] = useState<[number, number] | null>(null)
  useEffect(() => { setSection(null) }, [s.id])
  const { list, data } = useCurves(ids, span, s.live ? null : section, 700)
  const groups = useMemo(() => {
    const out: { unit: string; series: Series[] }[] = []
    for (const r of list) {
      const x: Series = { id: r.id, name: L(r.name), digits: r.digits, even: r.id !== 'sats' && !r.raw, points: (data?.curves[r.key] ?? []).map(p => [p[0], convert(r, p[1])]) }
      const g = out.find(g => g.unit === r.unit && g.series.length < 5 && !(r.raw && !r.unit))
      if (g) g.series.push(x); else out.push({ unit: r.unit, series: [x] })
    }
    return out
  }, [data, ids.join('|'), L]) // eslint-disable-line
  if (!ids.length) return <Choose />
  if (!s.id) return <p className="pane-empty">{L('Noch keine Daten.', 'No data yet.')}</p>
  const head = s.live ? data?.clock?.now() || data?.to || 1 : 0 // live windows of time run with the clock, see Plot
  const from = s.live ? (span ? head - span : 0) : section?.[0] ?? 0, to = s.live ? Math.max(head, from + 1) : section?.[1] ?? s.seconds
  const marks = s.events.filter(e => e.kind === 'phase').map(e => ({ t: e.at ?? e.time, text: L(phaseName(e.text, variant(s.project.rocket))) }))
  const each = Math.max(100, (height - 34) / groups.length)
  return <div className="curves-pane">
    <div className="plots">{groups.map((g, i) => <Plot key={i} {...{ from, to, marks }} clock={s.live ? data?.clock : undefined} unit={g.unit} series={g.series} height={each} cursor={cursor ?? s.at} onCursor={setCursor} onTime={s.live ? undefined : s.setAt} onPick={s.live ? undefined : (a, b) => setSection([a, b])} />)}</div>
    <div className="plot-foot">{s.live ? <select aria-label={L('Zeitraum', 'Time span')} value={span} onChange={e => change({ span: +e.target.value })}>
      {[[10, '10 s'], [30, '30 s'], [60, L('1 Minute', '1 minute')], [300, L('5 Minuten', '5 minutes')], [0, L('Ganzer Flug', 'Whole flight')]].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
      : section ? <button onClick={() => setSection(null)}>{L('Ganzer Flug', 'Whole flight')}</button> : <small>{L('Klicken springt zum Zeitpunkt, Ziehen vergrößert', 'Click to jump to a moment, drag to enlarge')}</small>}
      {data && ids.every(i => !data.curves[resolve(i, s.values, s.channels).key]?.length) && <small>{L('Dafür kommen keine Daten an.', 'No data arrives for this.')}</small>}</div>
  </div>
}

/** The rocket in 3D. */
export function ViewPane() {
  const s = useStation(), track = useTrack(), scene = useRef<RocketScene>(null), kind = s.real ? '' : variant(s.project.rocket), high = kind === HIGH, kit = kitOf(s.info.parts, s.project.rocket)
  const mods = useMemo(() => s.project.payload.map(p => partOf(s.info.parts, p)).filter(m => !!m), [s.project.payload, s.info])
  const show = (p: ReturnType<typeof sampleAt>, jump = false) => {
    if (!p || !scene.current) return
    scene.current.setPose({ ...p, height: Math.max(0, p.height) }, jump)
    scene.current.setEffects({ flame: p.phase === 'BOOST' || p.phase === 'BOOST2', chute: p.phase === 'EMERGENCY', spin: SPINNING.includes(p.phase) && (!high || (p.engine?.arms ?? 0) >= 1) ? 45 : 0, engine: p.engine })
    if (p.engine) { scene.current.setLegs(p.engine.legs, true); scene.current.setArms(p.engine.arms ?? 0, true); scene.current.setSatellite(p.engine.satellite) }
  }
  useEffect(() => {
    if (!s.live) return
    let drawn = 0, id = 0
    const tick = (t: number) => {
      const at = liveTime(), l = live().track
      if (at !== null) { show(sampleAt(l, at)); if (t - drawn > 150) { drawn = t; scene.current?.setTrail(l.filter((p, i) => p.t <= at && i % 3 === 0)) } }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [s.live, s.id]) // eslint-disable-line
  useEffect(() => { if (!s.live && s.at !== null) { show(sampleAt(track, s.at)); scene.current?.setTrail(track.filter((p, i) => p.t <= s.at! && i % 3 === 0)) } }, [s.live, s.at, track]) // eslint-disable-line
  const folded = !!s.project.rocket.engine || high
  return <div className="view-pane"><View project={s.project} info={s.info} flying scene={scene} legs={folded && !s.recorded ? 0 : 1} arms={high && !s.recorded ? 0 : 1} look={{ config: { ...s.project.rocket, engine: s.real ? undefined : s.project.rocket.engine, airframe: high ? HIGH : undefined }, kit, modules: mods, cutaway: false }} /></div>
}

export function useSay() {
  const { L } = useLang(), s = useStation(), kind = variant(s.project.rocket)
  return (e: FlightEvent) => sayEvent(e, s.project, s.info, kind, L)
}

export function Events() {
  const s = useStation(), { L, N } = useLang(), say = useSay(), box = useRef<HTMLOListElement>(null), list = s.events.filter(e => worthSaying(e, !!s.project.rocket.engine)).slice(-400), seconds = s.seconds || s.now
  const t = (e: FlightEvent) => e.at ?? e.time
  useEffect(() => { if (s.live) box.current?.scrollTo({ top: box.current.scrollHeight }) }, [list.length, s.live])
  return <ol className="log events-pane" ref={box}>{list.map((e, i) => <li key={i} className={e.kind + (s.at !== null && t(e) > s.at ? ' later' : '')} title={sayWhy(e, s.project.rocket, L)}>
    {s.live ? <time>{clock(t(e), seconds)}</time> : <button className="time" onClick={() => s.setAt(t(e))}>{clock(t(e), seconds)}</button>}<span>{say(e)}{e.kind === 'phase' && e.height > 1 && <small> {N(e.height)} m</small>}</span></li>)}
    {!list.length && <li className="quiet">{L('Noch keine.', 'None yet.')}</li>}</ol>
}

/** Everything the rocket sends, under the names of the flight controller. */
export function All({ height }: PaneProps) {
  const s = useStation(), { L, N } = useLang(), [find, setFind] = useState('')
  const words = find.toLowerCase().split(/\s+/).filter(Boolean), list = [...s.values.values()].filter(v => words.every(w => v.key.toLowerCase().includes(w)))
  const show = (v: number, text?: string) => text ?? (Number.isInteger(v) ? String(v) : Math.abs(v) >= 1000 ? N(v, 1) : Math.abs(v) >= 1 ? N(v, 3) : N(v, 5))
  return <div className="table-pane"><input type="search" aria-label={L('Wert suchen', 'Find a value')} placeholder={L('Suchen, zum Beispiel ATTITUDE oder BAT', 'Find, for example ATTITUDE or BAT')} value={find} onChange={e => setFind(e.target.value)} />
    <div className="table" style={{ maxHeight: height - 44 }}><table><thead><tr><th>{L('Name', 'Name')}</th><th>{L('Wert', 'Value')}</th><th>{s.live ? L('pro s', 'per s') : L('Einheit', 'Unit')}</th></tr></thead>
      <tbody>{list.slice(0, 600).map(v => <tr key={v.key} className={s.live && v.age > 3 ? 'old' : ''}><td>{v.key}</td><td>{show(v.value, v.text)}</td><td>{s.live ? (v.rate >= 0.1 ? N(v.rate, v.rate < 10 ? 1 : 0) : '-') : v.unit}</td></tr>)}</tbody></table>
      {!list.length && <p className="quiet">{s.values.size ? L('Nichts gefunden.', 'Nothing found.') : L('Noch keine Daten.', 'No data yet.')}</p>}</div></div>
}

/** Dialog to pick values: the common ones by group, all others by name. */
export function Picker({ ids, most, change }: { ids: string[]; most: number; change: (ids: string[]) => void }) {
  const s = useStation(), { L, N } = useLang(), [find, setFind] = useState(''), full = ids.length >= most
  const groups = [...new Set(QUANTITIES.map(q => q.group))], word = find.trim().toLowerCase(), raw = word.length > 1 ? [...s.values.keys()].filter(k => k.toLowerCase().includes(word)).slice(0, 60) : []
  const known = QUANTITIES.filter(q => !word || L(q.name).toLowerCase().includes(word) || q.id.includes(word))
  const toggle = (id: string) => change(ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id])
  const box = (id: string, name: string, there: boolean) => <label key={id} className={there ? '' : 'missing'} title={there ? undefined : L('Kommt in diesem Flug nicht vor', 'Not in this flight')}><input type="checkbox" checked={ids.includes(id)} disabled={full && !ids.includes(id)} onChange={() => toggle(id)} />{name}</label>
  const others = [...ids.filter(i => !QUANTITIES.some(q => q.id === i))]
  return <div className="picker"><input type="search" autoFocus aria-label={L('Wert suchen', 'Find a value')} placeholder={L('Suchen', 'Find')} value={find} onChange={e => setFind(e.target.value)} />
    <p className="quiet">{L(`${N(ids.length)} von höchstens ${most} gewählt.`, `${N(ids.length)} of at most ${most} chosen.`)}</p>
    {s.channels.length > 0 && !word && <fieldset><legend>{L('Nutzlast', 'Payload')}</legend>{s.channels.map(c => box(`NAMED_VALUE_FLOAT ${c.name}.value`, L(c.label), true))}</fieldset>}
    {groups.map(g => { const list = known.filter(q => q.group === g); return list.length > 0 && <fieldset key={g.en}><legend>{L(g)}</legend>{list.map(q => box(q.id, L(q.name), !s.values.size || s.values.has(resolve(q.id, s.values).key)))}</fieldset> })}
    {others.length > 0 && !word && <fieldset><legend>{L('Weitere', 'Others')}</legend>{others.map(i => box(i, i, true))}</fieldset>}
    {word ? raw.length > 0 && <fieldset className="wide"><legend>{L('Namen des Flugreglers', 'Names of the flight controller')}</legend>{raw.map(k => box(k, k, true))}</fieldset> : <p className="quiet">{L(`Über die Suche findest du alle ${N(s.values.size)} Werte dieses Flugs.`, `Search to find all ${N(s.values.size)} values of this flight.`)}</p>}</div>
}
