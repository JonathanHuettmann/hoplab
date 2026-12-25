// SPDX-License-Identifier: GPL-3.0-or-later
// Experiment: a hop on a throttled, steerable hybrid engine. Apart from the projects, simulation only.
import { useEffect, useRef, useState } from 'react'
import { get, type FlightResult, type Info, type Text } from './api'
import { OUTCOMES, useLang } from './lang'
import { Chart, Choice, Figure, Mark, Slider } from './ui'

type Spec = { name: string; status: string; tank: { temperature: number }; valve: { lag: number }; gimbal: { angle: number } }
type Used = { left: number; used: number; least: number; most: number; drop: number; pressure: number }
type Flown = { flight: number; passed: boolean; result: FlightResult & { engine?: Used }; trace?: Trace[] }
type Trace = { t: number; height: number; climb: number; thrust: number; swing: number; valve: number; tank: number; chamber: number; tilt: number }
const FAULTS: [string, Text][] = [
  ['', { de: 'Keine Panne', en: 'No failure' }], ['no-ignition', { de: 'Zündet nicht', en: 'Does not ignite' }], ['flame-out', { de: 'Flamme geht aus', en: 'Flame goes out' }],
  ['valve-stuck', { de: 'Ventil klemmt', en: 'Valve sticks' }], ['nozzle-stuck', { de: 'Düse klemmt', en: 'Nozzle sticks' }], ['roll-jets', { de: 'Rolldüsen fallen aus', en: 'Roll jets fail' }],
]

