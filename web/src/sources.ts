// SPDX-License-Identifier: GPL-3.0-or-later
// Where flight events and values come from. The rules repeat what the flight programs in internal/onboard do:
// test/sources.test.mjs fails when a program changes and this file does not.
import type { HopPart, RocketConfig, Text } from './api'
import { HIGH, variant } from './project'

export type Sensor = 'accelerometer' | 'gyro' | 'barometer' | 'gps' | 'range' | 'switches' | 'battery' | 'program'
export const SENSORS: Record<Sensor, { name: Text; where: Text }> = {
  accelerometer: { name: { de: 'Beschleunigungssensor', en: 'Accelerometer' }, where: { de: 'im Flugregler', en: 'in the flight controller' } },
  gyro: { name: { de: 'Drehratensensor', en: 'Gyro' }, where: { de: 'im Flugregler', en: 'in the flight controller' } },
  barometer: { name: { de: 'Barometer', en: 'Barometer' }, where: { de: 'im Flugregler', en: 'in the flight controller' } },
  gps: { name: { de: 'GPS', en: 'GPS' }, where: { de: 'eigenes Modul am Flugregler', en: 'module of its own on the flight controller' } },
  range: { name: { de: 'Abstandssensor', en: 'Range sensor' }, where: { de: 'unten an der Rakete, schaut zum Boden', en: 'at the bottom of the rocket, looks at the ground' } },
  switches: { name: { de: 'Endschalter', en: 'Limit switches' }, where: { de: 'an Auslegern und Beinen', en: 'on arms and legs' } },
  battery: { name: { de: 'Spannungsmessung', en: 'Voltage sensor' }, where: { de: 'am Akkuanschluss des Flugreglers', en: 'at the battery input of the flight controller' } },
  program: { name: { de: 'Flugprogramm', en: 'Flight program' }, where: { de: 'kein Sensor: Das Programm gibt einen Befehl', en: 'no sensor: the program gives an order' } },
}
export type Origin = { from: Sensor[]; rule: Text }

const MOVE: Sensor[] = ['accelerometer', 'barometer', 'gps'] // the flight controller blends them into height and climb speed

