// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import { post, type Info, type Plan, type Project } from './api'
import { OUTCOMES, useLang } from './lang'
import { useLive } from './live'
import { HIGH, variant } from './project'
import { Choice, Figure, Issues, Mark, Slider } from './ui'

/** The last series of each drive, to compare them. Kept in this browser. */
type Series = { flights: number; landed: number; wind: number; apogee: number; touchdown: number; distance: number; time: number; name: string }
const VERSUS = 'hoplab-versus'
const KINDS = ['solid', 'high', 'engine'] as const
const series = (): Partial<Record<typeof KINDS[number], Series>> => { try { return JSON.parse(localStorage.getItem(VERSUS) ?? '{}') } catch { return {} } }

export function Check({ project, info, plan, fresh, send, go }: { project: Project; info: Info; plan: Plan | null; fresh: boolean; send: () => Promise<void>; go: () => void }) {
  const { L, N } = useLang(), c = useLive(l => l.check), outside = useLive(l => l.wind)
  const [flights, setFlights] = useState(10), [wind, setWind] = useState(4), [error, setError] = useState('')
  const issues = [...(plan?.report.issues ?? []), ...(plan?.program.issues ?? [])], blocked = issues.some(i => i.level === 'error')
  const start = async () => { setError(''); try { await send(); await post('check/start', { flights, wind }) } catch (e) { setError((e as Error).message) } }
  const list = c?.flights ?? [], done = list.filter(f => f.done), normal = done.filter(f => !f.fault && f.result), shown = c && (list.length > 0 || c.error)
  const med = (k: 'apogee' | 'touchdown' | 'distance' | 'time') => { const v = normal.map(f => f.result![k]).sort((a, b) => a - b); return v[v.length >> 1] ?? 0 }
  const kind = variant(project.rocket), high = kind === HIGH, drive = high ? 'high' : kind ? 'engine' : 'solid', [versus, setVersus] = useState(series)
  useEffect(() => {
    if (!fresh || !c || c.running || !normal.length || c.verdict === 'stopped') return
    const now = { ...series(), [drive]: { flights: normal.length, landed: normal.filter(f => f.passed).length, wind: c.wind, apogee: med('apogee'), touchdown: med('touchdown'), distance: med('distance'), time: med('time'), name: project.name } }
    localStorage.setItem(VERSUS, JSON.stringify(now)); setVersus(now)
  }, [c, fresh]) // eslint-disable-line
  const verdict = !c || c.running ? null : c.verdict === 'passed' ? { k: 'good', t: L('Alle Testflüge bestanden', 'All test flights passed') } as const
    : c.verdict === 'failed' ? { k: 'bad', t: L(`${N(done.filter(f => !f.passed).length)} von ${N(done.length)} Testflügen nicht bestanden`, `${N(done.filter(f => !f.passed).length)} of ${N(done.length)} test flights failed`) } as const
      : { k: 'warn', t: L('Prüfung abgebrochen', 'Check stopped') } as const

  return <div className="check">
    <section className="check-side">
      <h1>{L('Fliegt sie auch bei Wind?', 'Will it fly in wind?')}</h1>
      <p>{L('HopLab fliegt deine Rakete in der Simulation, jedes Mal mit etwas anderem Wind, Gewicht und Schub. Dazu kommen Pannen wie eine Zündung, die ausbleibt.', 'HopLab flies your rocket in simulation, each time with slightly different wind, weight and thrust. It also tests failures such as a motor that does not ignite.')}</p>
      <Choice label={L('Testflüge', 'Test flights')} value={flights} onChange={setFlights} options={[{ value: 3, label: '3' }, { value: 10, label: '10' }, { value: 30, label: '30' }, { value: 100, label: '100' }]} />
      <Slider id="wind" label={L('Wind bis', 'Wind up to')} min={0} max={8} step={1} value={wind} show={`${N(wind)} m/s`} onChange={setWind} />
      {outside?.connected && <p className="quiet">{L(`Am Startplatz gemessen, auf Flughöhe geschätzt: ${N(outside.aloft, 1)} m/s.`, `Measured at the launch site, estimated for flight height: ${N(outside.aloft, 1)} m/s.`)} {Math.min(8, Math.ceil(outside.aloft)) !== wind && <button onClick={() => setWind(Math.min(8, Math.ceil(outside.aloft)))}>{L('Übernehmen', 'Use it')}</button>}</p>}
      {c?.running ? <button className="big" onClick={() => post('check/stop')}>{L('Prüfung abbrechen', 'Stop check')}</button>
        : <button className="big go" disabled={blocked || !info.simulator} onClick={start}>{L('Prüfung starten', 'Start check')}</button>}
      {!info.simulator && <p className="problem">{L('Für dieses System gibt es noch keinen fertigen Simulator. Siehe Anleitung, Abschnitt Simulator.', 'There is no ready-made simulator for this system yet. See the manual, section Simulator.')}</p>}
      {error && <p className="problem">{error}</p>}
      <h2>{L('Aufbau und Verschaltung', 'Build and wiring')}</h2>
      <Issues list={issues} empty={L('Keine Fehler gefunden.', 'No problems found.')} />
      <p className="quiet"><a href="#engine">{L('Experiment: Landen mit einem regelbaren Triebwerk', 'Experiment: landing on a throttled engine')}</a></p>
    </section>
    <section className="check-main" aria-live="polite">
      {KINDS.filter(k => versus[k]).length > 1 && <section className="both"><h2>{L('Raketen im Vergleich', 'Rockets compared')}</h2>
        <div className="scroll"><table className="versus"><thead><tr><th></th>{KINDS.filter(k => versus[k]).map(k => <th key={k}>{{ solid: L('Standard', 'Standard'), high: L('Kilometer', 'Kilometre'), engine: L('Regelbar', 'Throttled') }[k]}<small>{versus[k]!.name}</small></th>)}</tr></thead>
          <tbody>{([[L('Gelandet', 'Landed'), v => `${N(v.landed)} ${L('von', 'of')} ${N(v.flights)}`], [L('Wind bis', 'Wind up to'), v => N(v.wind) + ' m/s'], [L('Höhe', 'Height'), v => N(v.apogee, 1) + ' m'], [L('Aufsetzen', 'Touchdown'), v => N(v.touchdown, 2) + ' m/s'], [L('Abstand zum Ziel', 'Distance to target'), v => N(v.distance * 100) + ' cm'], [L('Flugzeit', 'Flight time'), v => N(v.time, 1) + ' s']] as [string, (v: Series) => string][])
            .map(([name, f]) => <tr key={name}><th scope="row">{name}</th>{KINDS.filter(k => versus[k]).map(k => <td key={k}>{f(versus[k]!)}</td>)}</tr>)}</tbody></table></div>
        <p className="quiet">{L('Mittlere Werte der letzten Prüfung je Rakete, ohne Pannen.', 'Medians of the last check of each rocket, without failures.')}</p></section>}
      {!shown && <div className="check-empty">{high ? <HighPath /> : <FlightPath engine={!!project.rocket.engine} />}<p>{L('Hier erscheinen die Ergebnisse der Testflüge.', 'The results of the test flights appear here.')}</p></div>}
      {shown && <>
        <div className={'verdict ' + (verdict?.k ?? 'busy')}>{verdict ? <Mark kind={verdict.k} /> : <Mark kind="busy" />}<strong>{verdict?.t ?? (c.waiting ? L('Gerade wird ein anderes Projekt geprüft, dieses kommt danach dran', 'Another project is being checked, yours is next') : L(`${N(done.length)} von ${N(list.length)} Flügen fertig`, `${N(done.length)} of ${N(list.length)} flights done`))}</strong>
          {c.by && <span>{L('Gestartet von', 'Started by')} {c.by}</span>}
          {verdict?.k === 'good' && fresh && <button onClick={go}>{L('Weiter zum Fliegen', 'Go and fly')}</button>}
          {!c.running && !fresh && <span>{L('Gilt für einen älteren Stand. Prüfe noch einmal.', 'For an older version. Run the check again.')}</span>}</div>
        {c.error && <p className="problem">{c.error}</p>}
        {normal.length > 0 && <dl className="figures">
          <Figure label={L('Höhe, Mitte', 'Height, median')} value={N(med('apogee'))} unit="m" />
          <Figure label={L('Aufsetzen, Mitte', 'Touchdown, median')} value={N(med('touchdown'), 2)} unit="m/s" />
          <Figure label={L('Abstand zum Ziel, Mitte', 'Distance to target, median')} value={N(med('distance') * 100)} unit="cm" />
          {high && normal.some(f => f.result!.satellite?.out) && <Figure label={L('Satellit landet entfernt, Mitte', 'Satellite lands away, median')} value={N(normal.map(f => f.result!.satellite?.distance ?? 0).sort((a, b) => a - b)[normal.length >> 1])} unit="m" />}
        </dl>}
        <div className="scroll"><table className="flights"><thead><tr><th>{L('Flug', 'Flight')}</th><th>{L('Ergebnis', 'Result')}</th><th>{L('Wind', 'Wind')}<small>m/s</small></th><th>{L('Höhe', 'Height')}<small>m</small></th><th>{L('Aufsetzen', 'Touchdown')}<small>m/s</small></th><th>{L('Abstand', 'Distance')}<small>m</small></th></tr></thead>
          <tbody>{list.map((f, i) => { const r = f.result; return <tr key={i} className={f.fault ? 'fault' : ''}><td>{L(f.name)}</td>
            <td><Mark kind={!f.done ? 'wait' : f.passed ? 'good' : 'bad'} />{r ? L(OUTCOMES[r.outcome] ?? r.outcome) + (r.payload ? '. ' + L('Fehler im Nutzlastprogramm: ', 'Payload program error: ') + r.payload : '') : c.running ? L('wartet', 'waiting') : L('nicht geflogen', 'not flown')}</td>
            <td>{r && N(r.wind, 1)}</td><td>{r && N(r.apogee, 1)}</td><td>{r && r.touchdown > 0 && N(r.touchdown, 2)}</td><td>{r && r.touchdown > 0 && N(r.distance, 2)}</td></tr> })}</tbody></table></div>
      </>}
    </section>
  </div>
}

