// SPDX-License-Identifier: GPL-3.0-or-later
// The ground station: one page of windows that everybody arranges for themselves.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { get, type Info, type Layout, type Pane, type Plan, type Project, type Text } from '../api'
import { useLang } from '../lang'
import { useLive } from '../live'
import { freeId, parse } from '../project'
import { Dialog, who } from '../Projects'
import { clock } from '../TimeChart'
import { Mark } from '../ui'
import { Calibrate, CheckPane, Settings } from './bench'
import { StationContext, useValues, type Recorded, type Station as Data } from './data'
import { FlightsDialog } from './Flights'
import { clean, COLUMNS, isReady, LEAST, place, READY, settle, type PaneType } from './layout'
import { Quality } from './Quality'
import { resolve } from './quantities'
import { MapPane } from './MapPane'
import { Motors } from './Motors'
import { ConnectReal, RealRocket } from './Real'
import { All, CurvesPane, Events, Numbers, Picker, ViewPane, type PaneProps } from './panes'

const T = (de: string, en: string): Text => ({ de, en }), ROW = 38, GAP = 10
const KINDS: Record<PaneType, { name: Text; about: Text; show: (p: PaneProps) => ReactNode; w: number; h: number; most?: number; ids?: string[] }> = {
  numbers: { name: T('Zahlen', 'Numbers'), about: T('Ausgewählte Werte, groß', 'Chosen values, large'), show: p => <Numbers {...p} />, w: 3, h: 6, most: 12, ids: ['height', 'climb', 'volts'] },
  curves: { name: T('Kurven', 'Curves'), about: T('Ausgewählte Werte über die Zeit', 'Chosen values over time'), show: p => <CurvesPane {...p} />, w: 6, h: 6, most: 8, ids: ['height'] },
  map: { name: T('Karte', 'Map'), about: T('Flugspur von oben und letzte Position', 'Flight path from above and last position'), show: () => <MapPane />, w: 5, h: 10 },
  view: { name: T('3D-Ansicht', '3D view'), about: T('Die Rakete in ihrer Lage', 'The rocket in its attitude'), show: () => <ViewPane />, w: 5, h: 10 },
  events: { name: T('Ereignisse', 'Events'), about: T('Flugphasen und Meldungen', 'Flight phases and messages'), show: () => <Events />, w: 4, h: 8 },
  check: { name: T('Zustand', 'Health'), about: T('Sensoren, GPS, Akku, Selbsttest', 'Sensors, GPS, battery, self-test'), show: () => <CheckPane />, w: 4, h: 11 },
  all: { name: T('Alle Werte', 'All values'), about: T('Alles, was die Rakete sendet', 'Everything the rocket sends'), show: p => <All {...p} />, w: 5, h: 12 },
  settings: { name: T('Einstellungen', 'Settings'), about: T('Einstellungen des Flugreglers lesen, ändern, vergleichen', 'Read, change and compare the settings of the flight controller'), show: p => <Settings {...p} />, w: 12, h: 13 },
  calibrate: { name: T('Kalibrieren', 'Calibration'), about: T('Sensoren des Flugreglers einmessen', 'Calibrate the sensors of the flight controller'), show: () => <Calibrate />, w: 4, h: 13 },
  motors: { name: T('Motoren prüfen', 'Motor check'), about: T('Jeden Motor kurz drehen, ohne Propeller', 'Turn each motor for a moment, without propellers'), show: () => <Motors />, w: 4, h: 14 },
}

/** Own arrangements stay in this browser. One with the id of a ready-made or shared one is a changed copy of it. */
type Mine = { current: string; own: Layout[] }
const read = (key: string): Mine => { try { const d = JSON.parse(localStorage.getItem(key) ?? ''); return { current: String(d.current ?? ''), own: (d.own ?? []).map(clean).filter(Boolean) } } catch { return { current: '', own: [] } } }

