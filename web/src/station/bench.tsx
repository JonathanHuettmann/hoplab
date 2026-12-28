// SPDX-License-Identifier: GPL-3.0-or-later
// The flight controller on the bench: is it healthy, is it calibrated, are its settings right?
import { useEffect, useMemo, useRef, useState } from 'react'
import { get, post, save, type Text } from '../api'
import { useLang } from '../lang'
import { payloadOf } from '../make/plan'
import { parameters } from '../make/wiring'
import { kitOf, moduleName } from '../project'
import { Mark } from '../ui'
import { useStation } from './data'
import { readParams } from './params'
import { useSay, type PaneProps } from './panes'

type Kind = 'good' | 'warn' | 'bad' | 'info' | 'wait'
type Bench = { problem: string; read: number; count: number; reading: boolean; failed: string; pose: number; fetch: { id: number; size: number; have: number; rate: number; done: boolean; problem: string } | null }
export function useBench(on: boolean) {
  const [b, set] = useState<Bench | null>(null), id = useStation()?.id
  useEffect(() => {
    if (!on) { set(null); return }
    let alive = true, timer = 0
    const ask = async () => { const d = await get<Bench>('controller').catch(() => null); if (alive) { set(d); timer = window.setTimeout(ask, 500) } }
    ask()
    return () => { alive = false; clearTimeout(timer) }
  }, [on, id])
  return b
}

const T = (de: string, en: string): Text => ({ de, en })
/** Bits of SYS_STATUS, see MAV_SYS_STATUS_SENSOR */
const SENSORS: [bit: number, name: Text][] = [[0, T('Kreisel', 'Gyroscope')], [1, T('Beschleunigungsmesser', 'Accelerometer')], [2, T('Kompass', 'Compass')], [3, T('Luftdruckmesser', 'Air pressure sensor')], [8, T('Abstandssensor', 'Range sensor')], [24, T('Speicherkarte', 'Memory card')]]
const has = (v: number | undefined, bit: number) => v !== undefined && Math.floor(v / 2 ** bit) % 2 === 1