const STANDARD: Record<string, Origin> = {
  BOOST: { from: ['program'], rule: { de: 'Zündbefehl, 2,5 s nachdem die Propeller anlaufen. Ob der Motor brennt, ist noch nicht gemessen.', en: 'Order to ignite, 2.5 s after the propellers start. Whether the motor burns is not measured yet.' } },
  BOOST2: { from: ['program', 'gyro', ...MOVE], rule: { de: 'Zündbefehl nach dem ersten Brennschluss, nur wenn die Rakete aufrecht ist, über 8 m und noch steigt.', en: 'Order to ignite after the first burnout, only if the rocket is upright, above 8 m and still climbing.' } },
  COAST: { from: ['accelerometer'], rule: { de: 'Der Schub fällt für 0,1 s auf den der Propeller, spätestens 4 s nach der Zündung.', en: 'Thrust drops to that of the propellers for 0.1 s, at the latest 4 s after ignition.' } },
  FALL: { from: MOVE, rule: { de: 'Die Steiggeschwindigkeit fällt unter 0: Ab jetzt sinkt die Rakete.', en: 'Climb speed drops below 0: from now on the rocket descends.' } },
  BRAKE: { from: MOVE, rule: { de: 'Höhe und Sinkgeschwindigkeit: Der Rest reicht gerade noch zum Bremsen.', en: 'Height and descent speed: what is left is just enough to brake.' } },
  LAND: { from: MOVE, rule: { de: 'Unter 1,2 m Höhe und langsamer als 1,2 m/s.', en: 'Below 1.2 m and slower than 1.2 m/s.' } },
  DONE: { from: ['accelerometer', 'barometer', 'gps', 'range'], rule: { de: 'Der Flugregler erkennt Stillstand und schaltet die Motoren ab. Kommt auch nach einem abgebrochenen Start.', en: 'The flight controller finds that nothing moves and switches the motors off. Also comes after an aborted launch.' } },
  EMERGENCY: { from: ['gyro', 'accelerometer'], rule: { de: 'Mehr als 50° geneigt oder zu schnelle Drehung. Auch wenn GPS hoch oben ausfällt.', en: 'Tilted by more than 50° or spinning too fast. Also if GPS fails high up.' } },
}
const HIGH_ROCKET: Record<string, Origin> = {
  BOOST: { from: ['program'], rule: { de: 'Zündbefehl, 1 s nach der letzten Prüfung. Ob der Motor brennt, ist noch nicht gemessen.', en: 'Order to ignite, 1 s after the final check. Whether the motor burns is not measured yet.' } },
  COAST: { from: ['accelerometer'], rule: { de: 'Nach dem Abheben fällt der Schub unter 0,3 g.', en: 'After lift-off thrust drops below 0.3 g.' } },
  RELEASE: { from: MOVE, rule: { de: 'Die Rakete steigt langsamer als 14 m/s, kurz vor dem Gipfel. Nur mit Satellit an Bord.', en: 'The rocket climbs slower than 14 m/s, shortly before the top. Only with a satellite on board.' } },
  UNFOLD: { from: ['program', ...MOVE], rule: { de: '0,5 s nach dem Aussetzen. Ohne Satellit, sobald sie langsamer als 14 m/s steigt.', en: '0.5 s after the release. Without a satellite as soon as it climbs slower than 14 m/s.' } },
  FALL: { from: ['gyro', ...MOVE], rule: { de: 'Die Ausleger sind offen und die Rakete steht ruhig. Das ist nicht genau der Gipfel.', en: 'The arms are open and the rocket stands steadily. This is not exactly the top.' } },
  FLIP: { from: MOVE, rule: { de: 'Unter 130 m Höhe.', en: 'Below 130 m.' } },
  BRAKE: { from: ['gyro', 'accelerometer', 'switches'], rule: { de: 'Die Rakete steht aufrecht und alle Beine melden: offen.', en: 'The rocket stands upright and all legs report: open.' } },
  LAND: { from: ['range', ...MOVE], rule: { de: 'Unter 1,2 m Höhe und langsamer als 1,2 m/s. Unter 7 m zählt der Abstandssensor.', en: 'Below 1.2 m and slower than 1.2 m/s. Below 7 m the range sensor counts.' } },
  DONE: STANDARD.DONE,
  EMERGENCY: { from: ['gyro', 'accelerometer', 'switches', 'barometer', 'gps'], rule: { de: 'Dreht oder fällt zu schnell, liegt falsch, oder ein Ausleger oder Bein bleibt zu.', en: 'Spins or falls too fast, lies the wrong way, or an arm or leg stays shut.' } },
}
const ENGINE_ROCKET: Record<string, Origin> = {
  BOOST: { from: ['program'], rule: { de: 'Zündbefehl, 1,5 s nach der letzten Prüfung. Ob das Triebwerk brennt, ist noch nicht gemessen.', en: 'Order to ignite, 1.5 s after the final check. Whether the engine burns is not measured yet.' } },
  COAST: { from: MOVE, rule: { de: 'Der Schub trägt die Rakete oder sie hat 5 cm Höhe.', en: 'Thrust carries the rocket, or it is 5 cm up.' } },
  FALL: { from: MOVE, rule: { de: 'Die Zielhöhe ist bis auf 0,6 m erreicht, spätestens nach 30 s.', en: 'Within 0.6 m of the target height, at the latest after 30 s.' } },
  BRAKE: STANDARD.BRAKE,
  LAND: { from: ['range', ...MOVE], rule: { de: 'Unter 1,5 m Höhe. Unter 7 m zählt der Abstandssensor.', en: 'Below 1.5 m. Below 7 m the range sensor counts.' } },
  DONE: { from: ['range', ...MOVE], rule: { de: 'Die Rakete steht am Boden, das Ventil ist zu, die Steuerung ist aus. Kommt auch nach einem abgebrochenen Start.', en: 'The rocket stands on the ground, valve shut, control off. Also comes after an aborted launch.' } },
  EMERGENCY: { from: ['gyro', ...MOVE], rule: { de: 'Mehr als 45° geneigt, zu schnelle Drehung, Position verloren oder der Schub passt nicht.', en: 'Tilted by more than 45°, spinning too fast, position lost, or the thrust is wrong.' } },
}
export const eventOrigin = (phase: string | undefined, c: RocketConfig): Origin | undefined => (variant(c) === HIGH ? HIGH_ROCKET : c.engine ? ENGINE_ROCKET : STANDARD)[phase ?? '']

/** Values every rocket has. Matches base in internal/wiring. */
export const VALUES: Record<string, Origin> = {
  height: { from: MOVE, rule: { de: 'Höhe über dem Startplatz, vom Flugregler aus allen dreien berechnet.', en: 'Height above the launch point, calculated by the flight controller from all three.' } },
  speed: { from: MOVE, rule: { de: 'Vom Flugregler aus allen dreien berechnet. Im Sinkflug negativ.', en: 'Calculated by the flight controller from all three. Negative while descending.' } },
  load: { from: ['accelerometer'], rule: { de: 'Direkt gemessen. Ruhig am Boden: 1 g.', en: 'Measured directly. At rest on the ground: 1 g.' } },
  battery: { from: ['battery'], rule: { de: 'Direkt gemessen, sinkt unter Last.', en: 'Measured directly, drops under load.' } },
}
export const moduleRule = (part: HopPart): Text => ({
  de: `Gemessen von ${part.name.de} im Nutzlastfach. In Testflügen ist der Wert erfunden.`, en: `Measured by ${part.name.en} in the payload bay. In test flights the value is made up.` })
