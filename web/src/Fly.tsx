// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useMemo, useRef, useState } from 'react'
import { get, post, type FlightEvent, type Info, type Plan, type Project, type Sample } from './api'
import { OUTCOMES, phaseName, useLang } from './lang'
import { Checklist } from './Checklist'
import { liveTime, now, useLive } from './live'
import { sampleAt } from './playhead'
import { faultsOf, HIGH, kitOf, towerOf, variant } from './project'
import { nameOf } from './Projects'
import { sayEvent, sayWhy, worthSaying } from './say'
import type { RocketScene } from './scene'
import { Chart, Choice, Issues, Mark, Slider } from './ui'
import { View } from './View'
import { WindPanel } from './Wind'

const LIVE = ['SPOOL', 'BOOST', 'GAP', 'BOOST2', 'COAST', 'FALL', 'BRAKE', 'LAND', 'HOLD', 'BLIND', 'UNFOLD', 'FLIP', 'HOVER']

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
  const [cond, setCond] = useState<{ wind: number; fault: string; from?: number; hover: number; time: number }>({ wind: 3, fault: '', hover: 0, time: 20 }), [busy, setBusy] = useState(false)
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
    let drawn = 0, id = 0
    const tick = (t: number) => {
      const at = liveTime(), p = at === null ? null : sampleAt(now().track, at)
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
  const prepare = async () => { setBusy(true); await run(async () => { await send(); await post('sim/start', { conditions: { ...cond, hover, seed: 1 + Math.floor(Math.random() * 9999) } }) }); setBusy(false) }
  const say = (e: FlightEvent) => sayEvent(e, project, info, kind, L), why = (e: FlightEvent) => sayWhy(e, project.rocket, L)
  const fault = status?.fault && L(info.faults.find(f => f.id === status.fault)?.name ?? { de: status.fault, en: status.fault })
  const marks = events.filter(e => e.kind === 'phase' && e.text !== 'READY').map(e => ({ t: e.time, label: name(e.text) }))
  const shown = replay !== null || moving ? sampleAt(track, until) : null
  const tied = !variant(project.rocket), hover = tied ? cond.hover : 0, hovering = !real && !!status?.hover
  // What the self-test complains about, the latest word on each point
  const checks = [...new Map(events.filter(e => /^check(ed)? /.test(e.text)).map(e => [e.text.split(' ')[1], e])).values()].filter(e => e.text.startsWith('check '))
  const v = shown ?? (s && status ? { ...s, t: status.t } : null), over = stage === 'finished' || stage === 'failed', res = status?.result
  const list = events.filter(e => worthSaying(e, !!engine))
  const payload = status?.flight && !real && project.wiring.nodes.length > 0 && <a className="button" id="follow-payload" href={'#wire/' + status.flight}>{over ? L('Was die Nutzlast getan hat', 'What the payload did') : L('Nutzlast live verfolgen', 'Follow the payload live')}</a>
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
        {tied && <Choice label={L('Was soll sie tun?', 'What should it do?')} value={hover > 0 ? 'hover' : 'flight'} options={[{ value: 'flight', label: L('Fliegen', 'Fly') }, { value: 'hover', label: L('An der Leine schweben', 'Hover on a tether') }]} onChange={k => setCond({ ...cond, hover: k === 'hover' ? 1 : 0, fault: '' })} />}
        {hover > 0 && <><p className="quiet">{L('Ohne Feststoffmotor. Eine Leine am Boden hält die Rakete fest, falls etwas schiefgeht.', 'Without solid motors. A tether on the ground holds the rocket if something goes wrong.')}</p>
          <Slider id="hover" label={L('Höhe', 'Height')} min={0.5} max={3} step={0.5} value={cond.hover} show={`${N(cond.hover, 1)} m`} onChange={hover => setCond({ ...cond, hover })} />
          <Slider id="hovertime" label={L('Dauer', 'Duration')} min={5} max={60} step={5} value={cond.time} show={`${N(cond.time)} s`} onChange={time => setCond({ ...cond, time })} /></>}
        <Slider id="flywind" label={L('Wind, simuliert', 'Wind, simulated')} min={0} max={10} step={1} value={cond.wind} show={`${N(cond.wind)} m/s`} onChange={wind => setCond({ ...cond, wind, from: undefined })} />
        <label className="field">{L('Panne simulieren', 'Simulate a failure')}<select id="fault" value={cond.fault} onChange={e => setCond({ ...cond, fault: e.target.value })}><option value="">{L('keine', 'none')}</option>
          {faultsOf(info, project.rocket, !!plan?.report.high?.satellite, folds, hover > 0).map(f => <option key={f.id} value={f.id}>{L(f.name)}</option>)}</select></label>
        <button className="big go" disabled={busy || issues.length > 0 || !info.simulator} onClick={prepare}>{L('Auf den Startplatz stellen', 'Put on the pad')}</button>
        {!info.simulator && <p className="problem">{L('Für dieses System gibt es noch keinen fertigen Simulator.', 'There is no ready-made simulator for this system yet.')}</p>}
        <Issues list={issues} />
        <details><summary>{L('Echte Rakete verbinden', 'Connect a real rocket')}</summary><Connect lan={info.lan} go={q => run(() => post('connect', q))} /></details></>}

      {status && !over && stage !== 'flying' && !real && <><h1>{stage === 'ready' ? L('Startklar', 'Ready for launch') : L('Startvorbereitung', 'Pre-flight checks')}</h1>
        <ul className="list"><li><Mark kind={issues.length ? 'bad' : 'good'} />{L('Konstruktionsregeln eingehalten', 'Design rules met')}</li>
          <li><Mark kind={checked ? 'good' : 'warn'} />{checked ? L('Testflüge bestanden', 'Test flights passed') : L('Testflüge fehlen für diesen Stand', 'No test flights for this version')}</li>
          <li><Mark kind={s?.connected ? 'good' : 'busy'} />{L('Verbindung zum Flugregler', 'Link to the flight controller')}</li>
          <li><Mark kind={(s?.sats ?? 0) > 5 ? 'good' : 'busy'} />{L('GPS', 'GPS')}{s?.sats ? `: ${s.sats} ${L('Satelliten', 'satellites')}` : ''}</li>
          <li><Mark kind={stage === 'ready' ? 'good' : 'busy'} />{L('Selbsttest der Rakete', 'Self-test of the rocket')}</li></ul>
        {stage !== 'ready' && checks.map(e => <p key={e.text} className="problem">{say(e)}</p>)}
        {fault && <p className="quiet">{L('Simulierte Panne: ', 'Simulated failure: ')}{fault}</p>}
        <Checklist status={status} />
        {stage === 'ready' && count === null && <p className="quiet">{L('Offene Punkte halten einen Testflug nicht auf. So könnt ihr den Ablauf üben.', 'Open points do not hold back a test flight. This way you can practise the routine.')}</p>}
        {count === null ? mine && <button className="big go" disabled={stage !== 'ready'} onClick={() => run(() => post('session/count'))}>{hovering ? L('Schweben', 'Hover') : L('Starten', 'Launch')}</button> : <button className="big stop" onClick={() => run(() => post('session/hold'))}>{L('Countdown anhalten', 'Hold countdown')}</button>}
        {mine && <button onClick={() => run(() => post('session/end'))}>{L('Vom Startplatz nehmen', 'Remove from the pad')}</button>}</>}

      {stage === 'flying' && s && <><h1>{name(s.phase)}</h1><button className="big stop" onClick={() => run(() => post('session/abort'))}>{L('Abbrechen und landen', 'Abort and land')}</button>{payload}</>}
      {real && s && <><h1>{s.connected ? L('Rakete verbunden', 'Rocket connected') : s.age < 0 ? L('Warte auf die Rakete', 'Waiting for the rocket') : L('Verbindung verloren', 'Connection lost')}</h1>
        {s.age < 0 ? <><p>{L('Prüfe der Reihe nach:', 'Check in this order:')}</p><ol className="steps"><li>{L('Ist die Rakete eingeschaltet?', 'Is the rocket switched on?')}</li><li>{L('Bei WLAN: Ist dieser Computer im WLAN der Rakete?', 'Wi-Fi: is this computer in the Wi-Fi of the rocket?')}</li><li>{L('Stimmt die Adresse oder die Geschwindigkeit?', 'Is the address or the speed correct?')}</li></ol></>
          : <ul className="list"><li><Mark kind={!s.connected ? 'bad' : s.loss > 20 ? 'warn' : 'good'} />{s.connected ? `${L('Empfang', 'Reception')}: ${N(100 - s.loss)} %` : L(`Letzte Daten vor ${N(s.age)} s`, `Last data ${N(s.age)} s ago`)}</li>
            <li><Mark kind={s.fix >= 3 ? 'good' : 'warn'} />{L('GPS', 'GPS')}: {s.sats} {L('Satelliten', 'satellites')}</li>
            <li><Mark kind="info" />{s.armed ? L('Motoren scharf', 'Motors armed') : L('Motoren gesichert', 'Motors disarmed')}</li>
            {s.phase && <li><Mark kind="info" />{name(s.phase)}</li>}</ul>}
        <p className="quiet">{L('Nur Anzeige. HopLab sendet keine Startbefehle an echte Raketen.', 'Display only. HopLab sends no launch commands to real rockets.')}</p>
        <Checklist status={status} /><Checklist status={status} after />
        <a className="button" href="#station">{L('Zur Bodenstation', 'Open the ground station')}</a>
        {track.length > 1 && <a className="button" href="/api/session/log.csv" download>{L('Flugdaten (CSV)', 'Flight data (CSV)')}</a>}
        {mine && <button onClick={() => { if (people.length < 2 || confirm(L('Die Verbindung für alle trennen?', 'Disconnect the rocket for everybody?'))) run(() => post('session/end')) }}>{L('Trennen', 'Disconnect')}</button>}</>}

      {over && <><h1 className="result"><Mark kind={res?.ok ? 'good' : stage === 'failed' || !['parachute', 'no-ignition'].includes(res?.outcome ?? '') ? 'bad' : 'warn'} />{L(OUTCOMES[res?.outcome ?? 'error'] ?? 'Ende')}</h1>
        {status?.error && <p className="problem">{status.error}</p>}
        {res?.hover && <dl className="facts"><div><dt>{L('In der Höhe gehalten', 'Held at the height')}</dt><dd>{N(res.hover.time)} s</dd></div><div><dt>{L('Größte Abweichung zur Seite', 'Largest drift to the side')}</dt><dd>{N(res.hover.drift * 100)} cm</dd></div><div><dt>{L('Leine gespannt', 'Tether tight')}</dt><dd>{res.hover.taut > 0 ? `${N(res.hover.taut, 1)} s` : L('nie', 'never')}</dd></div></dl>}
        {res && stage !== 'failed' && <dl className="facts"><div><dt>{L('Gipfelhöhe', 'Apogee')}</dt><dd>{N(res.apogee, 1)} m</dd></div><div><dt>{L('Höchstgeschwindigkeit', 'Top speed')}</dt><dd>{N(res.topSpeed, 1)} m/s</dd></div>
          {res.touchdown > 0 && <><div><dt>{L('Aufsetzen', 'Touchdown')}</dt><dd>{N(res.touchdown, 2)} m/s</dd></div><div><dt>{L('Abstand zum Landepunkt', 'Distance to landing point')}</dt><dd>{res.distance < 10 ? N(res.distance * 100) + ' cm' : N(res.distance) + ' m'}</dd></div></>}
          {res.satellite?.out && <div><dt>{L('Satellit', 'Satellite')}</dt><dd>{L(`${N(res.satellite.distance)} m entfernt, ${N(res.satellite.speed, 1)} m/s`, `${N(res.satellite.distance)} m away, ${N(res.satellite.speed, 1)} m/s`)}</dd></div>}</dl>}
        {track.length > 1 && <div className="replay"><button onClick={() => { if (!playing && (replay ?? 0) >= end) setReplay(0); setPlaying(!playing) }}>{playing ? L('Pause', 'Pause') : L('Flug ansehen', 'Watch flight')}</button>
          <input id="replay" type="range" min={0} max={end} step={0.05} value={replay ?? end} onChange={e => { setPlaying(false); setReplay(+e.target.value) }} aria-label={L('Zeitpunkt', 'Time')} /></div>}
        <Checklist status={status!} after />
        {mine && <button className="big go" disabled={busy || issues.length > 0} onClick={prepare}>{L('Noch einmal fliegen', 'Fly again')}</button>}
        <div className="actions">{payload}<a className="button" href="/api/session/log.csv" download>{L('Flugdaten (CSV)', 'Flight data (CSV)')}</a>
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
      <section className="log"><h2>{L('Ereignisse', 'Events')}</h2><ol ref={box}>{list.map((e, i) => <li key={i} className={e.kind + (replay !== null && e.time > replay ? ' later' : '')} title={why(e)}><time>{N(Math.max(0, e.time), 1)} s</time><span>{say(e)}</span></li>)}{!list.length && <li className="quiet">{L('Noch keine.', 'None yet.')}</li>}</ol></section>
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
