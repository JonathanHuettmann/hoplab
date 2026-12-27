// SPDX-License-Identifier: GPL-3.0-or-later
// Lamp test of the igniter circuit: a lamp in the place of the igniter must only light if all five conditions are true.
// Simulated flight controller only, see internal/sim/lamp.go.
import { useEffect, useRef, useState } from 'react'
import { get, post, save, type Info, type Text } from './api'
import { useLang } from './lang'
import { Mark } from './ui'

type Contacts = { box: boolean; button: boolean; cable: boolean; plug: boolean }
type Check = { id: string; total: number; done: number; bad: number; most?: number }
type Try = { check: string; contacts: Contacts; signal: boolean; want: boolean; seen: boolean; ok: boolean }
type View = {
  on: boolean; starting: boolean; problem: string; faults: string[]; contacts: Contacts; fault: string; ready: boolean; signal: boolean; relay: boolean; lamp: boolean
  busy: boolean; verdict: '' | 'passed' | 'failed' | 'stopped'; error: string; checks: Check[] | null; tries: Try[] | null
}
const HANDS: [keyof Contacts, Text][] = [
  ['box', { de: 'Sicherung am Zündgerät', en: 'Safety plug of the launch box' }], ['button', { de: 'Knopf am Zündgerät, gehalten', en: 'Button of the launch box, held' }],
  ['cable', { de: 'Kabel zur Rakete', en: 'Cable to the rocket' }], ['plug', { de: 'Sicherungsstecker an der Rakete', en: 'Safety plug of the rocket' }],
]
const FAULTS: Record<string, Text> = {
  'relay-stuck': { de: 'Relais klebt, bleibt geschlossen', en: 'Relay sticks, stays closed' }, 'box-bridged': { de: 'Sicherung am Zündgerät ist überbrückt', en: 'Safety plug of the launch box is bridged' },
  'plug-bridged': { de: 'Sicherungsstecker unterbricht nicht', en: 'Safety plug of the rocket does not interrupt' }, 'wire-off': { de: 'Signalkabel vom Relais ist ab', en: 'Signal wire of the relay is off' },
}
const CHECKS: Record<string, Text> = {
  combinations: { de: 'Alle 32 Kombinationen: Lampe nur an, wenn alle fünf Bedingungen erfüllt sind', en: 'All 32 combinations: lamp only on if all five conditions are true' },
  longest: { de: 'Signal endet von selbst nach 1,5 s', en: 'Signal ends by itself after 1.5 s' }, stop: { de: '„Stopp“ schaltet sofort ab', en: '"Stop" switches off at once' },
  restart: { de: 'Flugregler neu starten: Lampe bleibt aus', en: 'Restart the flight controller: lamp stays off' }, midway: { de: 'Neustart mitten im Signal: Lampe bleibt danach aus', en: 'Restart in the middle of the signal: lamp stays off afterwards' },
  usb: { de: 'Datenkabel ab und wieder an: Lampe bleibt aus', en: 'Data cable off and on again: lamp stays off' }, settings: { de: 'Einstellungen laden: Lampe bleibt aus', en: 'Load settings: lamp stays off' },
}

