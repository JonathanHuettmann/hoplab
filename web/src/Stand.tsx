// SPDX-License-Identifier: GPL-3.0-or-later
// Thrust stand: takes one motor through steps of throttle while the button is held, and turns the results into a drive.
import { useEffect, useRef, useState } from 'react'
import { get, post, type HopPart, type Project, type Text } from './api'
import { useLang } from './lang'
import { Choice, Figure, Mark } from './ui'

type Row = { throttle: number; grams: number; spread: number; volts: number; amps: number; count: number }
type Run = { id: string; started: string; by: string; motor: number; drive: string; driveName: Text; cells: number; simulated: boolean; rows: Row[] | null; drift: number; ended: string }
type View = {
  ready: string; force: number | null; volts: number; pretend: boolean; mine: boolean; last: string; error: string; runs: Run[] | null; steps: number[]; duration: number
  test: { phase: string; step: number; throttle: number; force: number; volts: number; amps: number; rows: Row[]; left: number } | null
}
const NEED = 900 // g, for the standard rocket

/** The server answers in English */
const GERMAN: [RegExp, string][] = [
  [/^connect the flight controller first.*/, 'Verbinde zuerst den Flugregler: unter Fliegen als echte Rakete.'], [/^connect the sensor board.*/, 'Verbinde links die Sensorplatine und kalibriere die Wägezelle.'],
  [/^not connected$/, 'Der Flugregler ist nicht verbunden.'], [/^the load cell sends no values$/, 'Die Wägezelle sendet keine Werte.'], [/^the flight controller does not answer$/, 'Der Flugregler antwortet nicht.'],
  [/^the flight controller does not measure the battery$/, 'Der Flugregler misst den Akku nicht. Ist der Akku angeschlossen?'], [/^the battery has only ([\d.]+) V.*/, 'Der Akku hat nur $1 V. Lade ihn zuerst.'],
  [/^([\d.]+) V do not fit a battery with (\d+) cells$/, '$1 V passen nicht zu einem Akku mit $2 Zellen.'], [/^the button was released$/, 'Knopf losgelassen'], [/^stopped$/, 'angehalten'], [/^the battery is empty$/, 'Akku leer'],
  [/^too much force for the load cell$/, 'zu viel Kraft für die Wägezelle'], [/^the force points the wrong way.*/, 'Die Kraft zeigt in die falsche Richtung: Propeller, Drehrichtung und Kalibrierung prüfen.'],
  [/^zero has moved.*/, 'Der Nullpunkt hat sich verschoben: Etwas ist locker oder ein Kabel zieht.'], [/^load the HopLab settings.*/, 'Spiel zuerst die HopLab-Einstellungen auf den Flugregler, unter Bodenstation, Einrichten.'],
  [/^only the computer that connected.*/, 'Nur der Rechner, der den Flugregler verbunden hat, darf starten. Verbinde ihn von hier aus neu.'], [/^not while the motors are armed$/, 'Die Motoren sind noch scharf. Warte einen Moment.'], [/^a test is already running$/, 'Es läuft schon ein Test.'],
  [/^the runs belong to different drives.*/, 'Die Läufe gehören zu verschiedenen Antrieben oder Akkus.'], [/^the flight controller is still busy.*/, 'Der Flugregler ist noch beschäftigt.'],
]

