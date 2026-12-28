// SPDX-License-Identifier: GPL-3.0-or-later
// Everything about soldering on one page: tools, lengths, the way it is done, tests, and what to do when it went wrong.
import { useLang } from '../lang'
import type { Text } from '../api'
import { draw } from './boards'
import type { Payload } from './wiring'

const T = (de: string, en: string): Text => ({ de, en })
const TOOLS: [Text, Text][] = [
  [T('Lötkolben mit Temperaturregelung', 'Soldering iron with temperature control'), T('ab 60 W, dazu eine feine und eine breite Spitze', '60 W or more, with a fine and a wide tip')],
  [T('Lötzinn 0,5 bis 0,8 mm', 'Solder 0.5 to 0.8 mm'), T('mit Flussmittelkern, verbleit lötet sich leichter', 'with flux core, leaded solder is easier')],
  [T('Flussmittel', 'Flux'), T('als Stift oder Gel, für Elektronik, kein Lötfett vom Klempner', 'pen or gel for electronics, no plumbing flux')],
  [T('Abisolierzange, Seitenschneider, Pinzette', 'Wire stripper, side cutter, tweezers'), T('die Zange muss 26 AWG können', 'the stripper has to handle 26 AWG')],
  [T('Dritte Hand oder Klebeband', 'Helping hands or tape'), T('die Platine darf beim Löten nicht wandern', 'the board must not move while you solder')],
  [T('Multimeter mit Durchgangsprüfer', 'Multimeter with continuity test'), T('ohne geht es nicht', 'you cannot do without')],
  [T('Schrumpfschlauch, Entlötlitze, Lupe', 'Heat-shrink tube, desoldering braid, magnifying glass'), T('', '')],
]
const JOBS: [Text, string, Text, string, Text][] = [
  [T('Signale und 5 V am Flugregler', 'Signals and 5 V on the flight controller'), '26 AWG', T('2 mm', '2 mm'), '350 °C', T('1 Sekunde, feine Spitze', '1 second, fine tip')],
  [T('Motorkabel am Motorregler', 'Motor wires on the motor controller'), '20 AWG', T('3 mm', '3 mm'), '380 °C', T('2 bis 3 Sekunden, breite Spitze', '2 to 3 seconds, wide tip')],
  [T('Akkukabel am Motorregler und XT60', 'Battery wires on motor controller and XT60'), '12 AWG', T('5 mm', '5 mm'), '400 °C', T('5 Sekunden und länger, breiteste Spitze', '5 seconds and more, widest tip')],
  [T('Kabel an Kabel', 'Wire to wire'), T('beliebig', 'any').en, T('8 mm', '8 mm'), '350 °C', T('ineinanderdrehen, Schrumpfschlauch vorher aufschieben', 'twist together, slide heat-shrink tube on first')],
]
const TROUBLE: [Text, Text][] = [
  [T('Das Lot perlt ab', 'The solder forms beads'), T('Pad oder Kabel ist schmutzig oder zu kalt. Flussmittel drauf, erst das Pad erhitzen, dann das Lot dazu.', 'Pad or wire is dirty or too cold. Add flux, heat the pad first, then add solder.')],
  [T('Zwei Pads sind verbunden', 'Two pads are joined'), T('Flussmittel drauf, Entlötlitze auflegen und mit der Spitze erhitzen. Sie saugt das Lot auf.', 'Add flux, lay the braid on it and heat it with the tip. It soaks up the solder.')],
  [T('Die Lötstelle ist matt und rau', 'The joint is dull and rough'), T('Etwas Flussmittel, noch einmal kurz erhitzen, bis es fließt. Dann nicht bewegen, bis es fest ist.', 'A little flux, heat it once more until it flows. Then keep it still until it is solid.')],
  [T('Das Kabel ist falsch angelötet', 'The wire is on the wrong pad'), T('Lot erhitzen und das Kabel abheben. Nie am kalten Kabel ziehen, das reißt das Pad ab.', 'Heat the solder and lift the wire off. Never pull on a cold joint, that tears the pad off.')],
  [T('Ein Pad ist abgerissen', 'A pad came off'), T('5V und G gibt es mehrfach, nimm ein anderes. Fehlt ein Signalpad, schau im Plan des Herstellers nach einer zweiten Stelle.', '5V and G exist several times, use another one. For a signal pad look for a second spot in the plan of the maker.')],
  [T('5V piept gegen G', '5V beeps against G'), T('Keinen Strom anlegen. Das zuletzt angelötete Kabel ablöten und wieder messen, bis es still ist.', 'Do not connect power. Take off the wire you soldered last and measure again until it is silent.')],
]

export function Solder({ payload }: { payload: Payload }) {
  const { L } = useLang()
  return <div className="solder">
    <div className="circuit" role="img" aria-label={L('So lötet man ein Kabel an ein Pad', 'How to solder a wire to a pad')} dangerouslySetInnerHTML={{ __html: draw({ show: 'solder' }, payload, t => L(t)) }} />
    <h3>{L('Alle Kabel auf einen Blick', 'All wires at a glance')}</h3>
    <div className="circuit" role="img" aria-label={L('Zuschnitt aller Kabel', 'Cutting list of all wires')} dangerouslySetInnerHTML={{ __html: draw({ show: 'cuts' }, payload, t => L(t)) }} />
    <div className="scroll"><table className="parts"><thead><tr><th>{L('Was', 'What')}</th><th>{L('Kabel', 'Wire')}</th><th>{L('Abisolieren', 'Strip')}</th><th>{L('Lötspitze', 'Iron')}</th><th>{L('Dauer', 'Time')}</th></tr></thead>
      <tbody>{JOBS.map(([a, b, c, d, e]) => <tr key={a.en}><th scope="row">{L(a)}</th><td>{b === 'any' ? L('beliebig', 'any') : b}</td><td>{L(c)}</td><td>{d}</td><td>{L(e)}</td></tr>)}</tbody></table></div>
    <div className="solder-two"><section><h3>{L('Das brauchst du', 'What you need')}</h3><ul>{TOOLS.map(([a, b]) => <li key={a.en}><b>{L(a)}</b>{b.en && <small>{L(b)}</small>}</li>)}</ul></section>
      <section><h3>{L('Wenn es schiefgeht', 'When it goes wrong')}</h3><dl>{TROUBLE.map(([a, b]) => <div key={a.en}><dt>{L(a)}</dt><dd>{L(b)}</dd></div>)}</dl></section></div>
    <p className="warning">{L('Immer ohne USB und ohne Akku löten. Fenster auf, Dämpfe nicht einatmen, danach Hände waschen.', 'Always solder without USB and without battery. Open a window, do not breathe the fumes, wash your hands afterwards.')}</p>
  </div>
}