export function Lamp({ info, engine }: { info: Info; engine: boolean }) {
  const { L, N } = useLang(), [v, setV] = useState<View | null>(null), [error, setError] = useState('')
  const look = useRef(() => {}), sent = useRef(0)
  useEffect(() => {
    let id = 0, alive = true
    const run = () => { clearTimeout(id); { const n = sent.current; get<View>('lamp').then(x => { if (alive && n === sent.current) setV(x) }).catch(e => alive && setError(e.message)).finally(() => { if (alive) { clearTimeout(id); id = window.setTimeout(run, 120) } }) } }
    look.current = run; run()
    return () => { alive = false; clearTimeout(id) }
  }, [])
  const ask = (path: string, body?: unknown) => { setError(''); post('lamp/' + path, body).then(() => look.current()).catch(e => setError(e.message)) }
  // A switch moves at once. Answers that were asked for before that no longer count
  const put = (p: Partial<Pick<View, 'contacts' | 'fault'>>) => { if (!v) return; const n = { contacts: v.contacts, fault: v.fault, ...p }; sent.current++; setV({ ...v, ...n }); setError(''); post('lamp/set', n).catch(e => setError(e.message)).finally(() => { sent.current++; look.current() }) }
  const c = v?.contacts ?? { box: false, button: false, cable: false, plug: false }, on = !!v?.on, busy = !!v?.busy, idle = on && !busy
  const checks = v?.checks ?? [], tries = v?.tries ?? [], bad = checks.filter(x => x.bad > 0)
  const toFile = () => save('lamp-test-simulated.csv', ['check,launch box plug,button,cable,rocket plug,signal S9,lamp expected,lamp seen,passed', ...tries.map(t => [t.check, ...HANDS.map(([k]) => t.contacts[k]), t.signal, t.want, t.seen, t.ok].map(x => x === true ? 1 : x === false ? 0 : x).join(','))].join('\n') + '\n', 'text/csv')

  return <div className="check">
    <section className="check-side">
      <CheckTabs lamp />
      <h1>{L('Zündkreis mit Lampe', 'Igniter circuit with a lamp')}</h1>
      <p>{L('Statt des Zünders hängt eine Lampe im Zündkreis. Sie darf nur leuchten, wenn alle fünf Bedingungen gleichzeitig erfüllt sind.', 'A lamp takes the place of the igniter. It may only light if all five conditions are true at the same time.')}</p>
      <p className="note-line"><Mark kind="info" /><span>{L('Nur simuliert: Flugregler, Relais und Lampe laufen im Computer. Ein echter Flugregler bekommt von hier kein Signal.', 'Simulated only: flight controller, relay and lamp run in the computer. A real flight controller gets no signal from here.')}</span></p>
      {engine && <p className="note-line"><Mark kind="info" /><span>{L('Deine Rakete hat ein regelbares Triebwerk. Dieser Zündkreis gehört zu Raketen mit Feststoffmotor.', 'Your rocket has a throttled engine. This circuit belongs to rockets with a solid motor.')}</span></p>}
      {!on ? <button className="big go" disabled={!v || v.starting || !info.simulator} onClick={() => ask('start')}>{v?.starting ? L('Startet ...', 'Starting ...') : L('Simulierten Flugregler starten', 'Start the simulated flight controller')}</button> : <>
        <button className="big go" disabled={busy || !v!.ready} onClick={() => ask('test')}>{busy ? L('Test läuft ...', 'Test is running ...') : L('Ganzen Test fahren', 'Run the whole test')}</button>
        {!busy && <p className="quiet">{L('Dauert etwa eine halbe Minute, auf langsamen Rechnern länger.', 'Takes about half a minute, longer on slow computers.')}</p>}
        <h2>{L('Von Hand ausprobieren', 'Try it by hand')}</h2>
        <div className="lamp-hands">{HANDS.map(([k, t]) => <label key={k} className="switch"><input type="checkbox" checked={c[k]} disabled={!idle} onChange={e => put({ contacts: { ...c, [k]: e.target.checked } })} /><span>{L(t)}</span></label>)}</div>
        <div className="actions"><button disabled={!idle || !v!.ready || v!.signal} onClick={() => ask('press')}>{L('Signal an S9 geben', 'Send the signal to S9')}</button><button disabled={!idle || !v!.signal} onClick={() => ask('cut')}>{L('Stopp', 'Stop')}</button></div>
        <label className="field" htmlFor="lamp-fault">{L('Fehler einbauen: Findet ihn der Test?', 'Build in a mistake: does the test find it?')}<select id="lamp-fault" value={v!.fault} disabled={!idle} onChange={e => put({ fault: e.target.value })}>
          <option value="">{L('Kein Fehler', 'No mistake')}</option>{v!.faults.map(f => <option key={f} value={f}>{FAULTS[f] ? L(FAULTS[f]) : f}</option>)}</select></label>
      </>}
      {!info.simulator && <p className="problem">{L('Für dieses System gibt es noch keinen fertigen Simulator.', 'There is no ready-made simulator for this system yet.')}</p>}
      {(error || v?.problem || v?.error) && <p className="problem" role="alert">{error || v?.problem || v?.error}</p>}
    </section>
    <section className="check-main lamp-main">
      <figure className="lamp-figure"><Circuit c={c} relay={!!v?.relay} signal={!!v?.signal} lamp={!!v?.lamp} /></figure>
      {!checks.length && <section><h2>{L('Das prüft der ganze Test', 'What the whole test checks')}</h2><ul className="faults">{Object.values(CHECKS).map(t => <li key={t.en}>{L(t)}</li>)}</ul></section>}
      {checks.length > 0 && <>
        <div className={'verdict ' + (busy ? 'busy' : v!.verdict === 'passed' ? 'good' : v!.verdict === 'failed' ? 'bad' : 'warn')} role="status"><Mark kind={busy ? 'busy' : v!.verdict === 'passed' ? 'good' : v!.verdict === 'failed' ? 'bad' : 'warn'} />
          <strong>{busy ? L(`${N(tries.length)} von ${N(checks.reduce((s, x) => s + x.total, 0))} Versuchen`, `${N(tries.length)} of ${N(checks.reduce((s, x) => s + x.total, 0))} attempts`) : v!.verdict === 'passed' ? L('Bestanden: Die Lampe leuchtete nur, wenn sie durfte', 'Passed: the lamp was only on when it was allowed to be') : v!.verdict === 'failed' ? L(`Nicht bestanden: ${N(bad.length)} von ${N(checks.length)} Prüfungen mit Fehlern`, `Failed: mistakes in ${N(bad.length)} of ${N(checks.length)} checks`) : L('Abgebrochen', 'Stopped')}</strong>
          {!busy && <button onClick={toFile}>{L('Protokoll laden (CSV)', 'Download the record (CSV)')}</button>}</div>
        <div className="scroll"><table className="flights lamp-checks"><thead><tr><th>{L('Prüfung', 'Check')}</th><th>{L('Versuche', 'Attempts')}</th><th>{L('Fehler', 'Mistakes')}</th><th>{L('Längste Zeit', 'Longest time')}</th></tr></thead>
          <tbody>{checks.map(x => <tr key={x.id}><td><Mark kind={x.bad ? 'bad' : x.done === x.total ? 'good' : x.done ? 'busy' : 'wait'} />{CHECKS[x.id] ? L(CHECKS[x.id]) : x.id}</td><td>{N(x.done)} / {N(x.total)}</td><td>{x.done ? N(x.bad) : ''}</td><td>{x.id === 'longest' || x.id === 'stop' ? x.done ? N(x.most ?? 0, 2) + ' s' : '' : ''}</td></tr>)}</tbody></table></div>
        <Combinations tries={tries.filter(t => t.check === 'combinations')} />
      </>}
      <p className="quiet"><a href="https://github.com/JonathanHuettmann/hoplab/blob/main/docs/ignition.md" target="_blank" rel="noreferrer">{L('So ist der Zündkreis gedacht (Englisch)', 'How the igniter circuit is meant to work')}</a>. {L('Ein Entwurf, den noch niemand gebaut hat. Ein bestandener simulierter Test ersetzt den Test mit echter Lampe nicht.', 'A design nobody has built yet. A simulated test that passes does not replace the one with a real lamp.')}</p>
    </section>
  </div>
}