export function Engine({ info }: { info: Info }) {
  const { L, N } = useLang()
  const [spec, setSpec] = useState<Spec | null>(null), [set, setSet] = useState({ hop: 50, speed: 8, lag: 0.06, temperature: 20, ballast: 0 })
  const [wind, setWind] = useState(4), [flights, setFlights] = useState(1), [fault, setFault] = useState('')
  const [list, setList] = useState<Flown[]>([]), [total, setTotal] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState(''), [cursor, setCursor] = useState<number | null>(null)
  const stop = useRef<AbortController | null>(null)
  useEffect(() => { get<{ engine: Spec }>('engine').then(d => setSpec(d.engine)).catch(e => setError(e.message)); return () => stop.current?.abort() }, [])
  const change = (p: Partial<typeof set>) => setSet(o => ({ ...o, ...p }))
  const fly = async () => {
    const a = stop.current = new AbortController()
    setBusy(true); setError(''); setList([]); setTotal(flights)
    try {
      const r = await fetch('/api/engine/fly', { method: 'POST', signal: a.signal, headers: { 'Content-Type': 'application/json', 'X-HopLab': '1' }, body: JSON.stringify({ ...set, wind, flights, fault }) })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText)
      const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader()
      let rest = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        const lines = (rest + value).split('\n'); rest = lines.pop()!
        const got = lines.filter(Boolean).map(l => JSON.parse(l) as Flown)
        if (got.length) setList(o => [...o, ...got])
      }
    } catch (e) { if (!a.signal.aborted) setError((e as Error).message) }
    setBusy(false)
  }
  const first = list.find(f => f.flight === 0), trace = first?.trace ?? [], good = list.filter(f => f.passed).length
  const med = (f: (r: Flown['result']) => number) => { const v = list.map(l => f(l.result)).sort((a, b) => a - b); return v[v.length >> 1] ?? 0 }
  const line = (k: keyof Trace) => trace.map(p => ({ t: p.t, v: p[k] }))
  const over = !busy && list.length === total && total > 0

  return <div className="check">
    <section className="check-side">
      <p className="tag-experiment">{L('Experiment, nur Simulation', 'Experiment, simulation only')}</p>
      <h1>{L('Landen mit einem regelbaren Triebwerk', 'Landing on a throttled engine')}</h1>
      <p>{L('Eine 5-kg-Rakete ohne Propeller. Ein Ventil regelt den Schub, die schwenkbare Düse lenkt.', 'A 5 kg rocket without propellers. A valve sets the thrust, the swinging nozzle steers.')}</p>
      <Slider id="hop" label={L('Sprunghöhe', 'Height of the hop')} min={10} max={70} step={5} value={set.hop} show={`${N(set.hop)} m`} onChange={hop => change({ hop })} />
      <Slider id="speed" label={L('Tempo', 'Speed')} min={3} max={12} step={1} value={set.speed} show={`${N(set.speed)} m/s`} onChange={speed => change({ speed })} />
      <Slider id="lag" label={L('Trägheit des Ventils', 'How slowly the valve follows')} min={0.02} max={0.4} step={0.02} value={set.lag} show={`${N(set.lag, 2)} s`} onChange={lag => change({ lag })} />
      <Slider id="tank" label={L('Temperatur des Tanks', 'Temperature of the tank')} min={0} max={27} step={1} value={set.temperature} show={`${N(set.temperature)} °C`} onChange={temperature => change({ temperature })} />
      <Slider id="ballast" label={L('Zusätzliche Masse', 'Additional mass')} min={0} max={1} step={0.1} value={set.ballast} show={`${N(set.ballast, 1)} kg`} onChange={ballast => change({ ballast })} />
      <Slider id="engine-wind" label={L('Wind bis', 'Wind up to')} min={0} max={8} step={1} value={wind} show={`${N(wind)} m/s`} onChange={setWind} />
      <label className="field">{L('Panne', 'Failure')}<select value={fault} onChange={e => setFault(e.target.value)}>{FAULTS.map(([id, t]) => <option key={id} value={id}>{L(t)}</option>)}</select></label>
      <Choice label={L('Flüge', 'Flights')} value={flights} onChange={setFlights} options={[{ value: 1, label: '1' }, { value: 10, label: '10' }, { value: 30, label: '30' }]} />
      {busy ? <button className="big" onClick={() => stop.current?.abort()}>{L('Abbrechen', 'Stop')}</button> : <button className="big go" disabled={!info.simulator} onClick={fly}>{L('Fliegen lassen', 'Fly it')}</button>}
      {!info.simulator && <p className="problem">{L('Für dieses System gibt es noch keinen fertigen Simulator.', 'There is no ready-made simulator for this system yet.')}</p>}
      {error && <p className="problem">{error}</p>}
      <p className="quiet">{L('Alle Kenndaten sind gerechnet, keine ist gemessen. Zeichnung, Quellen und offene Fragen stehen im Ordner ', 'All figures are calculated, none is measured. Drawing, sources and open questions are in the folder ')}<a href="https://github.com/JonathanHuettmann/hoplab/tree/main/engines/hybrid-80n" target="_blank" rel="noreferrer">engines/hybrid-80n</a>. {L('Vorbild ist Colibri vom Gruyère Space Program.', 'Inspired by Colibri of the Gruyère Space Program.')}</p>
    </section>
    <section className="check-main" aria-live="polite">
      {!busy && !list.length && <div className="check-empty"><p>{spec ? L(`${spec.name}. Starte einen Flug, dann siehst du hier Höhe, Schub und Tankdruck.`, `${spec.name}. Start a flight to see height, thrust and tank pressure here.`) : ''}</p></div>}
      {(busy || list.length > 0) && <div className={'verdict ' + (over ? (good === total ? 'good' : 'bad') : busy ? 'busy' : 'warn')}><Mark kind={over ? (good === total ? 'good' : 'bad') : busy ? 'busy' : 'warn'} /><strong>
        {over ? (total === 1 ? L(OUTCOMES[list[0].result.outcome] ?? { de: list[0].result.outcome, en: list[0].result.outcome }) : fault ? L(`${N(good)} von ${N(total)} Flügen gingen sicher aus`, `${N(good)} of ${N(total)} flights ended safely`) : L(`${N(good)} von ${N(total)} weich gelandet`, `${N(good)} of ${N(total)} landed softly`)) : busy ? L(`${N(list.length)} von ${N(total)} Flügen fertig`, `${N(list.length)} of ${N(total)} flights done`) : L('Abgebrochen', 'Stopped')}</strong></div>}
      {list.length > 0 && <dl className="figures">
        <Figure label={L('Höhe', 'Height') + (total > 1 ? L(', Mitte', ', median') : '')} value={N(med(r => r.apogee))} unit="m" />
        <Figure label={L('Aufsetzen', 'Touchdown') + (total > 1 ? L(', Mitte', ', median') : '')} value={N(med(r => r.touchdown), 2)} unit="m/s" />
        <Figure label={L('Kleinster Schub', 'Smallest thrust')} value={N(med(r => r.engine?.least ?? 0))} unit="N" />
        <Figure label={L('Größter Schub', 'Largest thrust')} value={N(med(r => r.engine?.most ?? 0))} unit="N" />
        <Figure label={L('Lachgas übrig', 'Nitrous oxide left')} value={N(med(r => r.engine?.left ?? 0))} unit="g" />
      </dl>}
      {trace.length > 1 && <div className="engine-charts">{([['height', L('Höhe', 'Height'), 'm', 1], ['thrust', L('Schub', 'Thrust'), 'N', 0], ['valve', L('Ventil', 'Valve'), '%', 0], ['swing', L('Düse geschwenkt', 'Nozzle swing'), '°', 1], ['tank', L('Druck im Tank', 'Tank pressure'), 'bar', 1], ['tilt', L('Neigung der Rakete', 'Tilt of the rocket'), '°', 1]] as const).map(([k, title, unit, digits]) =>
        <Chart key={k} title={title} unit={unit} digits={digits} data={line(k)} marks={[]} cursor={cursor} onCursor={setCursor} />)}</div>}
      {total > 1 && list.length > 0 && <div className="scroll"><table className="flights"><thead><tr><th>{L('Flug', 'Flight')}</th><th>{L('Ergebnis', 'Result')}</th><th>{L('Wind', 'Wind')}<small>m/s</small></th><th>{L('Höhe', 'Height')}<small>m</small></th><th>{L('Aufsetzen', 'Touchdown')}<small>m/s</small></th><th>{L('Abstand', 'Distance')}<small>m</small></th></tr></thead>
        <tbody>{[...list].sort((a, b) => a.flight - b.flight).map(f => <tr key={f.flight}><td>{N(f.flight + 1)}</td><td><Mark kind={f.passed ? 'good' : 'bad'} />{L(OUTCOMES[f.result.outcome] ?? { de: f.result.outcome, en: f.result.outcome })}</td><td>{N(f.result.wind, 1)}</td><td>{N(f.result.apogee, 1)}</td><td>{N(f.result.touchdown, 2)}</td><td>{N(f.result.distance, 2)}</td></tr>)}</tbody></table></div>}
    </section>
  </div>
}