export function Stand({ project, change, reload }: { project: Project; change: (p: Partial<Project>) => void; reload: () => Promise<unknown> | void }) {
  const { L, N, lang } = useLang(), [view, setView] = useState<View | null>(null), [error, setError] = useState(''), [safe, setSafe] = useState<boolean[]>([false, false, false, false]), [motor, setMotor] = useState(1)
  const [chosen, setChosen] = useState<string[]>([]), [taken, setTaken] = useState<Text | null>(null), holding = useRef(false), running = !!view?.test
  const say = (s: string) => { if (lang !== 'de') return s; const m = GERMAN.find(([r]) => r.test(s)); return m ? s.replace(m[0], m[1]).replace(/(\d)\.(\d)/g, '$1,$2') : s }
  const look = useRef(() => {})
  useEffect(() => {
    let alive = true, id = 0
    const ask = async () => { clearTimeout(id); let next = 1000; try { const v = await get<View>('stand'); if (!alive) return; setView(v); if (v.test) next = 120 } catch { /* the banner says that HopLab is gone */ } if (alive) id = window.setTimeout(ask, next) }
    look.current = ask; ask()
    return () => { alive = false; clearTimeout(id) }
  }, [])

  // The motor turns only while the button is held. Whatever takes the hand or the page away stops it.
  const release = () => { if (!holding.current) return; holding.current = false; post('stand/stop').catch(() => {}) }
  useEffect(() => {
    const gone = () => { if (document.hidden) release() }
    addEventListener('blur', release); addEventListener('pagehide', release); document.addEventListener('visibilitychange', gone)
    return () => { release(); removeEventListener('blur', release); removeEventListener('pagehide', release); document.removeEventListener('visibilitychange', gone) }
  }, [])
  const press = async () => {
    if (holding.current || !can) return
    holding.current = true; setError(''); setTaken(null)
    try { await post('stand/start', { motor, safe: safe.every(Boolean) }) } catch (e) { holding.current = false; return setError((e as Error).message) }
    look.current()
    let misses = 0
    while (holding.current) {
      const began = Date.now()
      try { await post('stand/hold'); misses = 0 } catch { if (++misses > 2) break } // the test is over
      await new Promise(r => setTimeout(r, Math.max(20, 120 - (Date.now() - began))))
    }
    holding.current = false; look.current()
  }

  if (!view) return <p className="loading">{L('Lädt ...', 'Loading ...')}</p>
  const can = !view.ready && safe.every(Boolean) && (!running || view.mine), t = view.test, runs = view.runs ?? [], last = runs.find(r => r.id === view.last)
  const shown = t?.rows ?? last?.rows ?? [], complete = (r: Run) => !r.ended && r.rows?.length === view.steps.length, picked = runs.filter(r => chosen.includes(r.id))
  const take = async () => {
    setError('')
    try { const p = await post<HopPart>('stand/take', { ids: chosen }); await reload(); change({ rocket: { ...project.rocket, drive: p.id } }); setTaken(p.name); setChosen([]) } catch (e) { setError((e as Error).message) }
  }
  const list = [
    L('Kein Raketenmotor ist angeschlossen, auch kein Zünder.', 'No solid motor is connected, and no igniter.'),
    L('Der Prüfstand ist mit zwei Zwingen fest. Nichts Loses liegt herum.', 'The stand is held by two clamps. Nothing loose lies around.'),
    L('Alle tragen Schutzbrillen und stehen 3 m dahinter. Niemand steht seitlich vom Propeller.', 'Everybody wears safety glasses and stands 3 m behind it. Nobody stands beside the propeller.'),
    L('Eine Person hat nur die Aufgabe, im Notfall den Akku zu ziehen.', 'One person has the only job of pulling the battery in an emergency.'),
  ]
  return <div className="stand">
    <header><h1>{L('Schubprüfstand', 'Thrust stand')}</h1>
      <p className="files"><a href="/thrust-stand.zip" download>{L('Druckdateien', 'Print files')}</a><a href="https://github.com/JonathanHuettmann/hoplab/blob/main/docs/thrust-stand.md" target="_blank" rel="noreferrer">{L('Anleitung (Englisch)', 'Guide')}</a></p></header>
    {view.pretend && <p className="note-line"><Mark kind="info" /><span>{L('Die Sensorplatine ist simuliert, also auch der Schub. Ein verbundener echter Flugregler dreht den Motor trotzdem.', 'The sensor board is simulated, and so is the thrust. A real flight controller that is connected turns its motor all the same.')}</span></p>}
    <dl className="figures stand-now">
      <Figure label={L('Schub', 'Thrust')} value={t ? N(t.force / 9.80665 * 1000) : '-'} unit="g" />
      <Figure label={L('Gas', 'Throttle')} value={t ? N(t.throttle) : '-'} unit="%" />
      <Figure label={L('Spannung', 'Voltage')} value={t ? N(t.volts, 2) : view.volts ? N(view.volts, 2) : '-'} unit="V" />
      <Figure label={L('Strom', 'Current')} value={t ? N(t.amps, 1) : '-'} unit="A" />
      <Figure label={L('Noch', 'Left')} value={N(t ? Math.ceil(t.left) : view.duration)} unit="s" />
    </dl>
    <div className="stand-run">
      <section>
        <h2>{L('Vor dem Lauf', 'Before the run')}</h2>
        {list.map((text, i) => <label key={i} className="tick"><input type="checkbox" id={'safe-' + i} checked={safe[i]} disabled={running} onChange={e => setSafe(s => s.map((v, k) => k === i ? e.target.checked : v))} /><span>{text}</span></label>)}
        <Choice label={L('Motorausgang', 'Motor output')} value={motor} options={[1, 2, 3, 4].map(n => ({ value: n, label: 'M' + n }))} onChange={setMotor} />
        {view.ready && !running && <p className="note-line"><Mark kind="wait" /><span>{say(view.ready)}</span></p>}
        <button id="hold" className={'go big hold' + (running ? ' on' : '')} disabled={!can} onContextMenu={e => e.preventDefault()}
          onPointerDown={e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); press() }} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
          onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) press() } }} onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); release() } }}>
          {running ? t!.phase === 'after' ? L('Läuft aus, bitte halten', 'Running down, keep holding') : L('Loslassen stoppt den Motor', 'Let go to stop the motor') : L(`Halten zum Messen, ${N(view.duration)} s`, `Hold to measure, ${N(view.duration)} s`)}</button>
        {running && !view.mine && <button className="stop big" onClick={() => post('stand/stop')}>{L('Motor stoppen', 'Stop the motor')}</button>}
        {(error || view.error) && <p className="problem" role="alert">{say(error || view.error)}</p>}
        {last && !running && <p className="note-line"><Mark kind={complete(last) ? 'good' : 'bad'} /><span>{complete(last) ? L(`Lauf vollständig. Der Nullpunkt hat sich um ${N(last.drift, 1)} g bewegt.`, `Run complete. Zero moved by ${N(last.drift, 1)} g.`) : L('Abgebrochen: ', 'Ended early: ') + say(last.ended)}</span></p>}
      </section>
      <section><h2>{t ? L('Dieser Lauf', 'This run') : last ? L('Letzter Lauf', 'Latest run') : L('Messplan', 'Test plan')}</h2>
        <Plot rows={shown} now={t} />
        <div className="scroll"><table><thead><tr><th>{L('Gas', 'Throttle')}</th><th>{L('Schub', 'Thrust')}</th><th>{L('Streuung', 'Spread')}</th><th>{L('Spannung', 'Voltage')}</th><th>{L('Strom', 'Current')}</th></tr></thead>
          <tbody>{view.steps.map((s, i) => { const r = shown[i]; return <tr key={s} aria-current={t?.phase === 'spin' && t.step === i ? 'step' : undefined}><td>{N(s)} %</td><td>{r ? N(r.grams) + ' g' : '-'}</td><td>{r ? '± ' + N(r.spread) + ' g' : '-'}</td><td>{r ? N(r.volts, 2) + ' V' : '-'}</td><td>{r ? N(r.amps, 1) + ' A' : '-'}</td></tr> })}</tbody></table></div>
        {last && !running && complete(last) && !last.simulated && <p className="note-line"><Mark kind={last.rows!.at(-1)!.grams >= NEED ? 'good' : 'bad'} /><span>{last.rows!.at(-1)!.grams >= NEED ? L(`Mehr als ${NEED} g bei vollem Gas: genug für die Standardrakete.`, `More than ${NEED} g at full throttle: enough for the standard rocket.`) : L(`Weniger als ${NEED} g bei vollem Gas: zu wenig für die Standardrakete. Nicht fliegen.`, `Less than ${NEED} g at full throttle: not enough for the standard rocket. Do not fly.`)}</span></p>}
      </section>
    </div>
    {!running && <section><h2>{L('Läufe', 'Runs')}</h2>
      {!runs.length && <p className="quiet">{L('Noch keine. Mach drei, jeden mit vollem Akku.', 'None yet. Do three, each with a full battery.')}</p>}
      <ul className="runs">{runs.map(r => <li key={r.id}>
        <label className="tick"><input type="checkbox" disabled={!complete(r) || r.simulated} checked={chosen.includes(r.id)} onChange={e => setChosen(c => e.target.checked ? [...c, r.id] : c.filter(x => x !== r.id))} />
          <span><b>{new Date(r.started).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'medium' })}</b> {L(r.driveName)}, {r.cells}S, M{r.motor}{r.by && ' · ' + r.by}<br />
            <small>{complete(r) ? N(r.rows!.at(-1)!.grams) + ' g ' + L('bei 100 %', 'at 100 %') : L('abgebrochen: ', 'ended early: ') + say(r.ended)}{r.simulated && ' · ' + L('simuliert, nicht übernehmbar', 'simulated, cannot be used')}</small></span></label>
        <a className="button" href={'/api/stand/' + r.id}>{L('Rohdaten', 'Raw data')}</a><button onClick={() => post('stand/remove', { id: r.id }).then(() => { setChosen(c => c.filter(x => x !== r.id)); look.current() }).catch(e => setError(e.message))}>{L('Entfernen', 'Remove')}</button></li>)}</ul>
      {runs.some(r => complete(r) && !r.simulated) && <p><button className="go" id="take" disabled={!picked.length} onClick={take}>{picked.length > 1 ? L(`Mittel aus ${picked.length} Läufen für die Rakete verwenden`, `Use the mean of ${picked.length} runs for the rocket`) : L('Für die Rakete verwenden', 'Use for the rocket')}</button></p>}
      {taken && <p className="note-line" role="status"><Mark kind="good" /><span>{L(`„${L(taken)}“ ist jetzt der Antrieb dieses Projekts. Mach die Testflüge unter Prüfen neu.`, `"${L(taken)}" is now the drive of this project. Do the test flights in Check again.`)}</span></p>}
    </section>}
  </div>
}