/** Test flights and lamp test are the two parts of Check. */
export function CheckTabs({ lamp }: { lamp?: boolean }) {
  const { L } = useLang()
  return <nav className="check-tabs" aria-label={L('Prüfen', 'Check')}><a href="#check" aria-current={lamp ? undefined : 'page'}>{L('Testflüge', 'Test flights')}</a><a href="#check/lamp" aria-current={lamp ? 'page' : undefined}>{L('Zündkreis', 'Igniter circuit')}</a></nav>
}

/** 16 positions of the four contacts, each without and with the signal */
function Combinations({ tries }: { tries: Try[] }) {
  const { L } = useLang(), cols = Array.from({ length: Math.ceil(tries.length / 2) }, (_, i) => [tries[2 * i], tries[2 * i + 1]] as [Try, Try | undefined])
  if (!cols.length) return null
  const lamp = (t?: Try) => t && <span className={'lamp-dot' + (t.seen ? ' lit' : '') + (t.ok ? '' : ' wrong')} title={(t.seen ? L('Lampe an', 'Lamp on') : L('Lampe aus', 'Lamp off')) + (t.ok ? '' : ', ' + L('falsch', 'wrong'))}>{t.ok ? '' : '!'}<span className="sr">{t.seen ? L('an', 'on') : L('aus', 'off')}</span></span>
  return <section><h2>{L('Die Kombinationen', 'The combinations')}</h2><div className="scroll"><table className="combinations"><tbody>
    {HANDS.map(([k, t]) => <tr key={k}><th scope="row">{L(t)}</th>{cols.map(([a], i) => <td key={i}>{a.contacts[k] ? L('zu', 'closed') : <span className="open">{L('offen', 'open')}</span>}</td>)}</tr>)}
    <tr className="lamp-row"><th scope="row">{L('Lampe ohne Signal', 'Lamp without the signal')}</th>{cols.map(([a], i) => <td key={i}>{lamp(a)}</td>)}</tr>
    <tr><th scope="row">{L('Lampe mit Signal an S9', 'Lamp with the signal on S9')}</th>{cols.map(([, b], i) => <td key={i}>{lamp(b)}</td>)}</tr>
  </tbody></table></div></section>
}

