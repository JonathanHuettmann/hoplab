// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react'
import { post, type Info, type Plan, type Project } from './api'
import { OUTCOMES, useLang } from './lang'
import { useLive } from './live'
import { Choice, Figure, Issues, Mark, Slider } from './ui'

export function Check({ project, info, plan, fresh, started, go }: { project: Project; info: Info; plan: Plan | null; fresh: boolean; started: () => void; go: () => void }) {
  const { L, N } = useLang(), c = useLive(l => l.check), outside = useLive(l => l.wind)
  const [flights, setFlights] = useState(10), [wind, setWind] = useState(4), [error, setError] = useState('')
  const issues = [...(plan?.report.issues ?? []), ...(plan?.program.issues ?? [])], blocked = issues.some(i => i.level === 'error')
  const start = async () => { setError(''); try { await post('check/start', { project, flights, wind }); started() } catch (e) { setError((e as Error).message) } }
  const list = c?.flights ?? [], done = list.filter(f => f.done), normal = done.filter(f => !f.fault && f.result), shown = c && (list.length > 0 || c.error)
  const med = (k: 'apogee' | 'touchdown' | 'distance') => { const v = normal.map(f => f.result![k]).sort((a, b) => a - b); return v[v.length >> 1] ?? 0 }
  const verdict = !c || c.running ? null : c.verdict === 'passed' ? { k: 'good', t: L('Alle Testflüge bestanden', 'All test flights passed') } as const
    : c.verdict === 'failed' ? { k: 'bad', t: L(`${N(done.filter(f => !f.passed).length)} von ${N(done.length)} Testflügen nicht bestanden`, `${N(done.filter(f => !f.passed).length)} of ${N(done.length)} test flights failed`) } as const
      : { k: 'warn', t: L('Prüfung abgebrochen', 'Check stopped') } as const

  return <div className="check">
    <section className="check-side">
      <h1>{L('Fliegt sie auch bei Wind?', 'Will it fly in wind?')}</h1>
      <p>{L('HopLab fliegt deine Rakete in der Simulation, jedes Mal mit etwas anderem Wind, Gewicht und Schub. Dazu kommen Pannen wie ein ausgefallener Propeller.', 'HopLab flies your rocket in simulation, each time with slightly different wind, weight and thrust. It also tests failures such as a lost propeller.')}</p>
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
      {!shown && <div className="check-empty"><FlightPath /><p>{L('Hier erscheinen die Ergebnisse der Testflüge.', 'The results of the test flights appear here.')}</p></div>}
      {shown && <>
        <div className={'verdict ' + (verdict?.k ?? 'busy')}>{verdict ? <Mark kind={verdict.k} /> : <Mark kind="busy" />}<strong>{verdict?.t ?? (c.waiting ? L('Ein anderer Computer prüft gerade, danach bist du dran', 'Another computer is running a check, yours is next') : L(`${N(done.length)} von ${N(list.length)} Flügen fertig`, `${N(done.length)} of ${N(list.length)} flights done`))}</strong>
          {verdict?.k === 'good' && fresh && <button onClick={go}>{L('Weiter zum Fliegen', 'Go and fly')}</button>}
          {!c.running && !fresh && <span>{L('Gilt für einen älteren Stand. Prüfe noch einmal.', 'For an older version. Run the check again.')}</span>}</div>
        {c.error && <p className="problem">{c.error}</p>}
        {normal.length > 0 && <dl className="figures">
          <Figure label={L('Höhe, Mitte', 'Height, median')} value={N(med('apogee'))} unit="m" />
          <Figure label={L('Aufsetzen, Mitte', 'Touchdown, median')} value={N(med('touchdown'), 2)} unit="m/s" />
          <Figure label={L('Abstand zum Ziel, Mitte', 'Distance to target, median')} value={N(med('distance') * 100)} unit="cm" />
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
function FlightPath() {
  const { L } = useLang()
  const at: [number, number][] = [[70, 262], [165, 120], [270, 48], [375, 120], [490, 262]]
  return <svg viewBox="0 0 560 330" role="img" aria-label={L('Flugablauf', 'Flight sequence')}>
    <path d="M0 290H560V330H0z" fill="#a9c17a" />
    <path d="M70 262C95 215 130 160 165 120" fill="none" stroke="#fe3a04" strokeWidth="6" strokeLinecap="round" /><path d="M165 120C200 75 235 48 270 48S340 75 375 120" fill="none" stroke="#15191b" strokeWidth="3" strokeDasharray="2 9" strokeLinecap="round" />
    <path d="M375 120C410 170 440 245 490 262" fill="none" stroke="#1f6fb2" strokeWidth="6" strokeLinecap="round" />
    {at.map(([x, y]) => <g key={x} transform={`translate(${x} ${y})`}><path d="M-6 16V-10C-6-20 0-28 0-28S6-20 6-10V16z" fill="#fff" stroke="#15191b" strokeWidth="2" /><path d="M-6 6L-16 24M6 6L16 24M-18 0H18" stroke="#15191b" strokeWidth="2.500" /></g>)}
    <g className="svg-text"><text x="112" y="196" textAnchor="end">{L('Feststoffmotor', 'Solid motor')}</text><text x="270" y="102" textAnchor="middle">{L('Gipfel', 'Top')}</text><text x="446" y="180">{L('Propeller', 'Propellers')}</text><text x="446" y="199">{L('bremsen', 'brake')}</text>
      <text x="280" y="315" textAnchor="middle">{L('Start und Landung am selben Ort, die Zeit läuft nach rechts', 'Launch and landing in the same place, time runs to the right')}</text></g>
  </svg>
}
