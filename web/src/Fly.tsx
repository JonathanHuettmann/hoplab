// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useMemo, useRef, useState } from 'react'
import { get, post, type FlightEvent, type Info, type Plan, type Project, type Sample } from './api'
import { OUTCOMES, phaseName, useLang } from './lang'
import { advance, now, useLive } from './live'
import { sampleAt } from './playhead'
import { CAMERAS, faultsOf, HIGH, kitOf, moduleName, towerOf, variant, withCameras } from './project'
import { nameOf } from './Projects'
import type { RocketScene } from './scene'
import { Chart, Issues, Mark, Slider } from './ui'
import { View } from './View'
import { WindPanel } from './Wind'

const LIVE = ['SPOOL', 'BOOST', 'GAP', 'BOOST2', 'COAST', 'FALL', 'BRAKE', 'LAND', 'HOLD', 'BLIND', 'UNFOLD', 'FLIP']

/** At most 12 samples a second, always the same ones so that lines do not flicker. */
const thin = (track: Sample[]) => track.filter((p, i) => !i || Math.floor(p.t * 12) !== Math.floor(track[i - 1].t * 12))

export function Fly({ project: open, info, plan, checked, send }: { project: Project; info: Info; plan: Plan | null; checked: boolean; send: () => Promise<void> }) {
  const { L, N } = useLang()
  const status = useLive(l => l.status), events = useLive(l => l.events), session = useLive(l => l.session), people = useLive(l => l.space?.people) ?? [], flown = useLive(l => l.flown)
  // Somebody may change the project while its rocket is on the pad: show the one that stands there
  const project = status && flown ? flown : open
  const boss = people.find(p => p.control), mine = !boss || boss.you, inCharge = boss ? nameOf(boss, L) : ''
  const scene = useRef<RocketScene>(null)
  const live = useLive(l => l.track), [log, setLog] = useState<Sample[] | null>(null), [head, setHead] = useState(0), [error, setError] = useState('')
  const [cond, setCond] = useState<{ wind: number; fault: string; from?: number }>({ wind: 3, fault: '' }), [busy, setBusy] = useState(false)
  const [replay, setReplay] = useState<number | null>(null), [playing, setPlaying] = useState(false), [cursor, setCursor] = useState<number | null>(null)
  const mods = useMemo(() => project.payload.map(p => info.parts.find(m => m.id === p.module)).filter(m => !!m), [project.payload, info])
  const stage = status?.stage, s = status?.state, real = status?.kind === 'real'
  const issues = [...(plan?.report.issues ?? []), ...(plan?.program.issues ?? [])].filter(i => i.level === 'error')
  const run = async (f: () => Promise<unknown>) => { setError(''); try { await f() } catch (e) { setError((e as Error).message) } }

  // A real rocket has no such engine yet
  const engine = real ? undefined : project.rocket.engine, kind = real ? '' : variant(project.rocket), high = kind === HIGH, name = (p: string) => L(phaseName(p, kind)), kit = kitOf(info.parts, project.rocket), folds = !!kind && (kit.legs?.legs?.folds ?? 0) > 0
  const moving = (stage === 'flying' || real) && replay === null, track = log ?? live

  // A new rocket: forget the old flight
  useEffect(() => {
    setLog(null); setReplay(null); setPlaying(false); setCursor(null)
  }, [session])

  const show = (p: Sample) => {
    scene.current?.setPose(p)
    scene.current?.setEffects({ flame: p.phase === 'BOOST' || p.phase === 'BOOST2', chute: p.phase === 'EMERGENCY', spin: LIVE.includes(p.phase) && (!high || (p.engine?.arms ?? 0) >= 1) ? 45 : 0, engine: p.engine })
    if (p.engine) { scene.current?.setLegs(p.engine.legs, true); scene.current?.setArms(p.engine.arms ?? 0, true); scene.current?.setSatellite(p.engine.satellite) }
  }
  // On the pad
  useEffect(() => {
    if (!s || replay !== null || (moving && live.length)) return
    scene.current?.setPose({ north: s.north, east: s.east, height: 0, roll: s.roll, pitch: s.pitch, yaw: s.yaw })
    scene.current?.setEffects({ flame: false, chute: false, spin: s.armed && !high && LIVE.includes(s.phase) ? 45 : 0 })
    if (stage !== 'flying') { scene.current?.setLegs(folds ? 0 : 1, true); scene.current?.setArms(high ? 0 : 1, true); scene.current?.setSatellite() }
  }, [status]) // eslint-disable-line

  // Live flight: the 3D view moves with every picture, numbers and charts follow 15 times a second
  useEffect(() => {
    if (!moving) return
    let last = performance.now(), drawn = 0, id = 0
    const tick = (t: number) => {
      const at = advance(Math.max(0, t - last) / 1000), p = at === null ? null : sampleAt(now().track, at)
      last = t
      if (p) { show(p); if (t - drawn > 65) { drawn = t; setHead(at!) } }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [moving, session]) // eslint-disable-line

  // The flight is over: take the complete log
  useEffect(() => {
    if (stage === 'finished') get<{ track: Sample[] }>('session/log').then(l => { setLog(l.track); setReplay(l.track.at(-1)?.t ?? 0) }).catch(() => {})
  }, [stage])

  const until = replay ?? (moving ? head : Infinity)
  useEffect(() => { scene.current?.setTrail(thin(track.filter(p => p.t <= until))) }, [track, until])

  // Replay
  const end = track.at(-1)?.t ?? 0
  useEffect(() => {
    if (replay === null || !track.length) return
    show(sampleAt(track, replay)!)
  }, [replay, track]) // eslint-disable-line
  useEffect(() => {
    if (!playing) return
    let last = performance.now(), id = 0
    const tick = (t: number) => { const d = (t - last) / 1000; last = t; setReplay(r => Math.min(end, (r ?? 0) + d)); id = requestAnimationFrame(tick) }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, end])
  useEffect(() => { if (playing && replay !== null && replay >= end) setPlaying(false) }, [playing, replay, end])

  const count = status && stage === 'ready' && status.count > 0 ? Math.ceil(status.count) : null
  const prepare = async () => { setBusy(true); await run(async () => { await send(); await post('sim/start', { conditions: { ...cond, seed: 1 + Math.floor(Math.random() * 9999) } }) }); setBusy(false) }
  const say = (e: FlightEvent) => {
    if (e.kind === 'phase') return name(e.text)
    if (e.kind === 'payload') {
      const m = /^(\S+)\.(\S+) (on|off)$/.exec(e.text)
      if (m) { const all = withCameras(project), i = all.findIndex(p => p.uid === m[1]), mod = info.parts.find(x => x.id === all[i]?.module), o = mod?.outputs?.find(x => x.id === m[2]); if (mod && o) return `${m[1] === CAMERAS ? L('Kameras', 'Cameras') : moduleName(all, i, mod, L)}: ${L(o.name)} ${m[3] === 'on' ? L('an', 'on') : L('aus', 'off')}` }
      if (e.text === 'recording on') return L('Aufzeichnung läuft', 'Recording')
      if (e.text === 'recording off') return L('Aufzeichnung beendet', 'Recording stopped')
    }
    if (e.text === 'emergency: tilt') return L('Notfall: Rakete kippt', 'Emergency: rocket tipping over')
    if (e.text === 'satellite out') return L('Satellit ist draußen', 'Satellite is out')
    if (e.text === 'emergency: an arm stays shut') return L('Notfall: Ein Ausleger klappt nicht aus', 'Emergency: an arm stays shut')
    if (e.text === 'emergency: position lost') return L('Notfall: Position verloren', 'Emergency: position lost')
    if (e.text === 'emergency: too fast') return L('Notfall: Rakete fällt zu schnell', 'Emergency: rocket falling too fast')
    if (e.text === 'emergency: not upright') return L('Notfall: Rakete richtet sich nicht auf', 'Emergency: rocket does not stand up')
    if (e.text === 'legs open') return L('Landebeine ausgeklappt', 'Landing legs open')
    if (e.text === 'emergency: a leg stays shut') return L('Notfall: Ein Landebein klappt nicht aus', 'Emergency: a landing leg stays shut')
    if (e.text === 'emergency: no thrust' || e.text === 'emergency: falling') return L('Notfall: Das Triebwerk trägt nicht mehr', 'Emergency: the engine no longer carries the rocket')
    if (e.text === 'emergency: too much thrust') return L('Notfall: Zu viel Schub', 'Emergency: too much thrust')
    if (e.text === 'emergency: spin') return L('Notfall: Rakete dreht sich zu schnell', 'Emergency: rocket spinning too fast')
    return e.text
  }
  const fault = status?.fault && L(info.faults.find(f => f.id === status.fault)?.name ?? { de: status.fault, en: status.fault })
  const marks = events.filter(e => e.kind === 'phase' && e.text !== 'READY').map(e => ({ t: e.time, label: name(e.text) }))
  const shown = replay !== null || moving ? sampleAt(track, until) : null
  const v = shown ?? (s && status ? { ...s, t: status.t } : null), over = stage === 'finished' || stage === 'failed', res = status?.result
  // ArduPilot takes the engine for a propeller at its limit
  const list = events.filter(e => !(e.kind === 'message' && /^((hybrid|high) )?script loaded$/.test(e.text)) && !(engine && e.text.startsWith('Potential Thrust Loss')))
  const box = useRef<HTMLOListElement>(null)
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }) }, [list.length])

  // A real rocket may stay connected for hours: show the last minute
  const from = real ? Math.max(0, head - 60) : 0
  const shownTrack = moving ? [...thin(track.filter(p => p.t >= from && p.t <= head)), ...(shown ? [shown] : [])] : track

  return <div className={'fly' + (status ? ' active' : '')}>
    <View flying scene={scene} legs={status ? undefined : folds ? 0 : 1} arms={status ? undefined : high ? 0 : 1} look={{ config: { ...project.rocket, engine, airframe: kind === HIGH ? HIGH : undefined }, kit, modules: mods, cutaway: false }} />
    {count !== null && <div className="count" role="status">{count}</div>}

    <section className="control">
      {!status && <><h1>{L('Startplatz', 'Launch site')}</h1>
        <Slider id="flywind" label={L('Wind, simuliert', 'Wind, simulated')} min={0} max={10} step={1} value={cond.wind} show={`${N(cond.wind)} m/s`} onChange={wind => setCond({ ...cond, wind, from: undefined })} />
        <label className="field">{L('Panne simulieren', 'Simulate a failure')}<select id="fault" value={cond.fault} onChange={e => setCond({ ...cond, fault: e.target.value })}><option value="">{L('keine', 'none')}</option>
          {faultsOf(info, project.rocket, !!plan?.report.high?.satellite, folds).map(f => <option key={f.id} value={f.id}>{L(f.name)}</option>)}</select></label>
        <button className="big go" disabled={busy || issues.length > 0 || !info.simulator} onClick={prepare}>{L('Auf den Startplatz stellen', 'Put on the pad')}</button>
        {!info.simulator && <p className="problem">{L('Für dieses System gibt es noch keinen fertigen Simulator.', 'There is no ready-made simulator for this system yet.')}</p>}
        <Issues list={issues} />
        <details><summary>{L('Echte Rakete verbinden', 'Connect a real rocket')}</summary><Connect lan={info.lan} go={q => run(() => post('connect', q))} /></details></>}

      {status && !over && stage !== 'flying' && !real && <><h1>{stage === 'ready' ? L('Startklar', 'Ready for launch') : L('Startvorbereitung', 'Pre-flight checks')}</h1>
        <ul className="list"><li><Mark kind={issues.length ? 'bad' : 'good'} />{L('Konstruktionsregeln eingehalten', 'Design rules met')}</li>
          <li><Mark kind={checked ? 'good' : 'warn'} />{checked ? L('Testflüge bestanden', 'Test flights passed') : L('Testflüge fehlen für diesen Stand', 'No test flights for this version')}</li>
          <li><Mark kind={s?.connected ? 'good' : 'busy'} />{L('Verbindung zum Flugregler', 'Link to the flight controller')}</li>
          <li><Mark kind={(s?.sats ?? 0) > 5 ? 'good' : 'busy'} />{L('GPS', 'GPS')}{s?.sats ? `: ${s.sats} ${L('Satelliten', 'satellites')}` : ''}</li>
          <li><Mark kind={stage === 'ready' ? 'good' : 'busy'} />{L('Selbsttest des Flugreglers', 'Flight controller self-test')}</li></ul>
        {fault && <p className="quiet">{L('Simulierte Panne: ', 'Simulated failure: ')}{fault}</p>}
        {count === null ? mine && <button className="big go" disabled={stage !== 'ready'} onClick={() => run(() => post('session/count'))}>{L('Starten', 'Launch')}</button> : <button className="big stop" onClick={() => run(() => post('session/hold'))}>{L('Countdown anhalten', 'Hold countdown')}</button>}
        {mine && <button onClick={() => run(() => post('session/end'))}>{L('Vom Startplatz nehmen', 'Remove from the pad')}</button>}</>}

      {stage === 'flying' && s && <><h1>{name(s.phase)}</h1><button className="big stop" onClick={() => run(() => post('session/abort'))}>{L('Abbrechen und landen', 'Abort and land')}</button></>}
      {real && s && <><h1>{s.connected ? L('Rakete verbunden', 'Rocket connected') : s.age < 0 ? L('Warte auf die Rakete', 'Waiting for the rocket') : L('Verbindung verloren', 'Connection lost')}</h1>
        {s.age < 0 ? <><p>{L('Prüfe der Reihe nach:', 'Check in this order:')}</p><ol className="steps"><li>{L('Ist die Rakete eingeschaltet?', 'Is the rocket switched on?')}</li><li>{L('Bei WLAN: Ist dieser Computer im WLAN der Rakete?', 'Wi-Fi: is this computer in the Wi-Fi of the rocket?')}</li><li>{L('Stimmt die Adresse oder die Geschwindigkeit?', 'Is the address or the speed correct?')}</li></ol></>
          : <ul className="list"><li><Mark kind={!s.connected ? 'bad' : s.loss > 20 ? 'warn' : 'good'} />{s.connected ? `${L('Empfang', 'Reception')}: ${N(100 - s.loss)} %` : L(`Letzte Daten vor ${N(s.age)} s`, `Last data ${N(s.age)} s ago`)}</li>
            <li><Mark kind={s.fix >= 3 ? 'good' : 'warn'} />{L('GPS', 'GPS')}: {s.sats} {L('Satelliten', 'satellites')}</li>
            <li><Mark kind="info" />{s.armed ? L('Motoren scharf', 'Motors armed') : L('Motoren gesichert', 'Motors disarmed')}</li>
            {s.phase && <li><Mark kind="info" />{name(s.phase)}</li>}</ul>}
        <p className="quiet">{L('Nur Anzeige. HopLab sendet keine Startbefehle an echte Raketen.', 'Display only. HopLab sends no launch commands to real rockets.')}</p>
        {track.length > 1 && <a className="button" href="/api/session/log.csv" download>{L('Flugdaten (CSV)', 'Flight data (CSV)')}</a>}
        {mine && <button onClick={() => { if (people.length < 2 || confirm(L('Die Verbindung für alle trennen?', 'Disconnect the rocket for everybody?'))) run(() => post('session/end')) }}>{L('Trennen', 'Disconnect')}</button>}</>}

      {over && <><h1 className="result"><Mark kind={res?.ok ? 'good' : stage === 'failed' || !['parachute', 'no-ignition'].includes(res?.outcome ?? '') ? 'bad' : 'warn'} />{L(OUTCOMES[res?.outcome ?? 'error'] ?? 'Ende')}</h1>
        {status?.error && <p className="problem">{status.error}</p>}
        {res && stage !== 'failed' && <dl className="facts"><div><dt>{L('Gipfelhöhe', 'Apogee')}</dt><dd>{N(res.apogee, 1)} m</dd></div><div><dt>{L('Höchstgeschwindigkeit', 'Top speed')}</dt><dd>{N(res.topSpeed, 1)} m/s</dd></div>
          {res.touchdown > 0 && <><div><dt>{L('Aufsetzen', 'Touchdown')}</dt><dd>{N(res.touchdown, 2)} m/s</dd></div><div><dt>{L('Abstand zum Landepunkt', 'Distance to landing point')}</dt><dd>{res.distance < 10 ? N(res.distance * 100) + ' cm' : N(res.distance) + ' m'}</dd></div></>}
          {res.satellite?.out && <div><dt>{L('Satellit', 'Satellite')}</dt><dd>{L(`${N(res.satellite.distance)} m entfernt, ${N(res.satellite.speed, 1)} m/s`, `${N(res.satellite.distance)} m away, ${N(res.satellite.speed, 1)} m/s`)}</dd></div>}</dl>}
        {track.length > 1 && <div className="replay"><button onClick={() => { if (!playing && (replay ?? 0) >= end) setReplay(0); setPlaying(!playing) }}>{playing ? L('Pause', 'Pause') : L('Flug ansehen', 'Watch flight')}</button>
          <input id="replay" type="range" min={0} max={end} step={0.05} value={replay ?? end} onChange={e => { setPlaying(false); setReplay(+e.target.value) }} aria-label={L('Zeitpunkt', 'Time')} /></div>}
        {mine && <button className="big go" disabled={busy || issues.length > 0} onClick={prepare}>{L('Noch einmal fliegen', 'Fly again')}</button>}
        <div className="actions"><a className="button" href="/api/session/log.csv" download>{L('Flugdaten (CSV)', 'Flight data (CSV)')}</a>
          {now().events.some(e => e.text === 'recording on') && <a className="button" href="/api/session/payload.csv" download>{L('Messwerte (CSV)', 'Recorded values (CSV)')}</a>}
          {mine && <button onClick={() => run(() => post('session/end'))}>{L('Vom Startplatz nehmen', 'Remove from the pad')}</button>}</div></>}
      {status && !mine && <p className="charge">{L(`Startberechtigung: ${inCharge}`, `Launch control: ${inCharge}`)} <button onClick={() => { if (confirm(L(`Die Startberechtigung von ${inCharge} übernehmen?`, `Take launch control from ${inCharge}?`))) run(() => post('space/control')) }}>{L('Übernehmen', 'Take over')}</button></p>}
      {error && <p className="problem">{error}</p>}
      {(!status || real) && <WindPanel lan={info.lan} use={real ? undefined : (wind, from) => setCond({ ...cond, wind, from })} />}
    </section>

    {status && v && <>
      <dl className={'telemetry' + (real && !s?.connected ? ' stale' : '')}><div className="main"><dt>{L('Höhe über Startplatz', 'Height above pad')}</dt><dd>{N(stage === 'flying' || over || real ? Math.max(0, v.height) : 0, 1)}<small>m</small></dd></div>
        <div><dt>{L('Steigrate', 'Climb rate')}</dt><dd>{N(v.climb, 1)}<small>m/s</small></dd></div><div><dt>{L('Zeit ab Startbefehl', 'Time since launch command')}</dt><dd>{N(Math.max(0, v.t), 1)}<small>s</small></dd></div>
        {engine ? <><div><dt>{L('Schub', 'Thrust')}</dt><dd>{N(shown?.engine?.thrust ?? 0)}<small>N</small></dd></div><div><dt>{L('Tank', 'Tank')}</dt><dd>{shown?.engine ? N(shown.engine.tank) : '-'}<small>bar</small></dd></div>
          <div><dt>{L('Ventil', 'Valve')}</dt><dd>{N(shown?.engine?.valve ?? 0)}<small>%</small></dd></div><div><dt>{L('Düse', 'Nozzle')}</dt><dd>{N(shown?.engine?.swing ?? 0, 1)}<small>°</small></dd></div></>
          : <>{high && <><div><dt>{L('Neigung', 'Tilt')}</dt><dd>{N(shown?.engine?.tilt ?? 0)}<small>°</small></dd></div><div><dt>{L('Zum Landepunkt', 'To the landing point')}</dt><dd>{N(Math.hypot(v.north - towerOf(project.rocket).north, v.east - towerOf(project.rocket).east))}<small>m</small></dd></div></>}<div><dt>{L('Akku', 'Battery')}</dt><dd>{N(v.volts, 1)}<small>V</small></dd></div><div><dt>{L('Strom', 'Current')}</dt><dd>{N(v.amps)}<small>A</small></dd></div></>}
        {status.channels.map(c => <div key={c.name}><dt>{L(c.label)}</dt><dd>{v.values && c.name in v.values ? N(v.values[c.name], 1) : '-'}<small>{c.unit}</small></dd></div>)}</dl>
      <section className="log"><h2>{L('Ereignisse', 'Events')}</h2><ol ref={box}>{list.map((e, i) => <li key={i} className={e.kind + (replay !== null && e.time > replay ? ' later' : '')}><time>{N(Math.max(0, e.time), 1)} s</time><span>{say(e)}</span></li>)}{!list.length && <li className="quiet">{L('Noch keine.', 'None yet.')}</li>}</ol></section>
      <section className={'charts' + (engine ? ' three' : '')}><Chart title={L('Höhe', 'Height')} unit="m" from={from} data={shownTrack.map(p => ({ t: p.t, v: Math.max(0, p.height) }))} marks={marks} cursor={cursor ?? (over ? replay : null)} onCursor={setCursor} />
        <Chart title={L('Steiggeschwindigkeit', 'Climb speed')} unit="m/s" from={from} data={shownTrack.map(p => ({ t: p.t, v: p.climb }))} marks={marks} cursor={cursor ?? (over ? replay : null)} onCursor={setCursor} />
        {engine && <Chart title={L('Schub', 'Thrust')} unit="N" from={from} data={shownTrack.map(p => ({ t: p.t, v: p.engine?.thrust ?? 0 }))} marks={marks} cursor={cursor ?? (over ? replay : null)} onCursor={setCursor} />}</section>
    </>}
  </div>
}