/** Thrust over throttle, with the need of the standard rocket */
function Plot({ rows, now }: { rows: Row[]; now: View['test'] }) {
  const { L, N } = useLang(), W = 460, H = 190, l = 46, b = 26, most = Math.max(1200, ...rows.map(r => r.grams * 1.1), (now?.force ?? 0) * 112)
  const X = (u: number) => l + (u / 100) * (W - l - 22), Y = (g: number) => 10 + (1 - Math.max(0, g) / most) * (H - 10 - b), step = most > 3000 ? 1000 : most > 1500 ? 500 : 300
  return <svg className="stand-plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={L('Schub über Gas', 'Thrust over throttle')}>
    {Array.from({ length: Math.floor(most / step) + 1 }, (_, i) => i * step).map(g => <g key={g}><line x1={l} x2={W - 22} y1={Y(g)} y2={Y(g)} className={g ? 'grid' : 'axis'} /><text x={l - 6} y={Y(g) + 4} textAnchor="end">{N(g)}</text></g>)}
    {[0, 25, 50, 75, 100].map(u => <text key={u} x={X(u)} y={H - 8} textAnchor="middle">{u} %</text>)}
    <line x1={l} x2={W - 22} y1={Y(NEED)} y2={Y(NEED)} className="need" /><text x={l + 6} y={Y(NEED) - 5}>{L(`nötig bei 100 %: ${NEED} g`, `needed at 100 %: ${NEED} g`)}</text>
    {rows.length > 1 && <path className="line" d={'M' + rows.map(r => `${X(r.throttle)},${Y(r.grams)}`).join('L')} />}
    {rows.map(r => <circle key={r.throttle} cx={X(r.throttle)} cy={Y(r.grams)} r="4.5" className="dot"><title>{N(r.throttle)} %: {N(r.grams)} g</title></circle>)}
    {now?.phase === 'spin' && <circle cx={X(now.throttle)} cy={Y(now.force / 9.80665 * 1000)} r="6" className="now" />}
  </svg>
}