/** Explains the flight in one picture. Time runs to the right; the rocket stays upright all the way. */
function FlightPath({ engine }: { engine: boolean }) {
  const { L } = useLang()
  const at: [number, number][] = [[70, 262], [165, 120], [270, 48], [375, 120], [490, 262]]
  return <svg viewBox="0 0 560 330" role="img" aria-label={L('Flugablauf', 'Flight sequence')}>
    <path d="M0 290H560V330H0z" fill="#a9c17a" />
    <path d="M70 262C95 215 130 160 165 120" fill="none" stroke="#fe3a04" strokeWidth="6" strokeLinecap="round" /><path d="M165 120C200 75 235 48 270 48S340 75 375 120" fill="none" stroke="#15191b" strokeWidth="3" strokeDasharray="2 9" strokeLinecap="round" />
    <path d="M375 120C410 170 440 245 490 262" fill="none" stroke="#1f6fb2" strokeWidth="6" strokeLinecap="round" />
    {at.map(([x, y]) => <g key={x} transform={`translate(${x} ${y})`}><path d="M-6 16V-10C-6-20 0-28 0-28S6-20 6-10V16z" fill="#fff" stroke="#15191b" strokeWidth="2" /><path d="M-6 6L-16 24M6 6L16 24M-18 0H18" stroke="#15191b" strokeWidth="2.500" /></g>)}
    <g className="svg-text"><text x="112" y="196" textAnchor="end">{engine ? L('Triebwerk', 'Engine') : L('Feststoffmotor', 'Solid motor')}</text><text x="270" y="102" textAnchor="middle">{L('Gipfel', 'Top')}</text><text x="446" y="180">{engine ? L('Triebwerk', 'The engine') : L('Propeller', 'Propellers')}</text><text x="446" y="199">{engine ? L('bremst', 'brakes') : L('bremsen', 'brake')}</text>
      <text x="280" y="315" textAnchor="middle">{L('Start und Landung am selben Ort, die Zeit läuft nach rechts', 'Launch and landing in the same place, time runs to the right')}</text></g>
  </svg>
}

