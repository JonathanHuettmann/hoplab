// SPDX-License-Identifier: GPL-3.0-or-later
// Measure: the sensor board on the desk, without a rocket. Live curves, recordings and their evaluation.
import { useEffect, useRef, useState } from 'react'
import { get, post, type Board, type Curve, type HopPart, type Info, type Measurement, type Project, type Remark, type Setting } from './api'
import { Num } from './Inspect'
import { useLang } from './lang'
import { Dialog, setWho, who } from './Projects'
import { Stand } from './Stand'
import { clock, thin, TimeChart, type Point } from './TimeChart'
import { Mark } from './ui'

const KEEP = 600 // seconds of live values
const kind = (device: string) => device.split('_')[0]

/** Asks four times a second for what is new. All browsers look at the same board. */
function useBoard() {
  const [board, setBoard] = useState<Board | null>(null), points = useRef<Point[][]>([]), seen = useRef({ session: -1, next: 0 }), kick = useRef(() => {})
  useEffect(() => {
    let alive = true, id = 0
    const ask = async () => {
      clearTimeout(id)
      try {
        const d = await get<{ state: Board; samples: [number, number, number][]; next: number }>(`measure?session=${seen.current.session}&after=${seen.current.next}`)
        if (!alive) return
        if (d.state.session !== seen.current.session) points.current = []
        seen.current = { session: d.state.session, next: d.next }
        for (const [k, t, v] of d.samples) (points.current[k] ??= []).push([t, v])
        for (const p of points.current) if (p && p.length && p[0][0] < d.state.now - KEEP - 30) p.splice(0, p.findIndex(x => x[0] >= d.state.now - KEEP))
        setBoard(d.state)
      } catch { /* the banner says that HopLab is gone */ }
      if (alive) { clearTimeout(id); id = window.setTimeout(ask, 250) }
    }
    kick.current = ask
    ask()
    return () => { alive = false; clearTimeout(id) }
  }, [])
  return { board, points: points.current, refresh: () => kick.current() }
}

/** Sentences HopLab writes into recordings, which are always in English. */
const REMARKS: Record<string, string> = {
  'connection to the board lost': 'Verbindung zur Platine verloren', 'board connected again': 'Platine wieder verbunden', 'HopLab was closed': 'HopLab wurde beendet',
  'HopLab was interrupted': 'HopLab wurde unterbrochen', 'the recording has reached its largest size, 300 MB': 'Die Aufzeichnung hat ihre größte Größe erreicht, 300 MB', 'the board is unplugged': 'Die Platine ist abgesteckt',
}
function useRemark() {
  const { L } = useLang()
  return (s: string) => L(REMARKS[s] ?? s.replace(/^sensor lost: /, 'Sensor verloren: '), s)
}

export function Measure({ info, project, change, reload: again }: { info: Info; project: Project; change: (p: Partial<Project>) => void; reload: () => Promise<unknown> | void }) {
  const { L } = useLang(), { board, points, refresh } = useBoard()
  const [error, setError] = useState(''), [open, setOpen] = useState(''), [stand, setStand] = useState(location.hash === '#stand'), [list, setList] = useState<Measurement[] | null>(null)
  const run = async (f: () => Promise<unknown>) => { setError(''); try { await f() } catch (e) { setError((e as Error).message) } refresh() }
  const recording = board?.recording?.id ?? ''
  const reload = () => get<Measurement[]>('measurements').then(setList).catch(() => {})
  useEffect(() => { reload() }, [recording])
  if (!board) return <p className="loading">{L('Lädt ...', 'Loading ...')}</p>
  return <div className="measure">
    <aside className="measure-side">
      {board.at ? <BoardPanel {...{ info, board, points, run }} /> : <Connect lan={info.lan} run={run} />}
      {error && <p className="problem" role="alert">{error}</p>}
      {board.at && <Record board={board} run={run} stopped={setOpen} />}
      <section><button id="stand" className="big" aria-pressed={stand && !open} onClick={() => { setOpen(''); setStand(s => !s || !!open) }}>{L('Schubprüfstand', 'Thrust stand')}</button></section>
      <section><h2>{L('Aufzeichnungen', 'Recordings')}</h2>
        {list && !list.length && <p className="quiet">{L('Noch keine. Sie liegen später hier, für das ganze Team.', 'None yet. They will be listed here, for the whole team.')}</p>}
        <ul className="recordings">{list?.map(m => <li key={m.id}><RecordingButton m={m} running={m.id === recording} current={m.id === open} pick={() => setOpen(m.id === open ? '' : m.id)} /></li>)}</ul></section>
    </aside>
    <div className="measure-main">
      {stand && !open ? <Stand {...{ project, change, reload: again }} /> : open ? <Recording key={open} id={open} running={open === recording} close={() => setOpen('')} changed={reload} removed={() => { setOpen(''); reload() }} />
        : board.at ? <LiveCharts board={board} points={points} /> : <Intro stand={() => setStand(true)} />}
    </div>
  </div>
}