function Circuit({ c, relay, signal, lamp }: { c: Contacts; relay: boolean; signal: boolean; lamp: boolean }) {
  const { L } = useLang()
  const gaps: [number, boolean, string, string][] = [[150, c.box, '1', L('Sicherung', 'Safety plug')], [270, c.button, '2', L('Knopf', 'Button')], [390, c.cable, '3', L('Kabel', 'Cable')], [530, relay, '4', L('Relais, S9', 'Relay, S9')], [660, c.plug, '5', L('Sicherung', 'Safety plug')]]
  return <svg viewBox="22 28 766 206" role="img" aria-label={L('Zündkreis: ', 'Igniter circuit: ') + (lamp ? L('Lampe an', 'lamp on') : L('Lampe aus', 'lamp off'))} className={lamp ? 'live' : ''}>
    <rect x="30" y="36" width="300" height="190" className="zone" /><rect x="450" y="36" width="330" height="190" className="zone" />
    <text x="40" y="52" className="small">{L('AM BODEN', 'ON THE GROUND')}</text><text x="460" y="52" className="small">{L('IN DER RAKETE', 'IN THE ROCKET')}</text>
    <path className="wire" d="M80 105H134M166 105H254M286 105H374M406 105H514M546 105H644M676 105H740V128M740 172V200H80V172M80 128V105" />
    {gaps.map(([x, closed, n, name]) => <g key={n} className={closed ? 'closed' : ''}><path className="arm" d={closed ? `M${x - 16} 105H${x + 16}` : `M${x - 16} 105L${x + 13} 88`} /><circle className="end" cx={x - 16} cy="105" r="4.500" /><circle className="end" cx={x + 16} cy="105" r="4.500" />
      <circle className="no" cx={x} cy="72" r="10" /><text x={x} y="76.500" textAnchor="middle" className="no-text">{n}</text><text x={x} y="132" textAnchor="middle">{name}</text></g>)}
    <rect x="56" y="128" width="48" height="44" className="box" /><text x="80" y="148" textAnchor="middle">+</text><text x="80" y="165" textAnchor="middle">-</text>
    <g className="bulb"><circle cx="740" cy="150" r="22" /><path d="M724.500 134.500l31 31M755.500 134.500l-31 31" /></g><text x="708" y="155" textAnchor="end" className="strong">{lamp ? L('Lampe an', 'Lamp on') : L('Lampe aus', 'Lamp off')}</text>
    <path className={'sig' + (signal ? ' on' : '')} d="M530 180V140" /><text x="544" y="184" className="small">{signal ? L('Signal vom Flugregler', 'Signal from the flight controller') : L('kein Signal', 'no signal')}</text>
  </svg>
}