/** The flight of the kilometre rocket in one picture. */
function HighPath() {
  const { L } = useLang(), steps: [string, number, number, number, 'start' | 'middle' | 'end', number, number][] = [
    [L('Steigt auf Flossen', 'Climbs on its fins'), 66, 180, 0, 'start', 88, 196], [L('Satellit durch die Klappe', 'Satellite out of the hatch'), 148, 58, 25, 'middle', 150, 24],
    [L('Fällt quer, steuert heim', 'Falls lying flat, steers home'), 292, 128, 82, 'start', 324, 122], [L('Richtet sich auf', 'Stands up'), 392, 212, 20, 'start', 420, 206], [L('Bremst und landet', 'Brakes and lands'), 462, 262, 0, 'end', 434, 270]]
  return <svg viewBox="0 0 560 330" role="img" aria-label={L('Flugablauf', 'Flight sequence')}>
    <path d="M0 290H560V330H0z" fill="#a9c17a" />
    <path d="M66 262C70 190 96 84 148 58" fill="none" stroke="#fe3a04" strokeWidth="5" strokeLinecap="round" /><path d="M148 58C190 44 240 78 292 128S370 190 392 212" fill="none" stroke="#15191b" strokeWidth="3" strokeDasharray="2 9" strokeLinecap="round" />
    <path d="M392 212C424 236 446 246 462 262" fill="none" stroke="#1f6fb2" strokeWidth="5" strokeLinecap="round" />
    <path d="M168 66C196 130 206 200 212 268" fill="none" stroke="#b98a2f" strokeWidth="2" strokeDasharray="4 5" /><path d="M200 214a12 12 0 0 1 24 0zM200 214L212 232L224 214" fill="#f2c84b" stroke="#15191b" strokeWidth="1.5" /><rect x="208" y="232" width="8" height="13" fill="#b98a2f" stroke="#15191b" />
    {steps.map(([t, x, y, turn, anchor, tx, ty], i) => <g key={i}><g transform={`translate(${x} ${y}) rotate(${turn})`}><path d="M-5 22V-16C-5-25 0-32 0-32S5-25 5-16V22z" fill="#fff" stroke="#15191b" strokeWidth="2" />{i > 1 && <path d="M-16-4H16" stroke="#15191b" strokeWidth="2.500" />}{i > 3 && <path d="M-5 12L-14 28M5 12L14 28" stroke="#15191b" strokeWidth="2.500" />}</g><text className="svg-text" x={tx} y={ty} textAnchor={anchor}>{t}</text></g>)}
  </svg>
}
