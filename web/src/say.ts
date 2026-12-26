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

/** Sensors and rule behind a flight phase */
export function sayWhy(e: FlightEvent, c: RocketConfig, L: (de: string | Text, en?: string) => string) {
  const o = e.kind === 'phase' ? eventOrigin(e.text, c) : undefined
  return o && o.from.map(s => L(sensor(s).name)).join(', ') + ': ' + L(o.rule)
}