export function CheckPane() {
  const s = useStation(), { L, N } = useLang(), say = useSay(), bench = useBench(s.live), [error, setError] = useState(''), [asked, setAsked] = useState<number | null>(null)
  const v = (k: string) => s.values.get(k)?.value, rows: [Kind, string][] = [], st = s.state
  if (s.live && st) rows.push([!st.connected ? 'bad' : st.loss > 20 ? 'warn' : 'good', st.connected ? L(`Empfang ${N(100 - st.loss)} %`, `Reception ${N(100 - st.loss)} %`) : L('Keine Verbindung', 'No connection')])
  if (s.live && s.real && st?.connected) {
    const hears = st.echo >= 0 && st.echo < 3.5
    rows.push([hears ? 'good' : 'warn', hears ? L(`Die Rakete hört euch, ${N(st.delay * 1000)} ms`, `The rocket hears you, ${N(st.delay * 1000)} ms`) : L('Die Rakete hört euch nicht', 'The rocket does not hear you')])
    if (st.key) rows.push([st.key === 'ours' ? 'good' : st.key === 'none' ? 'warn' : 'bad', st.key === 'ours' ? L('Gehorcht nur euch', 'Obeys only you') : st.key === 'none' ? L('Gehorcht jedem im Funknetz', 'Obeys everybody in the radio network') : L('Gehorcht einem anderen Schlüssel', 'Obeys a different key')])
  }
  const [there, health] = [v('SYS_STATUS.onboard_control_sensors_enabled'), v('SYS_STATUS.onboard_control_sensors_health')]
  for (const [bit, name] of SENSORS) if (has(there, bit)) rows.push([has(health, bit) ? 'good' : 'bad', L(name) + (has(health, bit) ? '' : L(': Störung', ': fault'))])
  if (there !== undefined && !has(there, 8)) rows.push(['info', L('Kein Abstandssensor gemeldet', 'No range sensor reported')])
  const fix = v('GPS_RAW_INT.fix_type') ?? v('GPS 0.Status'), sats = v('GPS_RAW_INT.satellites_visible') ?? v('GPS 0.NSats'), blur = v('GPS_RAW_INT.eph'), hdop = blur !== undefined ? blur / 100 : v('GPS 0.HDop')
  if (fix !== undefined) rows.push([fix >= 3 && (sats ?? 0) >= 6 && (hdop ?? 99) < 2 ? 'good' : fix >= 3 ? 'warn' : 'bad', L(`GPS: ${N(sats ?? 0)} Satelliten${hdop !== undefined && hdop < 50 ? `, HDOP ${N(hdop, 1)}` : ''}`, `GPS: ${N(sats ?? 0)} satellites${hdop !== undefined && hdop < 50 ? `, HDOP ${N(hdop, 1)}` : ''}`)])
  const cells = kitOf(s.info.parts, s.project.rocket).battery?.battery?.cells ?? 4, volts = st?.volts || (v('SYS_STATUS.voltage_battery') ?? 0) / 1000 || v('BAT 0.Volt') || 0, each = volts / cells, flying = st ? st.armed : has(v('HEARTBEAT.base_mode'), 7), low = flying ? [3.3, 3.5] : [3.5, 4]
  if (volts > 1) rows.push([each > 4.3 || each < low[0] ? 'bad' : each < low[1] ? 'warn' : 'good', L(`Akku: ${N(volts, 1)} V, ${N(each, 2)} V je Zelle`, `Battery: ${N(volts, 1)} V, ${N(each, 2)} V per cell`) + (each < low[0] ? L(', leer', ', empty') : each < low[1] ? flying ? L(', fast leer', ', nearly empty') : L(', nicht voll', ', not full') : '')])
  const worst = Math.max(...['EKF_STATUS_REPORT.velocity_variance', 'EKF_STATUS_REPORT.pos_horiz_variance', 'EKF_STATUS_REPORT.pos_vert_variance', 'EKF_STATUS_REPORT.compass_variance'].map(k => v(k) ?? -1))
  if (worst >= 0) rows.push([worst > 0.8 ? 'bad' : worst > 0.5 ? 'warn' : 'good', L('Lage und Position ', 'Attitude and position ') + (worst > 0.5 ? L('unsicher', 'uncertain') : L('stimmen überein', 'agree'))])
  const armed = v('HEARTBEAT.base_mode')
  if (st || armed !== undefined) rows.push(['info', (st ? st.armed : has(armed, 7)) ? L('Motoren scharf', 'Motors armed') : L('Motoren gesichert', 'Motors disarmed')])
  // What the flight controller itself complains about
  const now = s.at ?? s.now, texts = new Map<string, number>()
  for (const e of s.events) if (/^(PreArm|Arm): /.test(e.text) && (e.at ?? e.time) <= now && (s.live ? now - (e.at ?? e.time) < 35 : true)) texts.set(e.text.replace(/^\w+: /, ''), e.at ?? e.time)
  const ready = has(health, 28)
  const ask = async () => { setError(''); setAsked(null); try { await post('controller/do/check'); setAsked(s.now) } catch (e) { setError((e as Error).message) } }
  if (!rows.length) return <p className="pane-empty">{L('Noch keine Daten.', 'No data yet.')}</p>
  return <div className="scroll-pane"><ul className="list">{rows.map(([k, t], i) => <li key={i}><Mark kind={k} />{t}</li>)}</ul>
    <h3>{L('Selbsttest des Flugreglers', 'Self-test of the flight controller')}</h3>
    {health !== undefined && <p className="ok-line"><Mark kind={ready ? 'good' : 'warn'} />{ready ? L('Keine Einwände', 'No objections') : L('Noch nicht startklar', 'Not ready yet')}</p>}
    {texts.size > 0 && <ul className="list">{[...texts.keys()].map(t => <li key={t}><Mark kind="bad" />{say({ time: 0, kind: 'message', text: t, height: 0 })}</li>)}</ul>}
    {s.live && <div className="actions"><button onClick={ask} disabled={!!bench?.problem || !s.mine}>{L('Jetzt prüfen', 'Check now')}</button></div>}
    {asked !== null && !texts.size && <p className="quiet">{L('Geprüft. Einwände stehen hier und unter Ereignisse.', 'Checked. Objections appear here and under events.')}</p>}
    {error && <p className="problem">{error}</p>}
    <p className="quiet">{L('Hilft beim Suchen von Fehlern. Es ist keine Startfreigabe.', 'Helps to find faults. It is not a clearance to launch.')}</p></div>
}

