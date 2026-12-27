// SPDX-License-Identifier: GPL-3.0-or-later
// Messages of the rocket in words.
import type { FlightEvent, Info, Project, RocketConfig, Text } from './api'
import { phaseName } from './lang'
import { eventOrigin, sensor } from './wire/catalog'
import { CAMERAS, moduleName, withCameras } from './project'

/** ArduPilot takes a throttled engine for a propeller at its limit */
export const worthSaying = (e: FlightEvent, engine: boolean) => !(e.kind === 'message' && /^((hybrid|high) )?script loaded$/.test(e.text)) && !(engine && e.text.startsWith('Potential Thrust Loss'))

export function sayEvent(e: FlightEvent, project: Project, info: Info, kind: string, L: (de: string | Text, en?: string) => string): string {
  if (e.kind === 'phase') return L(phaseName(e.text, kind))
  if (e.kind === 'payload') {
    const m = /^(\S+)\.(\S+) (on|off|\d+)$/.exec(e.text)
    if (m) { const all = withCameras(project), i = all.findIndex(p => p.uid === m[1]), mod = info.parts.find(x => x.id === all[i]?.module), o = mod?.outputs?.find(x => x.id === m[2]); if (mod && o) return `${m[1] === CAMERAS ? L('Kameras', 'Cameras') : moduleName(all, i, mod, L)}: ${L(o.name)} ${m[3] === 'on' ? L('an', 'on') : m[3] === 'off' ? L('aus', 'off') : m[3] + ' %'}` }
    if (e.text === 'recording on') return L('Aufzeichnung läuft', 'Recording')
    if (e.text === 'recording off') return L('Aufzeichnung beendet', 'Recording stopped')
  }
  const check = /^check (\w+) (-?[\d.]+)$/.exec(e.text)
  if (check) return sayCheck(check[1], +check[2], L)
  if (e.text.startsWith('checked ')) return L('Selbsttest: wieder in Ordnung', 'Self-test: fine again')
  const lift = /^lift-off at (\d+) % of the planned thrust$/.exec(e.text)
  if (lift) return L(`Abgehoben bei ${lift[1]} % des berechneten Schubs`, `Lifted off at ${lift[1]} % of the calculated thrust`)
  const ends: Record<string, Text> = {
    'stopped: tilt': { de: 'Motoren aus: Rakete kippt', en: 'Motors off: rocket tipping over' }, 'stopped: spin': { de: 'Motoren aus: Rakete dreht sich', en: 'Motors off: rocket spinning' },
    'stopped: no lift-off': { de: 'Motoren aus: Der Schub reicht nicht zum Abheben', en: 'Motors off: not enough thrust to lift off' },
    'landing: too high': { de: 'Landet: zu hoch', en: 'Landing: too high' }, 'landing: drift': { de: 'Landet: zu weit abgetrieben', en: 'Landing: drifted too far' }, 'position lost': { de: 'Position verloren', en: 'Position lost' },
  }
  if (ends[e.text]) return L(ends[e.text])
  const two = e.text.match(/^height (-?\d+) or (-?\d+) m\?$/)
  if (two) return L(`Höhe unsicher: Barometer ${two[1]} m, GPS ${two[2]} m. Die Rakete nimmt die niedrigere.`, `Height unsure: barometer ${two[1]} m, GPS ${two[2]} m. The rocket uses the lower one.`)
  if (e.text === 'emergency: tilt') return L('Notfall: Rakete kippt', 'Emergency: rocket tipping over')
  if (e.text === 'satellite out') return L('Satellit ist draußen', 'Satellite is out')
  if (e.text === 'emergency: an arm stays shut') return L('Notfall: Ein Ausleger klappt nicht aus', 'Emergency: an arm stays shut')
  if (e.text === 'emergency: position lost') return L('Notfall: Position verloren', 'Emergency: position lost')
  if (e.text === 'emergency: too fast') return L('Notfall: Rakete fällt zu schnell', 'Emergency: rocket falling too fast')
  if (e.text === 'emergency: not upright') return L('Notfall: Rakete richtet sich nicht auf', 'Emergency: rocket does not stand up')
  if (e.text === 'legs open') return L('Landebeine ausgeklappt', 'Landing legs open')
  if (e.text === 'emergency: a leg stays shut') return L('Notfall: Ein Landebein klappt nicht aus', 'Emergency: a landing leg stays shut')
  if (e.text === 'emergency: no thrust' || e.text === 'emergency: falling') return L('Notfall: Das Triebwerk trägt nicht mehr', 'Emergency: the engine no longer carries the rocket')
  if (e.text === 'emergency: too much thrust') return L('Notfall: Zu viel Schub', 'Emergency: too much thrust')
  if (e.text === 'emergency: spin') return L('Notfall: Rakete dreht sich zu schnell', 'Emergency: rocket spinning too fast')
  return e.text
}

/** What the self-test found wrong, see internal/onboard/selftest.lua */
function sayCheck(what: string, v: number, L: (de: string, en?: string) => string) {
  const n = v.toFixed(1), d = n.replace('.', ',')
  switch (what) {
    case 'gravity': return L(`Selbsttest: Der Beschleunigungssensor zeigt ${d} statt 9,8 m/s². Neu kalibrieren.`, `Self-test: the acceleration sensor reads ${n} instead of 9.8 m/s². Calibrate it again.`)
    case 'lean': return L(`Selbsttest: Rakete oder Flugregler stehen ${d}° schief.`, `Self-test: the rocket or its flight controller leans by ${n}°.`)
    case 'turning': return L(`Selbsttest: Die Rakete steht nicht still (${d}°/s).`, `Self-test: the rocket does not stand still (${n}°/s).`)
    case 'range': return v < 0 ? L('Selbsttest: Der Abstandssensor antwortet nicht.', 'Self-test: the range sensor does not answer.') : L(`Selbsttest: Der Abstandssensor misst am Boden ${d} m.`, `Self-test: the range sensor measures ${n} m on the ground.`)
    case 'speed': return L(`Selbsttest: Im Stand werden ${d} m/s gemeldet.`, `Self-test: ${n} m/s reported while standing still.`)
    case 'gps': return L(`Selbsttest: Nur ${v.toFixed(0)} GPS-Satelliten, mindestens 6 sind nötig.`, `Self-test: only ${v.toFixed(0)} GPS satellites, at least 6 are needed.`)
    case 'switch': return v < 0 ? L('Selbsttest: Die Schalter an Auslegern und Beinen antworten nicht.', 'Self-test: the switches on arms and legs do not answer.') : L('Selbsttest: Ein Schalter meldet einen Ausleger oder ein Bein als offen. Alles einklappen oder den Schalter prüfen.', 'Self-test: a switch reports an open arm or leg. Fold everything or check the switch.')
    case 'battery': return L(`Selbsttest: Akku mit ${d} V je Zelle zu leer. Erst laden.`, `Self-test: battery too empty at ${n} V per cell. Charge it first.`)
  }
  return what
}

/** Sensors and rule behind a flight phase */
export function sayWhy(e: FlightEvent, c: RocketConfig, L: (de: string | Text, en?: string) => string) {
  const o = e.kind === 'phase' ? eventOrigin(e.text, c) : undefined
  return o && o.from.map(s => L(sensor(s).name)).join(', ') + ': ' + L(o.rule)
}