function RecordingButton({ m, running, current, pick }: { m: Measurement; running: boolean; current: boolean; pick: () => void }) {
  const { L, lang } = useLang()
  return <button aria-pressed={current} onClick={pick}><b>{m.name}</b><small>{running ? L('läuft gerade', 'running now') : new Date(m.started).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' }) + ' · ' + clock(m.seconds, Math.max(m.seconds, 1))}{m.by && ' · ' + m.by}{m.simulated && ' · ' + L('simuliert', 'simulated')}</small></button>
}

function Intro({ stand }: { stand: () => void }) {
  const { L } = useLang()
  return <div className="measure-intro">
    <h1>{L('Messen ohne Rakete', 'Measure without a rocket')}</h1>
    <p>{L('Eine kleine Platine und ein Sensor reichen für ein Messgerät mit Livekurven und Aufzeichnung.', 'A small board and one sensor make a measuring instrument with live curves and recordings.')}</p>
    <ol className="steps">
      <li><h3>{L('Platine und Sensor', 'Board and sensor')}</h3><p>{L('Adafruit QT Py RP2040, ein Sensor aus der Bibliothek und ein Kabel STEMMA QT / Qwiic. Kein Löten.', 'Adafruit QT Py RP2040, a sensor from the library and a STEMMA QT / Qwiic cable. No soldering.')}</p></li>
      <li><h3>{L('Programm aufspielen', 'Put the program on it')}</h3><p>{L('BOOT halten, Platine einstecken, Datei auf das Laufwerk RPI-RP2 ziehen.', 'Hold BOOT, plug the board in, drag the file onto the drive RPI-RP2.')}</p>
        <p className="files"><a href="/api/firmware/sensor-board-qtpy.uf2" download="sensor-board-qtpy.uf2">sensor-board-qtpy.uf2</a><a href="/api/firmware/sensor-board-pico.uf2" download="sensor-board-pico.uf2">sensor-board-pico.uf2</a></p></li>
      <li><h3>{L('Verbinden', 'Connect')}</h3><p>{L('Links den USB-Anschluss wählen. Bekannte Sensoren erkennt die Platine von selbst.', 'Choose the USB port on the left. The board finds known sensors by itself.')}</p></li>
    </ol>
    <p className="quiet">{L('Eigene Arduino-Programme gehen auch: Jede Zeile wie „temp=21.5“ mit 115200 Baud wird zur Kurve.', 'Your own Arduino programs work too: every line such as "temp=21.5" at 115200 baud becomes a curve.')}</p>
    <h3>{L('Schubprüfstand', 'Thrust stand')}</h3>
    <p>{L('Misst mit einer Wägezelle, was ein Propeller wirklich zieht, und übernimmt das Ergebnis in die Simulation.', 'Measures with a load cell what one propeller really pulls, and puts the result into the simulation.')}</p>
    <p><button onClick={stand}>{L('Prüfstand öffnen', 'Open the thrust stand')}</button></p>
  </div>
}

function Connect({ lan, run }: { lan: boolean; run: (f: () => Promise<unknown>) => void }) {
  const { L } = useLang(), [ports, setPorts] = useState<string[] | null>(null), remote = lan && !['localhost', '127.0.0.1'].includes(location.hostname)
  const look = () => get<string[]>('ports').then(l => setPorts(l.filter(p => !/\/tty\.|\/ttyS\d/.test(p)))).catch(() => setPorts([]))
  useEffect(() => { look(); const id = setInterval(look, 3000); return () => clearInterval(id) }, [])
  return <section className="connect"><h2>{L('Sensorplatine verbinden', 'Connect a sensor board')}</h2>
    {remote && <p className="quiet">{L(`Sie steckt an dem Rechner, auf dem HopLab läuft (${location.hostname}).`, `It is plugged into the computer HopLab runs on (${location.hostname}).`)}</p>}
    {ports?.map(p => <button key={p} onClick={() => run(() => post('measure/connect', { port: p }))}>{p}</button>)}
    {ports?.length === 0 && <p className="quiet ok-line"><Mark kind="busy" /><span>{L('Kein USB-Gerät gefunden. Neue erscheinen hier von selbst.', 'No USB device found. New ones appear here by themselves.')}</span></p>}
    <button id="pretend" onClick={() => run(() => post('measure/connect', { pretend: true }))}>{L('Ohne Hardware ausprobieren', 'Try it without hardware')}</button>
  </section>
}

function BoardPanel({ info, board, points, run }: { info: Info; board: Board; points: Point[][]; run: (f: () => Promise<unknown>) => void }) {
  const { L } = useLang(), remark = useRemark(), known = info.parts.filter(p => p.driver && p.library)
  const names = (driver: string) => known.filter(p => p.driver === driver).map(p => L(p.name)).join(' / ') || driver
  const drivers = [...new Set(known.map(p => p.driver!))], kinds = [...new Set([...board.found.map(kind), ...board.missing])]
  const add = (d: string) => run(() => post('measure/sensors', { list: [...kinds.filter(k => !(d === 'adxl375' && k === 'adxl343') && !(d === 'adxl343' && k === 'adxl375')), d] }))
  const quiet = board.open && !board.channels.length
  return <section><h2>{L('Sensorplatine', 'Sensor board')}</h2>
    <p className="ok-line"><Mark kind={!board.open ? 'bad' : quiet ? 'busy' : board.pretend ? 'warn' : 'good'} /><span>{board.pretend ? L('Simulierte Platine, die Werte sind erfunden.', 'Simulated board, the values are invented.') : board.open ? <>{board.board || L('Verbunden', 'Connected')} <small>{board.at}</small></> : remark(board.error) || L('Getrennt', 'Disconnected')}</span></p>
    {!board.open && <p className="quiet">{L('HopLab verbindet sich von selbst wieder.', 'HopLab reconnects by itself.')}</p>}
    {quiet && <p className="quiet">{L('Noch keine Werte. Bleibt das so: Ist das Programm auf der Platine, und steckt ein Sensor daran?', 'No values yet. If it stays like this: is the program on the board, and is a sensor connected?')}</p>}
    <ul className="devices">{board.found.map(d => <Device key={d} {...{ d, board, points, run }} name={names(kind(d)) + (d.includes('_') ? ` (${d.split('_')[1]})` : '')} part={known.find(p => p.driver === kind(d))} />)}
      {board.missing.map(d => <li key={d} className="ok-line"><Mark kind="warn" /><span>{names(d)}: {L('nicht gefunden', 'not found')}</span></li>)}</ul>
    <label className="field" htmlFor="add-sensor">{L('Sensor fehlt?', 'Sensor missing?')}
      <select id="add-sensor" value="" onChange={e => add(e.target.value)}><option value="" disabled>{L('Von Hand hinzufügen', 'Add it by hand')}</option>{drivers.filter(d => !kinds.includes(d)).map(d => [d, names(d)]).sort((a, b) => a[1].localeCompare(b[1])).map(([d, n]) => <option key={d} value={d}>{n}</option>)}</select></label>
    <div className="actions">{board.wanted.length > 0 && <button onClick={() => run(() => post('measure/sensors', { list: [] }))}>{L('Automatisch erkennen', 'Detect automatically')}</button>}
      {!board.recording && <button onClick={() => run(() => post('measure/end'))}>{L('Trennen', 'Disconnect')}</button>}</div>
  </section>
}

function Device({ d, name, part, board, points, run }: { d: string; name: string; part?: HopPart; board: Board; points: Point[][]; run: (f: () => Promise<unknown>) => void }) {
  const { L } = useLang(), load = part?.settings.some(s => s.id === 'scale')
  const set = (id: string, value: number) => run(() => post('measure/set', { id: d + '.' + id, value }))
  const raw = board.channels.findIndex(c => c.id === d + '.counts'), scaled = Number(board.settings[d + '.scale'] ?? 0) !== 0
  if (!part?.settings.length) return <li>{name}</li>
  return <li><details open={load && !scaled ? true : undefined}><summary>{name}</summary>
    {part.settings.filter(s => s.id !== 'scale').map(s => <BoardSetting key={s.id} id={d + '-' + s.id} s={s} value={board.settings[d + '.' + s.id]} set={v => set(s.id, v)} />)}
    {load && (scaled ? <div className="row"><span className="quiet">{L('Kalibriert', 'Calibrated')}: {board.settings[d + '.scale']} / N</span><button onClick={() => set('scale', 0)}>{L('Neu kalibrieren', 'Calibrate again')}</button></div>
      : raw >= 0 && <Calibrate points={points[raw] ?? []} now={board.now} set={v => set('scale', v)} />)}
  </details></li>
}

function BoardSetting({ id, s, value, set }: { id: string; s: Setting; value?: string; set: (v: number) => void }) {
  const { L } = useLang(), now = Number(value ?? s.default), later = useRef(0), [mine, setMine] = useState<number | null>(null)
  useEffect(() => setMine(null), [value])
  if (s.type === 'choice') return <label className="field" htmlFor={id}>{L(s.name)}<select id={id} value={String(now)} onChange={e => set(+e.target.value)}>{s.options?.map(o => <option key={o.value} value={o.value}>{L(o.name) || o.value}</option>)}</select></label>
  return <Num id={id} label={L(s.name)} unit={s.unit} min={s.min} max={s.max} step={s.step || 1} value={mine ?? now} onChange={v => { setMine(v); clearTimeout(later.current); later.current = window.setTimeout(() => set(v), 600) }} />
}

/** A load cell needs one known weight. The board takes the load at its start as zero. */
function Calibrate({ points, now, set }: { points: Point[]; now: number; set: (scale: number) => void }) {
  const { L, N } = useLang(), [grams, setGrams] = useState(500)
  const last = points.filter(p => p[0] > now - 2).map(p => p[1]), mean = last.reduce((a, b) => a + b, 0) / (last.length || 1)
  const spread = Math.max(...last) - Math.min(...last), steady = last.length >= 5 && Math.abs(mean) > 200 && spread < Math.abs(mean) * 0.05
  return <div className="calibrate"><p>{L('Kalibrieren: bekanntes Gewicht auflegen und kurz warten.', 'Calibrate: put a known weight on it and wait a moment.')}</p>
    <Num id="calibrate-g" label={L('Gewicht', 'Weight')} unit="g" min={1} max={100000} step={1} value={grams} onChange={setGrams} />
    <button className="go" disabled={!steady} onClick={() => set(+(mean / (grams / 1000 * 9.80665)).toPrecision(6))}>{L('Übernehmen', 'Apply')}</button>
    <p className="quiet">{L('Rohwert', 'Raw value')}: {N(mean)}{!steady && ' · ' + L('noch zu klein oder unruhig', 'still too small or unsteady')}</p></div>
}

function Record({ board, run, stopped }: { board: Board; run: (f: () => Promise<unknown>) => void; stopped: (id: string) => void }) {
  const { L, N, lang } = useLang(), r = board.recording
  const [name, setName] = useState(''), [by, setBy] = useState(who), [note, setNote] = useState(''), [text, setText] = useState('')
  const fallback = L('Messung vom ', 'Measurement ') + new Date().toLocaleString(lang, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  if (r) return <section className="recording"><h2><i aria-hidden="true" />{L('Zeichnet auf', 'Recording')}</h2>
    <p><b>{r.name}</b>{r.by && <small> {r.by}</small>}</p>
    <p className="time"><strong>{clock(r.seconds, 121)}</strong> <span>{N(r.count)} {L('Werte', 'values')}</span></p>
    <form className="row" onSubmit={e => { e.preventDefault(); run(() => post('measure/mark', { text })); setText('') }}>
      <input id="mark-text" aria-label={L('Was passiert gerade?', 'What is happening?')} placeholder={L('Was passiert gerade?', 'What is happening?')} value={text} maxLength={200} autoComplete="off" onChange={e => setText(e.target.value)} /><button>{L('Merken', 'Mark')}</button></form>
    <button className="stop big" onClick={() => run(async () => stopped(await post<string>('measure/stop')))}>{L('Aufzeichnung beenden', 'Stop recording')}</button>
    <p className="quiet">{L('Läuft auf dem HopLab-Rechner weiter, auch wenn du diese Seite schließt.', 'Continues on the HopLab computer even if you close this page.')}</p>
  </section>
  return <section><h2>{L('Aufzeichnen', 'Record')}</h2>
    <form className="connect" onSubmit={e => { e.preventDefault(); setWho(by.trim()); run(async () => { await post('measure/record', { name: name.trim() || fallback, by, note }); setName(''); setNote('') }) }}>
      <label className="field" htmlFor="rec-name">{L('Name', 'Name')}<input id="rec-name" value={name} maxLength={80} placeholder={fallback} autoComplete="off" onChange={e => setName(e.target.value)} /></label>
      <details><summary>{L('Wer und wie', 'Who and how')}</summary>
        <label className="field" htmlFor="rec-by">{L('Dein Name', 'Your name')}<input id="rec-by" value={by} maxLength={40} autoComplete="given-name" onChange={e => setBy(e.target.value)} /></label>
        <label className="field" htmlFor="rec-note">{L('Aufbau, Ort, Besonderheiten', 'Setup, place, remarks')}<textarea id="rec-note" value={note} maxLength={4000} rows={3} onChange={e => setNote(e.target.value)} /></label></details>
      <button className="go big" disabled={!board.channels.length}>{L('Aufzeichnung starten', 'Start recording')}</button>
    </form></section>
}

function LiveCharts({ board, points }: { board: Board; points: Point[][] }) {
  const { L } = useLang(), [span, setSpan] = useState(60), [cursor, setCursor] = useState<number | null>(null), now = board.now, r = board.recording
  const marks = r?.marks.map(m => ({ t: r.start + m.t - now, text: m.text }))
  // Values that stopped long ago make room, for example the raw value of a load cell after its calibration
  const shown = board.channels.map((c, k) => ({ c, k })).filter(({ c }) => c.age < Math.max(span, c.every * 6) && c.age < KEEP)
  return <>
    <div className="measure-head"><h1>{L('Live', 'Live')}</h1><div className="segments" role="group" aria-label={L('Zeitraum', 'Time range')}>{[[30, '30 s'], [60, '1 min'], [KEEP, '10 min']].map(([s, n]) => <button key={s} aria-pressed={span === s} onClick={() => setSpan(+s)}>{n}</button>)}</div></div>
    {!shown.length && <p className="quiet">{L('Wartet auf Messwerte ...', 'Waiting for values ...')}</p>}
    <div className="tcharts">{shown.map(({ c, k }) => {
      const all = points[k] ?? [], first = all.findIndex(p => p[0] >= now - span)
      const part = thin(first < 0 ? [] : all.slice(first), span / 400).map(([t, v]): Point => [t - now, v])
      return <TimeChart key={c.id} title={L(c.name)} sub={c.sensor} unit={c.unit} digits={c.digits} points={part} from={-span} to={0} every={Math.max(c.every, span / 400)} marks={marks} cursor={cursor} onCursor={setCursor} value={{ v: c.last, old: c.age > Math.max(5, c.every * 6) }} />
    })}</div>
  </>
}

function Recording({ id, running, close, changed, removed }: { id: string; running: boolean; close: () => void; changed: () => void; removed: () => void }) {
  const { L, N, lang } = useLang(), remark = useRemark()
  const [d, setD] = useState<{ meta: Measurement; curves: Curve[] } | null>(null), [section, setSection] = useState<[number, number] | null>(null), [error, setError] = useState(''), [cursor, setCursor] = useState<number | null>(null), [busy, setBusy] = useState(false), [edit, setEdit] = useState(false)
  useEffect(() => {
    let alive = true, timer = 0
    const load = async () => {
      setBusy(true)
      try { const r = await get<typeof d>(`measurements/${id}?steps=900` + (section ? `&from=${section[0]}&to=${section[1]}` : '')); if (alive) { setD(r); setError('') } } catch (e) { if (alive) setError((e as Error).message) }
      if (alive) { setBusy(false); if (running && !section) timer = window.setTimeout(load, 2000) }
    }
    load()
    return () => { alive = false; clearTimeout(timer) }
  }, [id, section, running])
  if (!d) return error ? <p className="problem" role="alert">{error}</p> : <p className="loading">{L('Lädt ...', 'Loading ...')}</p>
  const m = d.meta, from = section?.[0] ?? 0, to = section?.[1] ?? Math.max(m.seconds, 1), all = Math.max(m.seconds, 1), file = (n: string) => `/api/measurements/${id}/${n}?lang=${lang}`
  const own = (r: Remark) => <li key={r.t + r.text} className={r.auto ? 'quiet' : ''}><button className="link" onClick={() => setSection([Math.max(0, r.t - all / 40), Math.min(all, r.t + all / 40)])}><time>{clock(r.t, Math.max(all, 121))}</time> {r.auto ? remark(r.text) : r.text}</button></li>
  return <>
    <div className="measure-head"><div><h1>{m.name}</h1><p className="quiet">{new Date(m.started).toLocaleString(lang, { dateStyle: 'long', timeStyle: 'medium' })}, {L('Dauer', 'duration')} {clock(m.seconds, Math.max(m.seconds, 1))}{m.by && ', ' + m.by}</p></div>
      <div className="actions"><a className="button go" href={file('all.zip')} download>{L('Alles als ZIP', 'Everything as ZIP')}</a><a className="button" href={file('spreadsheet.csv')} download>{L('Tabelle für Excel', 'Spreadsheet')}</a><button onClick={close}>{L('Zurück zu Live', 'Back to live')}</button></div></div>
    {m.simulated && <p className="ok-line"><Mark kind="warn" />{L('Diese Werte sind simuliert, nicht gemessen.', 'These values are simulated, not measured.')}</p>}
    {m.stopped && <p className="ok-line"><Mark kind="info" />{remark(m.stopped)}</p>}
    {m.note && <p className="note-text">{m.note}</p>}
    {error && <p className="problem" role="alert">{error}</p>}
    <div className="row section-row">{section ? <><span>{L('Ausschnitt', 'Section')} {clock(from, to - from)} {L('bis', 'to')} {clock(to, to - from)}</span><button onClick={() => setSection(null)}>{L('Ganze Aufzeichnung zeigen', 'Show the whole recording')}</button></> : <span className="quiet">{L('Mit der Maus über einen Bereich ziehen, um ihn zu vergrößern.', 'Drag across a section to enlarge it.')}</span>}</div>
    <div className={'tcharts' + (busy && section ? ' busy' : '')}>{d.curves.map(c => <TimeChart key={c.id} title={L(c.name)} sub={c.sensor} unit={c.unit} digits={c.digits} points={c.points} from={from} to={to}
      every={Math.max((to - from) / 900, (to - from) / Math.max(c.count, 1))} marks={m.marks} cursor={cursor} onCursor={setCursor} onPick={(a, b) => setSection([a, b])} />)}</div>
    <h2>{section ? L('Werte im Ausschnitt', 'Values in this section') : L('Werte', 'Values')}</h2>
    <div className="scroll"><table className="flights stats"><thead><tr><th>{L('Messwert', 'Value')}</th><th>{L('Mittel', 'Mean')}</th><th>{L('Kleinster', 'Lowest')}</th><th>{L('Größter', 'Highest')}</th><th>{L('Streuung', 'Spread')}<small>SD</small></th><th>{L('Anzahl', 'Count')}</th></tr></thead>
      <tbody>{d.curves.map(c => <tr key={c.id}><td><b>{L(c.name)}</b>{c.unit && ` in ${c.unit}`} <small>{c.sensor}</small></td>{c.count ? <><td>{N(c.mean, c.digits)}</td><td>{N(c.min, c.digits)}</td><td>{N(c.max, c.digits)}</td><td>{N(c.sd, c.digits + 1)}</td></> : <><td>-</td><td>-</td><td>-</td><td>-</td></>}<td>{N(c.count)}</td></tr>)}</tbody></table></div>
    {m.marks.length > 0 && <><h2>{L('Notizen zum Verlauf', 'Marks')}</h2><ol className="marks">{m.marks.map(own)}</ol></>}
    {!running && <div className="actions"><button onClick={() => setEdit(true)}>{L('Name und Notiz ändern', 'Change name and note')}</button>
      <button onClick={() => { if (confirm(L(`„${m.name}“ für das ganze Team entfernen?`, `Remove "${m.name}" for the whole team?`))) post('measurements/remove', { id }).then(removed).catch(e => setError(e.message)) }}>{L('Entfernen', 'Remove')}</button></div>}
    {edit && <Edit m={m} close={() => setEdit(false)} done={(name, note) => { setD({ ...d, meta: { ...m, name, note } }); setEdit(false); changed() }} />}
  </>
}

function Edit({ m, close, done }: { m: Measurement; close: () => void; done: (name: string, note: string) => void }) {
  const { L } = useLang(), [name, setName] = useState(m.name), [note, setNote] = useState(m.note), [error, setError] = useState('')
  return <Dialog title={L('Aufzeichnung ändern', 'Change the recording')} close={close}><form onSubmit={e => { e.preventDefault(); post('measurements/change', { id: m.id, name, note }).then(() => done(name.trim(), note.trim())).catch(e => setError(e.message)) }}>
    <label className="field" htmlFor="edit-name">{L('Name', 'Name')}<input id="edit-name" value={name} maxLength={80} required onChange={e => setName(e.target.value)} /></label>
    <label className="field" htmlFor="edit-note">{L('Aufbau, Ort, Besonderheiten', 'Setup, place, remarks')}<textarea id="edit-note" value={note} maxLength={4000} rows={6} onChange={e => setNote(e.target.value)} /></label>
    {error && <p className="problem" role="alert">{error}</p>}
    <div className="actions"><button className="go">{L('Speichern', 'Save')}</button></div></form></Dialog>
}