/** Connection to a real rocket by Wi-Fi, cable or serial radio. */
function Connect({ lan, go }: { lan: boolean; go: (q: { via: string; address?: string; port?: string; baud?: number }) => void }) {
  const { L } = useLang(), remote = lan && !['localhost', '127.0.0.1'].includes(location.hostname)
  const [address, setAddress] = useState(() => localStorage.getItem('hoplab-rocket') ?? '192.168.2.1')
  const [ports, setPorts] = useState<string[] | null>(null), [baud, setBaud] = useState(115200)
  const look = () => get<string[]>('ports').then(setPorts).catch(() => setPorts([]))
  useEffect(() => { look() }, [])
  return <div className="connect">
    <form onSubmit={e => { e.preventDefault(); localStorage.setItem('hoplab-rocket', address.trim()); go({ via: 'wifi', address }) }}>
      <h3>{L('WLAN (ESP32)', 'Wi-Fi (ESP32)')}</h3>
      <p>{remote ? L(`HopLab läuft auf ${location.hostname}. Dieser Computer muss im WLAN der Rakete sein, deiner nicht.`, `HopLab runs on ${location.hostname}. That computer has to be in the Wi-Fi of the rocket, yours does not.`)
        : L('Verbinde diesen Computer zuerst mit dem WLAN der Rakete.', 'First join the Wi-Fi of the rocket with this computer.')}</p>
      <label className="field" htmlFor="address">{L('Adresse der Rakete', 'Address of the rocket')}<input id="address" value={address} onChange={e => setAddress(e.target.value)} spellCheck={false} autoComplete="off" /></label>
      <button type="submit" disabled={!address.trim()}>{L('Über WLAN verbinden', 'Connect over Wi-Fi')}</button>
    </form>
    <h3>{remote ? L(`USB oder serielles Funkmodul an ${location.hostname}`, `USB or serial radio at ${location.hostname}`) : L('USB oder serielles Funkmodul', 'USB or serial radio')}</h3>
    <label className="field" htmlFor="baud">{L('Geschwindigkeit', 'Speed')}<select id="baud" value={baud} onChange={e => setBaud(+e.target.value)}>
      <option value={115200}>115200 (USB)</option><option value={57600}>57600 {L('(SiK-Funk)', '(SiK radio)')}</option><option value={460800}>460800 (ExpressLRS)</option><option value={921600}>921600</option></select></label>
    {ports?.length === 0 && <p className="quiet">{L('Kein Flugregler gefunden.', 'No flight controller found.')}</p>}
    {ports?.map(p => <button key={p} onClick={() => go({ via: 'serial', port: p, baud })}>{p}</button>)}
    <button onClick={look}>{L('Erneut suchen', 'Search again')}</button>
  </div>
}