export function Station({ project, id, change, info, plan }: { project: Project; id: string; change: (p: Partial<Project>) => void; info: Info; plan: Plan | null }) {
  const { L } = useLang(), key = 'hoplab-station-' + id
  const [mine, setMine] = useState<Mine>(() => read(key)), [flight, setFlight] = useState(''), [recorded, setRecorded] = useState<Recorded | null>(null), [at, setAt] = useState(0), [playing, setPlaying] = useState(0)
  const [dialog, setDialog] = useState<'' | 'connect' | 'flights' | 'add' | 'share' | `pick ${string}`>(''), [error, setError] = useState(''), [cursor, setCursor] = useState<number | null>(null), [name, setName] = useState('')
  const status = useLive(l => l.status), liveEvents = useLive(l => l.events), flown = useLive(l => l.flown), people = useLive(l => l.space?.people)
  useEffect(() => { setMine(read(key)); setFlight('') }, [key])
  const keep = (m: Mine) => { setMine(m); try { localStorage.setItem(key, JSON.stringify(m)) } catch { /* private mode */ } }

  // Arrangements
  const team = useMemo(() => (project.station ?? []).map(clean).filter(l => !!l), [project.station])
  const base = (i: string): Layout | undefined => team.find(l => l.id === i) ?? (isReady(i) ? { id: i, name: L(READY.find(r => r.id === i)!.name), panes: READY.find(r => r.id === i)!.panes } : undefined)
  const fits = READY.filter(r => r.id !== 'engine' || project.rocket.engine)
  const tabs = [...fits.map(r => ({ id: r.id, name: L(r.name), team: false })), ...team.map(l => ({ id: l.id, name: l.name, team: true })), ...mine.own.filter(o => !isReady(o.id) && !team.some(l => l.id === o.id)).map(o => ({ id: o.id, name: o.name, team: false }))]
  const current = tabs.some(t => t.id === mine.current) ? mine.current : 'overview', own = mine.own.find(o => o.id === current), layout = own ?? base(current)!, shared = team.some(l => l.id === current)
  const put = (panes: Pane[]) => keep({ current, own: [...mine.own.filter(o => o.id !== current), { ...layout, panes }] })
  const without = (i: string) => mine.own.filter(o => o.id !== i)
  const share = (as: string) => {
    const next: Layout = { id: shared ? current : freeId('team', [...team.map(l => l.id), ...mine.own.map(l => l.id)]), name: as, by: who() || undefined, panes: layout.panes }
    change({ station: [...team.filter(l => l.id !== next.id), next] }); keep({ current: next.id, own: without(current) }); setDialog('')
  }
  const fresh = () => { const i = freeId('own', [...mine.own, ...team].map(l => l.id)); keep({ current: i, own: [...mine.own, { id: i, name: L('Meine Anordnung', 'My arrangement') + ' ' + i.slice(3), panes: [] }] }); setDialog('add') }
  const remove = () => {
    if (shared) { if (!confirm(L(`„${layout.name}“ für das ganze Team entfernen?`, `Remove "${layout.name}" for the whole team?`))) return; change({ station: team.filter(l => l.id !== current) }) }
    keep({ current: 'overview', own: without(current) })
  }

  // The flight: the one on the pad, or a recorded one
  const stage = status?.stage, ended = stage === 'finished' || stage === 'failed', running = !!status && !ended, shown = flight || status?.flight || '', live = !flight && running
  const [again, setAgain] = useState(0)
  useEffect(() => {
    if (!shown || live) { setRecorded(null); return }
    let alive = true, timer = 0
    setError('')
    get<Recorded>('flights/' + shown).then(r => {
      if (!alive) return
      if (r.project) try { r.project = parse(JSON.stringify(r.project)) } catch { r.project = null }
      setRecorded(r); setAt(flight ? 0 : r.seconds); setPlaying(0)
    }).catch(e => { if (!alive) return; if (again < 3) timer = window.setTimeout(() => setAgain(a => a + 1), 700); else { setError(e.message); setRecorded(null) } })
    return () => { alive = false; clearTimeout(timer) }
  }, [shown, live, again])
  useEffect(() => { setAgain(0) }, [shown, live])
  useEffect(() => {
    if (!playing || !recorded) return
    let last = performance.now(), n = 0
    const tick = (t: number) => { const d = ((t - last) / 1000) * playing; last = t; setAt(a => Math.min(recorded.seconds, a + d)); n = requestAnimationFrame(tick) }
    n = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(n)
  }, [playing, recorded])
  useEffect(() => { if (playing && recorded && at >= recorded.seconds) setPlaying(0) }, [playing, at, recorded])
  const here = !live && recorded?.meta.id === shown ? recorded : null, moment = live ? null : at
  const values = useValues(shown, live, live ? null : Math.round(at * 10) / 10)
  const boss = people?.find(p => p.control)
  const data: Data = {
    id: shown, live, real: live ? status!.kind === 'real' : here ? here.meta.kind !== 'sim' : false, now: values.now, at: moment, setAt: t => { setPlaying(0); setAt(t) }, seconds: here?.seconds ?? 0, values: values.values,
    events: live ? liveEvents : here?.events ?? [], channels: live ? status!.channels : plan?.program.channels ?? [], recorded: here, origin: live ? status!.state.origin ?? null : here?.origin ?? null, state: live ? status!.state : null,
    project: live ? flown ?? project : here?.project ?? project, info, plan, mine: !boss || boss.you,
  }

  // Windows
  const area = useRef<HTMLDivElement>(null), [width, setWidth] = useState(1200), [drag, setDrag] = useState<{ id: string; panes: Pane[]; x: number; y: number; w: number; h: number } | null>(null)
  useEffect(() => { const o = new ResizeObserver(() => setWidth(area.current?.clientWidth || 1200)); o.observe(area.current!); return () => o.disconnect() }, [])
  const narrow = width < 760, unit = (width + GAP) / COLUMNS, panes = drag?.panes ?? layout.panes
  const grab = (e: React.PointerEvent, p: Pane, size: boolean) => {
    if (narrow || e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    const from = { x: e.clientX, y: e.clientY }, el = e.currentTarget as HTMLElement, start = layout.panes
    let last = start
    el.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => {
      const dx = m.clientX - from.x, dy = m.clientY - from.y, cx = Math.round(dx / unit), cy = Math.round(dy / ROW)
      last = settle(start.map(o => (o.id !== p.id ? o : size ? { ...o, w: Math.min(COLUMNS - o.x, o.w + cx), h: o.h + cy } : { ...o, x: o.x + cx, y: Math.max(0, o.y + cy) })), p.id)
      setDrag({ id: p.id, panes: last, x: size ? 0 : dx, y: size ? 0 : dy, w: size ? dx : 0, h: size ? dy : 0 })
    }
    const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', stop); setDrag(null); if (last !== start) put(last) }
    const stop = () => { last = start; end() }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', stop)
  }
  // The same with the arrow keys: move, with Shift change the size
  const nudge = (e: React.KeyboardEvent, p: Pane) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!d || e.target !== e.currentTarget) return
    e.preventDefault()
    put(settle(layout.panes.map(o => {
      if (o.id !== p.id) return o
      if (e.shiftKey) return { ...o, w: Math.min(COLUMNS - o.x, o.w + d[0]), h: o.h + d[1] }
      const below = layout.panes.filter(q => q.id !== o.id && q.x < o.x + o.w && o.x < q.x + q.w && (d[1] > 0 ? q.y >= o.y + o.h : q.y < o.y)), step = d[1] && below.length ? (d[1] > 0 ? Math.ceil(Math.min(...below.map(q => q.y + q.h / 2))) - o.y : Math.max(...below.map(q => q.y)) - o.y) : d[1]
      return { ...o, x: o.x + d[0], y: Math.max(0, o.y + step) }
    }), p.id))
  }
  const edit = (i: string, q: Partial<Pane>) => put(layout.panes.map(p => (p.id === i ? { ...p, ...q } : p)))
  const add = (t: PaneType) => { const k = KINDS[t]; put(place(layout.panes, { id: freeId('w', layout.panes.map(p => p.id)), type: t, x: 0, y: 0, w: Math.max(k.w, LEAST[t][0]), h: k.h, ...(k.ids && { ids: k.ids }) })); setDialog('') }
  const rows = Math.max(6, ...panes.map(p => p.y + p.h)), ordered = narrow ? [...panes].sort((a, b) => a.y - b.y || a.x - b.x) : panes
  const once = (t: string) => t === 'view' && layout.panes.some(p => p.type === t)
  const title = live ? (data.real ? L('Echte Rakete, live', 'Real rocket, live') : L('Simulierte Rakete, live', 'Simulated rocket, live')) : here ? `${here.meta.name || L('Ohne Namen', 'No name')}, ${new Date(here.meta.started).toLocaleString(document.documentElement.lang, { dateStyle: 'short', timeStyle: 'short' })}` : L('Kein Flug', 'No flight')
  const picking = dialog.startsWith('pick ') ? layout.panes.find(p => p.id === dialog.slice(5)) : undefined

  return <StationContext.Provider value={data}><div className="station">
    <div className="station-bar">
      <div className="tabs" role="group" aria-label={L('Anordnungen', 'Arrangements')}>{tabs.map(t => <button key={t.id} aria-pressed={t.id === current} onClick={() => keep({ ...mine, current: t.id })}>{t.name}{t.team && <small>{L('Team', 'team')}</small>}{mine.own.some(o => o.id === t.id) && base(t.id) && <i title={L('von dir angepasst', 'changed by you')}>*</i>}</button>)}
        <button onClick={fresh} aria-label={L('Neue Anordnung', 'New arrangement')} title={L('Neue Anordnung', 'New arrangement')}>+</button></div>
      <div className="tools"><button onClick={() => setDialog('add')}>{L('Fenster hinzufügen', 'Add a window')}</button>
        {own && base(current) && <button onClick={() => keep({ current, own: without(current) })} title={L('Deine Änderungen an dieser Anordnung verwerfen', 'Discard your changes to this arrangement')}>{L('Zurücksetzen', 'Reset')}</button>}
        {own && <button onClick={() => { setName(shared || !isReady(current) ? layout.name : ''); setDialog('share') }}>{L('Ans Team geben', 'Share with the team')}</button>}
        {!isReady(current) && <button onClick={remove}>{L('Entfernen', 'Remove')}</button>}</div>
    </div>
    <div className="station-flight"><Quality /><b>{title}</b>
      {live && status!.recorded ? <span className="problem">{L('Wird nicht aufgezeichnet: ', 'Not being recorded: ')}{status!.recorded}</span> : live && <small>{L('wird aufgezeichnet', 'being recorded')} {clock(values.now, 999)}</small>}
      {here && <><button onClick={() => { if (playing) setPlaying(0); else { if (at >= here.seconds) setAt(0); setPlaying(1) } }}>{playing ? L('Pause', 'Pause') : L('Abspielen', 'Play')}</button>
        {playing > 0 && <select aria-label={L('Tempo', 'Speed')} value={playing} onChange={e => setPlaying(+e.target.value)}>{[0.25, 0.5, 1, 2, 5, 20].map(v => <option key={v} value={v}>{v.toLocaleString(document.documentElement.lang)}x</option>)}</select>}
        <input type="range" id="station-time" aria-label={L('Zeitpunkt', 'Time')} min={0} max={here.seconds} step={0.05} value={at} onChange={e => { setPlaying(0); setAt(+e.target.value) }} /><small className="time">{clock(at, here.seconds)} / {clock(here.seconds, here.seconds)}</small></>}
      <span className="gap" />{status?.kind !== 'real' && <button className="primary" id="connect-real" onClick={() => setDialog('connect')}>{L('Echte Rakete verbinden', 'Connect a real rocket')}</button>}{flight && running && <button onClick={() => setFlight('')}>{L('Zurück zu live', 'Back to live')}</button>}<button onClick={() => setDialog('flights')}>{L('Aufgezeichnete Flüge', 'Recorded flights')}</button></div>
    {error && <p className="problem" role="alert">{error}</p>}
    {!shown && <p className="ok-line"><Mark kind="info" /><span>{L('Verbinde eine echte Rakete, öffne einen aufgezeichneten Flug oder starte einen ', 'Connect a real rocket, open a recorded flight or start a ')}<a href="#test">{L('Testflug', 'test flight')}</a>.</span></p>}
    <div className="station-main"><RealRocket info={info} />
    <div className={'panes' + (drag ? ' dragging' : '') + (narrow ? ' narrow' : '')} ref={area} style={narrow ? undefined : { height: rows * ROW }}>
      {ordered.map(p => { const k = KINDS[p.type as PaneType], held = drag?.id === p.id, h = p.h * ROW - GAP, from = held ? layout.panes.find(o => o.id === p.id)! : p
        const style = narrow ? { height: Math.max(h, 220) } : { left: from.x * unit + (held ? drag.x : 0), top: from.y * ROW + (held ? drag.y : 0), width: from.w * unit - GAP + (held ? drag.w : 0), height: from.h * ROW - GAP + (held ? drag.h : 0) }
        const what = p.type === 'curves' && p.ids?.length ? p.ids.map(i => L(resolve(i, data.values, data.channels).name)).join(', ') : L(k.name)
        return <section key={p.id} className={'pane' + (held ? ' held' : '')} style={style} aria-label={L(k.name)}>
          <header tabIndex={narrow ? undefined : 0} onPointerDown={e => grab(e, p, false)} onKeyDown={e => nudge(e, p)} title={narrow ? undefined : L('Ziehen verschiebt das Fenster. Tastatur: Pfeiltasten, mit Umschalt die Größe.', 'Drag to move the window. Keyboard: arrow keys, with Shift the size.')}><h2>{what}</h2>
            {k.most && <button onClick={() => setDialog(`pick ${p.id}`)}>{L('Werte', 'Values')}</button>}<button className="icon" onClick={() => put(settle(layout.panes.filter(o => o.id !== p.id)))} aria-label={L('Fenster schließen', 'Close window') + ': ' + L(k.name)}>×</button></header>
          <div className="pane-body">{k.show({ pane: p, change: q => edit(p.id, q), height: (narrow ? Math.max(h, 220) : h) - 42, cursor, setCursor })}</div>
          {!narrow && <span className="corner" onPointerDown={e => grab(e, p, true)} aria-hidden="true" />}</section> })}
      {drag && (() => { const p = drag.panes.find(o => o.id === drag.id)!; return <div className="ghost" style={{ left: p.x * unit, top: p.y * ROW, width: p.w * unit - GAP, height: p.h * ROW - GAP }} /> })()}
      {!layout.panes.length && <p className="pane-empty">{L('Hier ist noch kein Fenster.', 'There is no window here yet.')} <button className="go" onClick={() => setDialog('add')}>{L('Fenster hinzufügen', 'Add a window')}</button></p>}
    </div>
    </div>
    {dialog === 'connect' && <Dialog title={L('Echte Rakete verbinden', 'Connect a real rocket')} close={() => setDialog('')}><ConnectReal info={info} done={() => setDialog('')} /></Dialog>}
    {dialog === 'flights' && <FlightsDialog project={id} current={shown} open={i => { setFlight(i === status?.flight ? '' : i); setDialog('') }} close={() => setDialog('')} />}
    {dialog === 'add' && <Dialog title={L('Fenster hinzufügen', 'Add a window')} close={() => setDialog('')}><ul className="projects">{(Object.keys(KINDS) as PaneType[]).map(t => <li key={t}><button className="pick" disabled={once(t) || layout.panes.length >= 24} onClick={() => add(t)}><b>{L(KINDS[t].name)}</b><small>{once(t) ? L('schon da', 'already there') : L(KINDS[t].about)}</small></button></li>)}</ul></Dialog>}
    {dialog === 'share' && <Dialog title={L('Ans Team geben', 'Share with the team')} close={() => setDialog('')}><form onSubmit={e => { e.preventDefault(); if (name.trim()) share(name.trim()) }}><p>{shared ? L('Alle in diesem Projekt bekommen deine geänderte Fassung.', 'Everybody in this project gets your changed version.') : L('Alle in diesem Projekt können diese Anordnung dann auswählen. Wer sie ändert, ändert nur die eigene Kopie.', 'Everybody in this project can then choose this arrangement. Whoever changes it only changes their own copy.')}</p>
      <label className="field">{L('Name, zum Beispiel Startleitung', 'Name, for example launch director')}<input value={name} maxLength={40} autoFocus onChange={e => setName(e.target.value)} /></label><button className="go" disabled={!name.trim()}>{L('Teilen', 'Share')}</button></form></Dialog>}
    {picking && <Dialog title={L('Werte wählen', 'Choose values')} close={() => setDialog('')} wide><Picker ids={picking.ids ?? []} most={KINDS[picking.type as PaneType].most ?? 8} change={ids => edit(picking.id, { ids })} /></Dialog>}
  </div></StationContext.Provider>
}
