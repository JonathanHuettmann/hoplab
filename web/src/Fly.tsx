// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useMemo, useRef, useState } from 'react'
import { get, post, type FlightEvent, type Info, type Plan, type Project, type Sample } from './api'
import { OUTCOMES, PHASES, useLang } from './lang'
import { now, useLive } from './live'
import type { RocketScene } from './scene'
import { Chart, Issues, Mark, Slider } from './ui'
import { View } from './View'

const LIVE = ['SPOOL', 'BOOST', 'COAST', 'FALL', 'BRAKE', 'LAND', 'HOLD', 'BLIND']

export function Fly({ project, info, plan, checked }: { project: Project; info: Info; plan: Plan | null; checked: boolean }) {
  const { L, N } = useLang()
  const status = useLive(l => l.status), events = useLive(l => l.events), session = useLive(l => l.session)
  const scene = useRef<RocketScene>(null)
  const [track, setTrack] = useState<Sample[]>([]), [count, setCount] = useState<number | null>(null), [error, setError] = useState('')
  const [cond, setCond] = useState({ wind: 3, fault: '' }), [busy, setBusy] = useState(false)
  const [replay, setReplay] = useState<number | null>(null), [playing, setPlaying] = useState(false), [cursor, setCursor] = useState<number | null>(null)
  const [ports, setPorts] = useState<string[] | null>(null)
  const mods = useMemo(() => project.payload.map(p => info.parts.find(m => m.id === p.module)).filter(m => !!m), [project.payload, info])
  const stage = status?.stage, s = status?.state, usb = status?.kind === 'usb'
  const issues = [...(plan?.report.issues ?? []), ...(plan?.program.issues ?? [])].filter(i => i.level === 'error')
  const run = async (f: () => Promise<unknown>) => { setError(''); try { await f() } catch (e) { setError((e as Error).message) } }

  // A new rocket: forget the old flight. After a page reload the log brings it back.
  useEffect(() => {
    setTrack([]); setReplay(null); setPlaying(false); setCount(null); setCursor(null)
    let alive = true
    get<{ track: Sample[] }>('session/log').then(l => { if (alive) setTrack(t => (t.length > l.track.length ? t : l.track)) }).catch(() => {})
    return () => { alive = false }
  }, [session])

  // Live flight
  useEffect(() => {
    if (!s || !status || replay !== null) return
    if (stage === 'flying' || usb) setTrack(t => (status.t > (t.at(-1)?.t ?? -1) ? [...t, { t: status.t, phase: s.phase, height: s.height, climb: s.climb, north: s.north, east: s.east, roll: s.roll, pitch: s.pitch, yaw: s.yaw, volts: s.volts, amps: s.amps, values: s.values }] : t))
    const flying = stage === 'flying' || usb
    scene.current?.setPose({ north: s.north, east: s.east, height: flying ? s.height : 0, roll: s.roll, pitch: s.pitch, yaw: s.yaw })
    scene.current?.setEffects({ flame: s.phase === 'BOOST' && stage === 'flying', chute: s.phase === 'EMERGENCY', spin: s.armed && LIVE.includes(s.phase) ? 45 : 0 })
  }, [status]) // eslint-disable-line

  // The flight is over: take the complete log
  useEffect(() => {
    if (stage === 'finished') get<{ track: Sample[] }>('session/log').then(l => { setTrack(l.track); setReplay(l.track.at(-1)?.t ?? 0) }).catch(() => {})
  }, [stage])

  useEffect(() => { scene.current?.setTrail(track.filter((_, i) => i % 2 === 0).filter(p => replay === null || p.t <= replay)) }, [track, replay])

  // Replay
  const end = track.at(-1)?.t ?? 0
  useEffect(() => {
    if (replay === null || !track.length) return
    const p = track.findLast(x => x.t <= replay) ?? track[0]
    scene.current?.setPose(p)
    scene.current?.setEffects({ flame: p.phase === 'BOOST', chute: p.phase === 'EMERGENCY', spin: LIVE.includes(p.phase) ? 45 : 0 })
  }, [replay, track])
  useEffect(() => {
    if (!playing) return
    let last = performance.now(), id = 0
    const tick = (t: number) => { const d = (t - last) / 1000; last = t; setReplay(r => Math.min(end, (r ?? 0) + d)); id = requestAnimationFrame(tick) }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, end])
  useEffect(() => { if (playing && replay !== null && replay >= end) setPlaying(false) }, [playing, replay, end])

  // Countdown
  useEffect(() => {
    if (count === null) return
    if (stage !== 'ready') { setCount(null); return }
    const id = setTimeout(() => { if (count > 1) setCount(count - 1); else { setCount(null); run(() => post('session/launch')) } }, 1000)
    return () => clearTimeout(id)
  }, [count, stage])

  const prepare = async () => { setBusy(true); await run(() => post('sim/start', { project, conditions: { ...cond, seed: 1 + Math.floor(Math.random() * 9999) } })); setBusy(false) }
  const say = (e: FlightEvent) => {
    if (e.kind === 'phase') return L(PHASES[e.text] ?? e.text)
    if (e.kind === 'payload') {
      const m = /^(\S+)\.(\S+) (on|off)$/.exec(e.text)
      if (m) { const mod = info.parts.find(x => x.id === project.payload.find(p => p.uid === m[1])?.module), o = mod?.outputs?.find(x => x.id === m[2]); if (mod && o) return `${L(mod.name)}: ${L(o.name)} ${m[3] === 'on' ? L('an', 'on') : L('aus', 'off')}` }
      if (e.text === 'recording on') return L('Aufzeichnung läuft', 'Recording')
      if (e.text === 'recording off') return L('Aufzeichnung beendet', 'Recording stopped')
    }
    if (e.text === 'emergency: tilt') return L('Notfall: Rakete kippt', 'Emergency: rocket tipping over')
    if (e.text === 'emergency: spin') return L('Notfall: Rakete dreht sich zu schnell', 'Emergency: rocket spinning too fast')
    return e.text
  }
  const marks = events.filter(e => e.kind === 'phase' && e.text !== 'READY').map(e => ({ t: e.time, label: L(PHASES[e.text] ?? e.text) }))
  const shown = replay !== null ? track.findLast(x => x.t <= replay) : null
  const v = shown ?? (s && status ? { ...s, t: status.t } : null), over = stage === 'finished' || stage === 'failed', res = status?.result
  const list = events.filter(e => !(e.kind === 'message' && e.text === 'script loaded'))
  const box = useRef<HTMLOListElement>(null)
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }) }, [list.length])

  return <div className={'fly' + (status ? ' active' : '')}>
    <View flying scene={scene} look={{ config: project.rocket, motor: info.parts.find(p => p.id === project.rocket.motor)?.motor, modules: mods, cutaway: false }} />
    {count !== null && <div className="count" role="status">{count}</div>}

    <section className="control">
      {!status && <><h1>{L('Startplatz', 'Launch site')}</h1>
        <Slider id="flywind" label={L('Wind', 'Wind')} min={0} max={10} step={1} value={cond.wind} show={`${N(cond.wind)} m/s`} onChange={wind => setCond({ ...cond, wind })} />
        <label className="field">{L('Panne üben', 'Practise a failure')}<select id="fault" value={cond.fault} onChange={e => setCond({ ...cond, fault: e.target.value })}><option value="">{L('keine', 'none')}</option>
          {info.faults.filter(f => f.id !== 'one-dud' || project.rocket.count > 1).map(f => <option key={f.id} value={f.id}>{L(f.name)}</option>)}</select></label>
        <button className="big go" disabled={busy || issues.length > 0 || !info.simulator} onClick={prepare}>{L('Rakete auf den Startplatz stellen', 'Put the rocket on the pad')}</button>
        {!info.simulator && <p className="problem">{L('Für dieses System gibt es noch keinen fertigen Simulator.', 'There is no ready-made simulator for this system yet.')}</p>}
        <Issues list={issues} />
        <details onToggle={e => { if (e.currentTarget.open) get<string[]>('ports').then(setPorts).catch(() => setPorts([])) }}><summary>{L('Echte Rakete verbinden', 'Connect a real rocket')}</summary>
          <p>{L('Zeigt Lage, Höhe und Akku über USB oder Funk an. Starten echter Raketen ist in dieser Version gesperrt.', 'Shows attitude, height and battery over USB or radio. Launching real rockets is disabled in this version.')}</p>
          {ports?.length === 0 && <p className="quiet">{L('Kein Flugregler gefunden.', 'No flight controller found.')}</p>}
          {ports?.map(p => <button key={p} onClick={() => run(() => post('usb/connect', { port: p, baud: 115200 }))}>{p}</button>)}</details></>}

      {status && !over && stage !== 'flying' && !usb && <><h1>{stage === 'ready' ? L('Startklar', 'Ready for launch') : L('Rakete prüft sich', 'Rocket checks itself')}</h1>
        <ul className="list"><li><Mark kind={issues.length ? 'bad' : 'good'} />{L('Aufbau ohne Fehler', 'Build has no errors')}</li>
          <li><Mark kind={checked ? 'good' : 'warn'} />{checked ? L('Testflüge bestanden', 'Test flights passed') : L('Testflüge fehlen für diesen Stand', 'No test flights for this version')}</li>
          <li><Mark kind={s?.connected ? 'good' : 'busy'} />{L('Verbindung steht', 'Connected')}</li>
          <li><Mark kind={(s?.sats ?? 0) > 5 ? 'good' : 'busy'} />{L('GPS', 'GPS')}{s?.sats ? `: ${s.sats} ${L('Satelliten', 'satellites')}` : ''}</li>
          <li><Mark kind={stage === 'ready' ? 'good' : 'busy'} />{L('Selbsttest der Rakete', 'Rocket self-test')}</li></ul>
        {count === null ? <button className="big go" disabled={stage !== 'ready'} onClick={() => setCount(3)}>{L('Starten', 'Launch')}</button> : <button className="big stop" onClick={() => setCount(null)}>{L('Countdown anhalten', 'Hold countdown')}</button>}
        <button onClick={() => run(() => post('session/end'))}>{L('Abbauen', 'Pack up')}</button></>}

      {stage === 'flying' && s && <><h1>{L(PHASES[s.phase] ?? s.phase)}</h1><button className="big stop" onClick={() => run(() => post('session/abort'))}>{L('Abbrechen und landen', 'Abort and land')}</button></>}
      {usb && <><h1>{s?.connected ? L('Rakete verbunden', 'Rocket connected') : L('Warte auf Daten', 'Waiting for data')}</h1><p>{L('Nur Anzeige.', 'Display only.')}</p><button onClick={() => run(() => post('session/end'))}>{L('Trennen', 'Disconnect')}</button></>}

      {over && <><h1 className="result"><Mark kind={res?.ok ? 'good' : stage === 'failed' || !['parachute', 'no-ignition'].includes(res?.outcome ?? '') ? 'bad' : 'warn'} />{L(OUTCOMES[res?.outcome ?? 'error'] ?? 'Ende')}</h1>
        {status?.error && <p className="problem">{status.error}</p>}
        {res && stage !== 'failed' && <dl className="facts"><div><dt>{L('Höhe', 'Height')}</dt><dd>{N(res.apogee, 1)} m</dd></div><div><dt>{L('Höchsttempo', 'Top speed')}</dt><dd>{N(res.topSpeed * 3.6)} km/h</dd></div>
          {res.touchdown > 0 && <><div><dt>{L('Aufsetzen', 'Touchdown')}</dt><dd>{N(res.touchdown, 2)} m/s</dd></div><div><dt>{L('Neben dem Ziel', 'Off target')}</dt><dd>{N(res.distance * 100)} cm</dd></div></>}</dl>}
        {track.length > 1 && <div className="replay"><button onClick={() => { if (!playing && (replay ?? 0) >= end) setReplay(0); setPlaying(!playing) }}>{playing ? L('Pause', 'Pause') : L('Flug ansehen', 'Watch flight')}</button>
          <input id="replay" type="range" min={0} max={end} step={0.05} value={replay ?? end} onChange={e => { setPlaying(false); setReplay(+e.target.value) }} aria-label={L('Zeitpunkt', 'Time')} /></div>}
        <button className="big go" disabled={busy || issues.length > 0} onClick={prepare}>{L('Noch einmal fliegen', 'Fly again')}</button>
        <div className="actions"><a className="button" href="/api/session/log.csv" download>{L('Flugdaten (CSV)', 'Flight data (CSV)')}</a>
          {now().events.some(e => e.text === 'recording on') && <a className="button" href="/api/session/payload.csv" download>{L('Messwerte (CSV)', 'Recorded values (CSV)')}</a>}
          <button onClick={() => run(() => post('session/end'))}>{L('Abbauen', 'Pack up')}</button></div></>}
      {error && <p className="problem">{error}</p>}
    </section>

    {status && v && <>
      <dl className="telemetry"><div className="main"><dt>{L('Höhe', 'Height')}</dt><dd>{N(stage === 'flying' || over || usb ? Math.max(0, v.height) : 0, 1)}<small>m</small></dd></div>
        <div><dt>{L('Steigen', 'Climb')}</dt><dd>{N(v.climb, 1)}<small>m/s</small></dd></div><div><dt>{L('Zeit', 'Time')}</dt><dd>{N(Math.max(0, v.t), 1)}<small>s</small></dd></div>
        <div><dt>{L('Akku', 'Battery')}</dt><dd>{N(v.volts, 1)}<small>V</small></dd></div><div><dt>{L('Strom', 'Current')}</dt><dd>{N(v.amps)}<small>A</small></dd></div>
        {status.channels.map(c => <div key={c.name}><dt>{L(c.label)}</dt><dd>{v.values && c.name in v.values ? N(v.values[c.name], 1) : '-'}<small>{c.unit}</small></dd></div>)}</dl>
      <section className="log"><h2>{L('Ereignisse', 'Events')}</h2><ol ref={box}>{list.map((e, i) => <li key={i} className={e.kind + (replay !== null && e.time > replay ? ' later' : '')}><time>{N(Math.max(0, e.time), 1)} s</time><span>{say(e)}</span></li>)}{!list.length && <li className="quiet">{L('Noch keine.', 'None yet.')}</li>}</ol></section>
      <section className="charts"><Chart title={L('Höhe', 'Height')} unit="m" data={track.map(p => ({ t: p.t, v: Math.max(0, p.height) }))} marks={marks} cursor={cursor ?? (over ? replay : null)} onCursor={setCursor} />
        <Chart title={L('Steiggeschwindigkeit', 'Climb speed')} unit="m/s" data={track.map(p => ({ t: p.t, v: p.climb }))} marks={marks} cursor={cursor ?? (over ? replay : null)} onCursor={setCursor} /></section>
    </>}
  </div>
}
