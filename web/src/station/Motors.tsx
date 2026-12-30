// SPDX-License-Identifier: GPL-3.0-or-later
// Motor check without propellers: does the right motor turn, and in the right direction? See internal/stand/turn.go.
import { useEffect, useRef, useState } from 'react'
import { get, post, type Text } from '../api'
import { useLang } from '../lang'
import { Choice, Mark } from '../ui'
import { useStation } from './data'

type Row = { motor: number; throttle: number; rest: number; amps: number; done: boolean }
type View = { ready: string; volts: number; running: boolean; mine: boolean; motor: number; rows: Row[]; error: string; steps: number[]; seconds: number }
type Answer = 'right' | 'reversed' | 'other'

const T = (de: string, en: string): Text => ({ de, en })
/** Seen from above with the front at the top. Motors 1 and 2 turn against the clock, 3 and 4 with it */
export const PLACES: { n: number; x: number; y: number; clockwise: boolean; arm: Text }[] = [
  { n: 1, x: 200, y: 120, clockwise: false, arm: T('rechts', 'right') }, { n: 2, x: 40, y: 120, clockwise: false, arm: T('links', 'left') },
  { n: 3, x: 120, y: 40, clockwise: true, arm: T('vorn', 'front') }, { n: 4, x: 120, y: 200, clockwise: true, arm: T('hinten', 'back') },
]
/** The server answers in English */
const GERMAN: [RegExp, string][] = [
  [/^connect the flight controller first.*/, 'Verbinde zuerst den Flugregler: „Echte Rakete verbinden“, oben rechts.'], [/^only the computer that connected.*/, 'Nur der Rechner, der den Flugregler verbunden hat, darf Motoren drehen.'],
  [/^not connected$/, 'Der Flugregler ist nicht verbunden.'], [/^the flight controller does not answer$/, 'Der Flugregler antwortet nicht.'], [/^the flight controller does not measure the battery$/, 'Steck den Akku an. Über USB drehen die Motoren nicht.'],
  [/^the battery has only ([\d.]+) V.*/, 'Der Akku hat nur $1 V. Lade ihn zuerst.'], [/^([\d.]+) V do not fit a battery with (\d+) cells$/, '$1 V passen nicht zu einem Akku mit $2 Zellen.'], [/^the battery is empty$/, 'Akku leer.'],
  [/^motor (\d) draws ([\d.]+) A.*/, 'Motor $1 zieht $2 A, viel zu viel ohne Propeller. Akku ab und nachsehen, ob etwas klemmt.'], [/^stopped$/, 'Angehalten.'], [/^the page was closed$/, 'Angehalten, weil die Seite nicht mehr offen war.'],
  [/^not while the motors are armed$/, 'Die Motoren sind noch scharf. Warte einen Moment.'], [/^a test is already running$/, 'Es läuft schon ein Test.'], [/^the flight controller is still busy.*/, 'Der Flugregler ist noch beschäftigt.'],
  [/^load the HopLab settings.*/, 'Spiel zuerst die HopLab-Einstellungen auf den Flugregler.'],
]