const POSES: Text[] = [T('Aufrecht hinstellen, wie auf dem Startplatz', 'Stand it upright, as on the pad'), T('Hinlegen, linke Seite nach unten', 'Lay it down, left side down'), T('Hinlegen, rechte Seite nach unten', 'Lay it down, right side down'), T('Hinlegen, Vorderseite nach unten', 'Lay it down, front side down'), T('Hinlegen, Vorderseite nach oben', 'Lay it down, front side up'), T('Auf den Kopf stellen, Spitze nach unten', 'Turn it upside down, nose down')]

export function Calibrate() {
  const s = useStation(), { L, N } = useLang(), bench = useBench(s.live && s.real), [busy, setBusy] = useState(''), [note, setNote] = useState<{ ok: boolean; text: string } | null>(null), [six, setSix] = useState(false), [turning, setTurning] = useState(false)
  const off = !s.live || !s.real ? L('Dafür muss ein echter Flugregler verbunden sein: „Echte Rakete verbinden“, oben rechts.', 'This needs a real flight controller: "Connect a real rocket", at the top right.') : !s.mine ? L('Dafür brauchst du die Startberechtigung.', 'This needs launch control.') : bench?.problem === 'not while the motors are armed' ? L('Nicht, solange die Motoren scharf sind.', 'Not while the motors are armed.') : bench?.problem ?? ''
  const run = async (what: string, done?: string) => { setBusy(what); setNote(null); try { await post('controller/do/' + what); if (done) setNote({ ok: true, text: done }); return true } catch (e) { setNote({ ok: false, text: (e as Error).message }); return false } finally { setBusy('') } }
  // The end of the six positions and of the compass turn comes as a message or value
  const last = s.events.filter(e => /^Calibration (successful|FAILED|cancelled)/i.test(e.text)).at(-1), seen = useRef(last)
  useEffect(() => { if (last && last !== seen.current) { seen.current = last; if (six) { setSix(false); setNote({ ok: /successful/i.test(last.text), text: /successful/i.test(last.text) ? L('Beschleunigungsmesser fertig. Jetzt neu starten.', 'Accelerometer done. Restart now.') : L('Das hat nicht geklappt. Bitte noch einmal.', 'That did not work. Please try again.') }) } } }, [last]) // eslint-disable-line
  const progress = [...s.values.values()].filter(v => /^MAG_CAL_PROGRESS.*completion_pct$/.test(v.key) && v.age < 5), reports = [...s.values.values()].filter(v => /^MAG_CAL_REPORT.*cal_status$/.test(v.key) && v.age < 4)
  useEffect(() => { if (turning && reports.length && !progress.length) { setTurning(false); const ok = reports.every(r => r.value === 4); setNote({ ok, text: ok ? L('Kompass fertig. Jetzt neu starten.', 'Compass done. Restart now.') : L('Der Kompass hat es nicht geschafft. Weiter weg von Metall noch einmal versuchen.', 'The compass did not manage. Try again further away from metal.') }) } }, [reports.length, progress.length, turning]) // eslint-disable-line
  const button = (what: string, label: string, done: string) => <button disabled={!!off || !!busy || six || turning} onClick={() => run(what, done)}>{busy === what ? L('Läuft ...', 'Running ...') : label}</button>
  return <div className="scroll-pane bench">
    {off && <p className="ok-line"><Mark kind="info" />{off}</p>}
    <p className="warning"><b>{L('Propeller ab, Motor raus. ', 'Propellers off, motor out. ')}</b>{L('Vorn ist beim OddityRC H743 die Seite mit der USB-Buchse, nicht der Pfeil. Oben ist der große Prozessor.', 'On the OddityRC H743 the side with the USB socket is the front, not the arrow. The big processor is on top.')}</p>
    <ol>
      <li><b>{L('Kreisel', 'Gyroscope')}</b><span>{L('Rakete ruhig stehen lassen.', 'Leave the rocket standing still.')}</span>{button('gyro', L('Kalibrieren', 'Calibrate'), L('Kreisel fertig.', 'Gyroscope done.'))}</li>
      <li><b>{L('Beschleunigungsmesser', 'Accelerometer')}</b><span>{L('Sechs Lagen nacheinander.', 'Six positions, one after the other.')}</span>
        {!six ? <button disabled={!!off || !!busy || turning} onClick={() => run('accelerometer').then(ok => setSix(ok))}>{L('Anfangen', 'Begin')}</button>
          : bench?.pose ? <div className="pose"><strong>{bench.pose}/6 {L(POSES[bench.pose - 1])}</strong><button className="go" disabled={!!busy} onClick={() => run('pose')}>{L('Liegt so, weiter', 'It does, go on')}</button></div> : <small>{L('Messung läuft, nicht bewegen ...', 'Measuring, do not move ...')}</small>}</li>
      <li><b>{L('Waagerechte', 'Level')}</b><span>{L('Rakete genau senkrecht stellen, mit der Wasserwaage prüfen.', 'Stand the rocket exactly upright, check with a spirit level.')}</span>{button('level', L('Übernehmen', 'Take this as level'), L('Waagerechte übernommen.', 'Level is set.'))}</li>
      <li><b>{L('Kompass', 'Compass')}</b><span>{L('Draußen, weg von Metall. Rakete langsam um alle Achsen drehen, bis 100 % erreicht sind.', 'Outside, away from metal. Turn the rocket slowly about all axes until 100 % is reached.')}</span>
        {!turning ? <button disabled={!!off || !!busy || six} onClick={() => run('compass').then(ok => setTurning(ok))}>{L('Anfangen', 'Begin')}</button>
          : <div className="pose">{progress.map((p, i) => <label key={p.key}>{L('Kompass', 'Compass')} {i + 1}<progress max={100} value={p.value} /> {N(p.value)} %</label>)}<button onClick={() => { setTurning(false); run('compass-stop') }}>{L('Abbrechen', 'Cancel')}</button></div>}</li>
      <li><b>{L('Neu starten', 'Restart')}</b><span>{L('Nach Beschleunigungsmesser und Kompass nötig.', 'Needed after accelerometer and compass.')}</span>{button('restart', L('Flugregler neu starten', 'Restart the flight controller'), L('Startet neu, die Verbindung kommt gleich zurück.', 'Restarting, the connection comes back in a moment.'))}</li>
    </ol>
    {note && <p className={note.ok ? 'ok-line' : 'problem'} role="status">{note.ok && <Mark kind="good" />}{note.text}</p>}
  </div>
}

