// SPDX-License-Identifier: GPL-3.0-or-later
// What the software switches on the rocket: which output, when, through which parts, and what is still missing.
import type { Project, Text } from '../api'
import { useLang } from '../lang'
import { Mark } from '../ui'
import { FLAP_PADS, hasFlaps, outputsLeft, payloadPad, type Output } from './wiring'

const T = (en: string, de: string): Text => ({ en, de })
type State = 'ready' | 'open' | 'locked'
export type Switched = { id: string; pad: string; name: Text; when: Text; how: Text; state: State; missing?: Text; own?: boolean }

export function switched(p: Project, outputs: Output[]): Switched[] {
  const high = !!p.rocket.airframe && !p.rocket.engine, two = p.rocket.stages === 2, cargo = high && p.payload.some(x => x.module === 'cansat')
  const list: Switched[] = [
    { id: 'motors', pad: 'S1 - S4', name: T('Propellers', 'Propeller'), state: 'ready', how: T('Motor controller', 'Motorregler'),
      when: high ? T('From the unfolding near the top until the landing', 'Vom Ausklappen nahe dem Gipfel bis zur Landung') : T('From 2.5 s before ignition until the landing', 'Ab 2,5 s vor der Zündung bis zur Landung') },
    { id: 'ignition', pad: 'S9', name: T('Solid motor', 'Feststoffmotor'), state: 'locked', how: T('Relay switch, safety plug, launch box on the ground, igniter', 'Relaisschalter, Sicherungsstecker, Zündgerät am Boden, Zünder'),
      when: high ? T('1 s after the start, if nobody stops it', '1 s nach dem Start, wenn niemand abbricht') : T('After 2.5 s with running propellers, if nobody stops it. Off again as soon as the motor burns, or after 1.5 s', 'Nach 2,5 s mit laufenden Propellern, wenn niemand abbricht. Wieder aus, sobald der Motor brennt, spätestens nach 1,5 s'),
      missing: T('HopLab gives no ignition signal on a real rocket yet', 'HopLab gibt auf einer echten Rakete noch kein Zündsignal') },
  ]
  if (two && !high) list.push({ id: 'second', pad: 'S8', name: T('Second pair of motors', 'Zweites Motorpaar'), state: 'locked', how: T('Needs a power source of its own on board', 'Braucht eine eigene Stromquelle an Bord'),
    when: T('In flight, only upright, without spin, above 8 m and still climbing', 'Im Flug, nur aufrecht, ohne Drall, über 8 m und noch steigend'), missing: T('Circuit not designed yet', 'Schaltung noch nicht entworfen') })
  if (high) list.push(
    ...(cargo ? [{ id: 'hatch', pad: 'S7', name: T('Side hatch, lets out the satellite', 'Seitenklappe, setzt den Satelliten aus'), state: 'ready' as const, how: T('Servo pulls the latch pin, two springs push', 'Servo zieht den Riegelstift, zwei Federn drücken'),
      when: T('Shortly before the top, as soon as it climbs slower than 14 m/s', 'Kurz vor dem Gipfel, sobald sie langsamer als 14 m/s steigt') }] : []),
    { id: 'unfold', pad: 'S8', name: T('Arms, then legs', 'Ausleger, dann Beine'), state: 'open', how: T('Latches of arms and legs', 'Verriegelung von Auslegern und Beinen'),
      when: T('Arms at the top. Legs when it stands upright, at about 130 m', 'Ausleger am Gipfel. Beine nach dem Aufrichten, bei etwa 130 m'), missing: T('Not designed yet, simulated only', 'Noch nicht konstruiert, nur simuliert') })
  list.push({ id: 'chute', pad: 'S10', name: T('Emergency parachute', 'Notfallschirm'), state: high ? 'open' : 'ready', how: T('Servo lets go of a cord, a spring pushes the parachute and the bay out', 'Servo lässt eine Schnur los, eine Feder drückt Fallschirm und Fach heraus'),
    when: T('Only in an emergency: loses its position, spins, falls too fast or tips over', 'Nur im Notfall: Position verloren, Drall, zu schneller Fall oder Umkippen'), ...(high && { missing: T('Designed for the standard rocket, not for this one yet', 'Für die Standard-Rakete konstruiert, für diese noch nicht') }) })
  if (hasFlaps(p.rocket)) list.push({ id: 'flaps', pad: FLAP_PADS.map(x => x.pad).join(', '), name: T('Flaps on the tail fins', 'Klappen an den Heckflossen'), state: 'ready', how: T('Four servos on a 5 V supply of their own', 'Vier Servos an einem eigenen 5-V-Netzteil'),
    when: T('While climbing faster than 6 m/s. On the pad they answer when you lean the rocket by hand', 'Beim Steigen ab 6 m/s. Auf dem Startplatz antworten sie, wenn du die Rakete von Hand neigst') })
  outputs.slice(0, outputsLeft(p.rocket)).forEach((o, i) => list.push({ id: 'own-' + i, pad: payloadPad(i, hasFlaps(p.rocket)).pad, name: { en: `${o.module.en}: ${o.output.en}`, de: `${o.module.de}: ${o.output.de}` }, state: 'ready', own: true, how: T('Your payload', 'Deine Nutzlast'), when: T('Whenever your steps in Program say so', 'Wann immer deine Schritte im Programm es sagen') }))
  return list
}

export function Outputs({ project, outputs }: { project: Project; outputs: Output[] }) {
  const { L } = useLang(), list = switched(project, outputs)
  return <div className="scroll"><table className="outputs"><thead><tr><th>{L('Was', 'What')}</th><th>{L('Wann', 'When')}</th><th>{L('Womit', 'How')}</th><th>{L('Ausgang', 'Output')}</th></tr></thead>
    <tbody>{list.map(o => <tr key={o.id}><th scope="row"><div><Mark kind={o.state === 'ready' ? 'good' : o.state === 'locked' ? 'bad' : 'warn'} /><span>{L(o.name)}<small>{o.own ? L('Nutzlastprogramm', 'Payload program') : L('Flugprogramm', 'Flight program')}</small></span></div></th>
      <td>{L(o.when)}</td><td>{L(o.how)}{o.missing && <small className="gap">{L(o.missing)}</small>}</td><td><b>{o.pad}</b></td></tr>)}</tbody></table></div>
}