export function Motors() {
  const { L, N, lang } = useLang(), s = useStation(), [v, setV] = useState<View | null>(null), [safe, setSafe] = useState(false), [throttle, setThrottle] = useState(5), [error, setError] = useState(''), [answers, setAnswers] = useState<Record<number, Answer>>({})
  const look = useRef(() => {})
  useEffect(() => {
    let alive = true, id = 0
    const ask = async () => { clearTimeout(id); let next = 1000; try { const x = await get<View>('motors'); if (!alive) return; setV(x); if (x.running) next = 150 } catch { /* the banner says that HopLab is gone */ } if (alive) { clearTimeout(id); id = window.setTimeout(ask, next) } }
    look.current = ask; ask()
    const gone = () => { if (document.hidden) post('motors/stop').catch(() => {}) }
    document.addEventListener('visibilitychange', gone)
    return () => { alive = false; clearTimeout(id); document.removeEventListener('visibilitychange', gone) }
  }, [s.id])
  // Whoever connects another rocket has to look at the propellers again
  useEffect(() => { setSafe(false); setAnswers({}) }, [s.id])

  const say = (t: string) => { if (lang !== 'de') return t; const m = GERMAN.find(([r]) => r.test(t)); return m ? t.replace(m[0], m[1]).replace(/(\d)\.(\d)/g, '$1,$2') : t }
  if (s.project.rocket.engine) return <p className="pane-empty">{L('Diese Rakete hat ein Triebwerk und keine Propeller.', 'This rocket has an engine and no propellers.')}</p>
  if (!v) return <p className="pane-empty">{L('Lädt ...', 'Loading ...')}</p>
  const can = safe && !v.ready && !v.running
  const start = (motor: number) => { setError(''); setAnswers(a => motor ? Object.fromEntries(Object.entries(a).filter(([n]) => +n !== motor)) : {}); post('motors/start', { motor, throttle, safe }).then(() => look.current()).catch(e => setError(e.message)) }
  const row = (n: number) => v.rows.find(r => r.motor === n), answered = Object.keys(answers).length, all = PLACES.every(p => answers[p.n] === 'right')
  const trouble = PLACES.filter(p => answers[p.n] && answers[p.n] !== 'right')
  return <div className="scroll-pane motors">
    <label className="tick warning"><input id="props-off" type="checkbox" checked={safe} disabled={v.running} onChange={e => setSafe(e.target.checked)} /><span><b>{L('Alle Propeller sind ab.', 'All propellers are off.')}</b> {L('Finger und Kabel sind weg von den Motoren.', 'Fingers and cables are clear of the motors.')}</span></label>
    <Top turning={v.motor} answers={answers} />
    <Choice label={L('Gas', 'Throttle')} value={throttle} options={v.steps.map(t => ({ value: t, label: N(t) + ' %' }))} onChange={setThrottle} />
    {v.running ? <button className="stop big" onClick={() => post('motors/stop').then(() => look.current()).catch(e => setError(e.message))}>{v.motor ? L(`Motor ${v.motor} dreht: Stopp`, `Motor ${v.motor} turns: stop`) : L('Stopp', 'Stop')}</button>
      : <button className="go big" disabled={!can} onClick={() => start(0)}>{L('Alle vier nacheinander drehen', 'Turn all four, one by one')}</button>}
    {v.ready && !v.running && <p className="note-line"><Mark kind="wait" /><span>{say(v.ready)}</span></p>}
    {(error || (!v.running && v.error)) && <p className="problem" role="alert">{say(error || v.error)}</p>}
    <ul className="motor-rows">{PLACES.map(({ n, clockwise, arm }) => { const r = row(n), a = answers[n]
      return <li key={n} className={v.motor === n ? 'on' : ''}><b>M{n}</b><span>{L(arm)}, {clockwise ? L('im Uhrzeigersinn', 'clockwise') : L('gegen den Uhrzeigersinn', 'counter-clockwise')}{r && <small>{N(r.throttle)} %, {L('bis', 'up to')} {N(r.amps, 2)} A</small>}</span>
        <button disabled={!can} onClick={() => start(n)}>{L('Drehen', 'Turn')}</button>
        {r && v.motor !== n && <div className="answers" role="group" aria-label={L(`Wie drehte Motor ${n}?`, `How did motor ${n} turn?`)}>{([['right', L('Richtig herum', 'Right way')], ['reversed', L('Falsch herum', 'Wrong way')], ['other', L('Gar nicht oder ein anderer', 'Not at all, or another one')]] as const).map(([k, t]) => <button key={k} aria-pressed={a === k} onClick={() => setAnswers(x => ({ ...x, [n]: k }))}>{t}</button>)}</div>}</li> })}</ul>
    {all && <p className="ok-line" role="status"><Mark kind="good" />{L('Alle vier Motoren stimmen.', 'All four motors are right.')}</p>}
    {trouble.map(p => <p key={p.n} className="note-line"><Mark kind="bad" /><span>{answers[p.n] === 'reversed' ? L(`Motor ${p.n}: Akku ab, dann zwei seiner drei Kabel am Motorregler tauschen. Egal welche zwei.`, `Motor ${p.n}: battery off, then swap two of its three wires at the motor controller. Any two.`) : L(`Motor ${p.n}: Stand alles still, nimm 7 oder 10 %. Drehte ein anderer, sitzt er am falschen Platz oder seine Signalader ist vertauscht.`, `Motor ${p.n}: if nothing moved, take 7 or 10 %. If another one turned, it sits in the wrong place or its signal wire is swapped.`)}</span></p>)}
    {!answered && !v.rows.length && <p className="quiet">{L(`Jeder dreht ${N(v.seconds)} s. Ein Fähnchen aus Klebeband zeigt die Richtung.`, `Each turns for ${N(v.seconds)} s. A flag of tape shows the direction.`)}</p>}
  </div>
}

/** The rocket from above: where the motors are and which way they have to turn */
function Top({ turning, answers }: { turning: number; answers: Record<number, Answer> }) {
  const { L } = useLang(), R = 27
  return <svg className="motors-top" viewBox="0 -14 240 254" role="img" aria-label={L('Rakete von oben: Motor 3 vorn, 4 hinten, 1 rechts, 2 links. 1 und 2 drehen gegen den Uhrzeigersinn, 3 und 4 im Uhrzeigersinn.', 'Rocket from above: motor 3 at the front, 4 at the back, 1 right, 2 left. 1 and 2 turn counter-clockwise, 3 and 4 clockwise.')}>
    <path className="arms" d="M40 120H200M120 40V200" /><circle className="body" cx="120" cy="120" r="30" /><text x="120" y="124" textAnchor="middle" className="small">{L('von oben', 'from above')}</text>
    <text x="120" y="-2" textAnchor="middle" className="small">{L('vorn, USB-Seite', 'front, USB side')}</text>
    {PLACES.map(({ n, x, y, clockwise }) => { const d = clockwise ? 1 : -1 // an open ring with an arrow head at its end
      return <g key={n} className={(turning === n ? 'on ' : '') + (answers[n] ? answers[n] === 'right' ? 'good' : 'bad' : '')}><circle cx={x} cy={y} r={R - 9} />
        <path className="turn" d={`M${x - d * R} ${y}A${R} ${R} 0 1 ${clockwise ? 1 : 0} ${x} ${y + R}`} /><path className="head" d={`M${x - d * 8} ${y + R}L${x + d * 3} ${y + R - 6}V${y + R + 6}Z`} />
        <text x={x} y={y + 5} textAnchor="middle">{n}</text></g> })}
  </svg>
}