type About = { n?: string; d?: string; u?: string; r?: [number, number]; v?: Record<string, string>; b?: Record<string, string>; x?: number | boolean; l?: number | boolean }
type Param = { value: number; whole: boolean }
let about: Promise<Record<string, About>> | null = null
const equal = (a: number, b: number) => Math.abs(a - b) <= 1e-5 * Math.max(1e-3, Math.abs(a), Math.abs(b))
const plain = (v: number) => String(+v.toPrecision(7))

export function Settings({ height }: PaneProps) {
  const s = useStation(), { L, N } = useLang(), bench = useBench(s.live), [list, setList] = useState<Record<string, Param>>({}), [texts, setTexts] = useState<Record<string, About>>({})
  const [find, setFind] = useState(''), [other, setOther] = useState<{ name: string; values: Record<string, number> } | null>(null), [only, setOnly] = useState(false), [edit, setEdit] = useState<{ name: string; value: string } | null>(null)
  const [error, setError] = useState(''), [busy, setBusy] = useState(''), [restart, setRestart] = useState(false), file = useRef<HTMLInputElement>(null)
  useEffect(() => { about ??= fetch('/api/controller/about').then(r => r.json()).catch(() => { about = null; return {} }); about.then(setTexts) }, [])
  const load = () => get<{ list: Record<string, Param> | null }>('controller/settings').then(d => setList(d.list ?? {})).catch(e => setError(e.message))
  useEffect(() => { setList({}); setRestart(false) }, [s.id])
  useEffect(() => { if (s.live && bench && !bench.reading && bench.read > 0) load() }, [s.live, bench?.reading, bench?.read]) // eslint-disable-line
  const all = useMemo<Record<string, Param>>(() => (s.live ? list : Object.fromEntries(Object.entries(s.recorded?.settings ?? {}).map(([k, v]) => [k, { value: v, whole: false }]))), [s.live, list, s.recorded])
  const differs = (n: string) => !!other && n in other.values && (!all[n] || !equal(all[n].value, other.values[n]))
  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  const names = useMemo(() => [...new Set([...Object.keys(all), ...(only && other ? Object.keys(other.values) : [])])].sort().filter(n => (!only || differs(n)) && words.every(w => (n + ' ' + (texts[n]?.n ?? '') + ' ' + (texts[n]?.d ?? '')).toLowerCase().includes(w))), [all, other, only, find, texts]) // eslint-disable-line
  const missing = other ? Object.keys(other.values).filter(differs) : [], fit = missing.filter(n => all[n] && !texts[n]?.l)
  const stop = !s.live ? L('Aufzeichnung: nur ansehen', 'Recording: read only') : !s.mine ? L('Ändern braucht die Startberechtigung', 'Changes need launch control') : bench?.problem === 'not while the motors are armed' ? L('Gesperrt, solange die Motoren scharf sind', 'Locked while the motors are armed') : bench?.problem ?? ''
  const set = async (name: string, value: number) => { await post('controller/set', { name, value }); setList(l => ({ ...l, [name]: { ...l[name], value } })); if (texts[name]?.x) setRestart(true) }
  const one = async (name: string, value: number) => {
    const r = texts[name]?.r
    if (r && (value < r[0] || value > r[1]) && !confirm(L(`Üblich sind ${r[0]} bis ${r[1]}. Trotzdem ${plain(value)} setzen?`, `The usual range is ${r[0]} to ${r[1]}. Set ${plain(value)} anyway?`))) return
    setBusy(name); setError(''); try { await set(name, value); setEdit(null) } catch (e) { setError((e as Error).message) } setBusy('')
  }
  const take = async () => {
    if (!other || !confirm(L(`${fit.length} Einstellungen aus „${other.name}“ auf den Flugregler schreiben?`, `Write ${fit.length} settings from "${other.name}" to the flight controller?`))) return
    setError('')
    const bad: string[] = []
    for (const [i, n] of fit.entries()) { setBusy(`${i + 1}/${fit.length}`); try { await set(n, other.values[n]) } catch (e) { bad.push(n + ': ' + (e as Error).message); if (bad.length > 4) break } }
    setBusy(''); if (bad.length) setError(bad.join('. '))
  }
  const compare = (name: string, text: string) => { const values = readParams(text); if (!Object.keys(values).length) return setError(L('In dieser Datei stehen keine Einstellungen.', 'This file contains no settings.')); setError(''); setOther({ name, values }); setOnly(true) }
  const plan = () => compare(L('HopLab-Verkabelungsplan', 'HopLab wiring plan'), parameters(payloadOf(kitOf(s.info.parts, s.project.rocket), s.project.payload.map((p, i) => ({ i, part: s.info.parts.find(m => m.id === p.module)! })).filter(m => m.part).map(m => ({ part: m.part, name: moduleName(s.project.payload, m.i, m.part, L) })), s.project.rocket), s.project.rocket.stages === 2))
  const keep = () => save('flight-controller.param', Object.keys(all).sort().map(n => `${n},${plain(all[n].value)}`).join('\n') + '\n')
  const have = Object.keys(all).length
  return <div className="table-pane settings-pane">
    <div className="tools">{s.live && <button onClick={() => { setError(''); post('controller/read').catch(e => setError(e.message)) }} disabled={!bench || bench.reading}>{bench?.reading ? `${L('Liest', 'Reading')} ${N(bench.read)}${bench.count ? ' / ' + N(bench.count) : ''}` : have ? L('Neu lesen', 'Read again') : L('Vom Flugregler lesen', 'Read from the flight controller')}</button>}
      <button onClick={keep} disabled={!have}>{L('Als Datei sichern', 'Save as a file')}</button>
      <button onClick={() => file.current?.click()} disabled={!have}>{L('Mit Datei vergleichen', 'Compare with a file')}</button><button onClick={plan} disabled={!have}>{L('Mit HopLab-Plan vergleichen', 'Compare with the HopLab plan')}</button>
      <input ref={file} type="file" accept=".param,.parm,.params,.txt" hidden onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) compare(f.name, await f.text()) }} />
      <input type="search" aria-label={L('Einstellung suchen', 'Find a setting')} placeholder={L('Suchen, zum Beispiel battery', 'Find, for example battery')} value={find} onChange={e => setFind(e.target.value)} /></div>
    {other && <p className="compare"><span>{missing.length ? L(`${missing.length} Unterschiede zu „${other.name}“`, `${missing.length} differences from "${other.name}"`) : L(`Stimmt mit „${other.name}“ überein`, `Matches "${other.name}"`)}{missing.length > 0 && missing.some(n => !all[n]) && L(`, ${missing.filter(n => !all[n]).length} davon kennt dieser Flugregler nicht. Manche erscheinen erst nach einem Neustart`, `, ${missing.filter(n => !all[n]).length} of them unknown to this flight controller. Some only appear after a restart`)}</span>
      <label><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} />{L('Nur Unterschiede', 'Differences only')}</label>
      {s.live && fit.length > 0 && <button onClick={take} disabled={!!stop || !!busy}>{busy.includes('/') ? busy : L(`${fit.length} übernehmen`, `Take over ${fit.length}`)}</button>}<button className="icon" onClick={() => { setOther(null); setOnly(false) }} aria-label={L('Vergleich beenden', 'End comparison')}>×</button></p>}
    {stop && have > 0 && <p className="quiet">{stop}</p>}
    {restart && <p className="ok-line"><Mark kind="warn" />{L('Einige Änderungen gelten erst nach einem Neustart des Flugreglers.', 'Some changes only apply after a restart of the flight controller.')}</p>}
    {bench?.failed && <p className="problem">{bench.failed}</p>}{error && <p className="problem" role="alert">{error}</p>}
    <div className="table" style={{ maxHeight: Math.max(120, height - 96) }}><table><thead><tr><th>{L('Einstellung', 'Setting')}</th><th>{L('Wert', 'Value')}</th>{other && <th>{L('Vergleich', 'Compared')}</th>}<th>{L('Bedeutung (Englisch, von ArduPilot)', 'Meaning, by ArduPilot')}</th></tr></thead>
      <tbody>{names.slice(0, 250).map(n => { const p = all[n], t = texts[n], word = p && t?.v?.[plain(p.value)]
        return <tr key={n} className={differs(n) ? 'differs' : ''}><td>{n}</td>
          <td>{!p ? '-' : edit?.name === n ? <form onSubmit={e => { e.preventDefault(); const v = +edit.value.replace(',', '.'); if (edit.value.trim() && Number.isFinite(v)) one(n, v) }}>
            {t?.v ? <select autoFocus aria-label={n} value={edit.value} onChange={e => setEdit({ name: n, value: e.target.value })}>{!(plain(p.value) in t.v) && <option value={plain(p.value)}>{plain(p.value)}</option>}{Object.entries(t.v).map(([k, w]) => <option key={k} value={k}>{k}: {w}</option>)}</select>
              : <input autoFocus aria-label={n} value={edit.value} onChange={e => setEdit({ name: n, value: e.target.value })} onKeyDown={e => { if (e.key === 'Escape') setEdit(null) }} />}<button disabled={!!busy}>{L('Setzen', 'Set')}</button></form>
            : <button className="cell" disabled={!!stop || !!busy || !!t?.l} onClick={() => setEdit({ name: n, value: plain(p.value) })}>{plain(p.value)}{t?.u && ' ' + t.u}{word && <small>{word}</small>}</button>}</td>
          {other && <td>{n in other.values ? plain(other.values[n]) : ''}</td>}<td><b>{t?.n}</b> {t?.d}{t?.r && <small> {L('Üblich', 'Usual')}: {plain(t.r[0])} {L('bis', 'to')} {plain(t.r[1])}</small>}{!!t?.x && <small> {L('Braucht Neustart.', 'Needs a restart.')}</small>}</td></tr> })}</tbody></table>
      {names.length > 250 && <p className="quiet">{L(`${N(names.length - 250)} weitere, bitte suchen.`, `${N(names.length - 250)} more, please search.`)}</p>}
      {!have && !bench?.reading && <p className="quiet">{s.live ? L('Noch nicht gelesen.', 'Not read yet.') : L('Diese Aufzeichnung enthält keine Einstellungen. Die Dateien von der Speicherkarte (.bin) haben sie.', 'This recording contains no settings. The files from the memory card (.bin) do.')}</p>}</div></div>
}
