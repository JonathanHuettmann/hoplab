// SPDX-License-Identifier: GPL-3.0-or-later
// The building guide: which part goes where in which step. Printed parts come from cad.ts, bought ones are simple shapes here.
// mm, in the axes of cad.ts: z is the height above ground, x points to arm 1 (right), y to arm 3 (front).
import type { Text } from '../api'
import { FLAP, TALL, RING, film, type Rocket, type Settings } from './cad'
import type { Payload } from './wiring'
import type { Door, Hole } from './plan'

const T = (en: string, de: string): Text => ({ en, de })
export type Vec = [number, number, number]
/** Where a copy sits: axes x and z of the part and its origin. Without it, it sits as drawn. */
export type Place = { at: Vec; x?: Vec; z?: Vec }
export type Solid =
  | { box: Vec; at: Vec; turn?: number; colour: string } // size, centre, degrees about z
  | { rod: number; from: Vec; to: Vec; colour: string; inner?: number; clear?: boolean } // round, radius. inner: a tube
  | { spring: number; from: Vec; to: Vec; wire: number; turns: number; colour: string }
  | { bow: number; z: [number, number]; from: number; to: number; colour: string } // strip on the body tube, radius and degrees
/** A thing of the guide: printed (same id as in cad.ts) or bought */
export type Thing = { id: string; name: Text; count: number; printed?: boolean; places?: Place[]; solids?: Solid[]; body?: boolean; clear?: boolean }
/** from: where the copies start, relative to their place. out: away from the axis instead, in mm. only: these copies are drawn. n: number for the box if it differs. done: finished in an earlier step */
export type Add = { id: string; from?: Vec; out?: number; only?: number[]; n?: number; done?: boolean }
export type Step = { chapter: Text; title: Text; text: Text[]; add: Add[]; fix?: [string, number][]; stage: string; look?: { z: number; size: number; turn?: number; up?: number }; warn?: Text; plan?: boolean; ghost?: boolean }
export type Guide = { things: Map<string, Thing>; steps: Step[] }
export const FIX: Record<string, Text> = {
  m2x8: T('Screw M2 x 8', 'Schraube M2 x 8'),
  m3x8: T('Screw M3 x 8', 'Schraube M3 x 8'), m3x18: T('Screw M3 x 18 with lock nut', 'Schraube M3 x 18 mit Stoppmutter'), m3x20: T('Screw M3 x 20 with lock nut', 'Schraube M3 x 20 mit Stoppmutter'), m3x30: T('Screw M3 x 30 with lock nut', 'Schraube M3 x 30 mit Stoppmutter'),
}

export type Input = {
  rocket: Rocket; settings: Settings; printed: { id: string; name: Text; count: number; apart?: boolean }[]; armRadius: number; door: Door; drill: Hole[]
  payload: Payload; modules: Text[]; soldered: Text[]; twoPairs: boolean; ownModels: Text[]
}

const CARBON = '#2c3136', BOARD = '#1d6b43', METAL = '#aeb4b8', RED = '#fe3a04', WHITE = '#eceae6', COPPER = '#c07a3a'
const add3 = (a: Vec, b: Vec, k = 1): Vec => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]]
const unit = (a: Vec): Vec => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l] }

export function guide(i: Input): Guide {
  const { rocket: r, settings: s, printed, armRadius: rm } = i, ro = s.tube / 2, ri = ro - s.wall, ARM = 331
  const E = r.tallBay ? TALL : 0, F = E + (r.camera ? RING : 0), things = new Map<string, Thing>()
  const has = (id: string) => printed.some(p => p.id === id), f = (id: string) => `${id}.stl`
  const thing = (id: string, name: Text, count: number, o: Partial<Thing>) => { things.set(id, { id, name, count, ...o }) }
  for (const p of printed) things.set(p.id, { id: p.id, name: p.name, count: p.count, printed: true, places: p.apart ? [] : undefined })
  const four = (fn: (a: number, u: Vec, v: Vec) => Place, start = 0): Place[] => [0, 1, 2, 3].map(k => { const a = ((start + 90 * k) * Math.PI) / 180; return fn(k, [Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0]) })

  // Bought parts, each around its own origin
  thing('tube', T('Body tube, drilled', 'Rumpfrohr, gebohrt'), 1, { body: true })
  const deck = 473, fc = deck + 20
  thing('flight-controller', T('Flight controller', 'Flugregler'), 1, { solids: [{ box: [37, 38, 1.6], at: [0, 0, fc + 0.8], colour: BOARD }, { box: [14, 14, 1.6], at: [0, 0, fc + 2.4], colour: CARBON }, { box: [9, 7, 3.2], at: [0, 16, fc + 3.2], colour: METAL }] })
  const posts = (z: number): Place[] => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => ({ at: [a * 15.25, b * 15.25, z] as Vec }))
  thing('spacer-20', T('Spacer M3 x 20, nylon', 'Abstandsbolzen M3 x 20, Nylon'), 8, { solids: [{ rod: 2.7, from: [0, 0, 0], to: [0, 0, 20], colour: WHITE }], places: [...posts(ARM - 7.2 - 20), ...posts(deck)] })
  const hub = ARM - 7.2, ez = hub - 20
  thing('motor-controller', T('Motor controller', 'Motorregler'), 1, { solids: [{ box: [42, 42, 1.6], at: [0, 0, ez - 0.8], colour: BOARD }, { box: [30, 30, 2.4], at: [0, 0, ez - 2.8], colour: CARBON }, { box: [12, 5, 4], at: [0, 17, ez - 3.6], colour: WHITE }, ...[-1, 1].map((k): Solid => ({ box: [6, 7, 1.8], at: [k * 7, -23, ez - 0.8], colour: COPPER }))] })
  thing('capacitor', T('Capacitor 1000 µF, 35 V', 'Kondensator 1000 µF, 35 V'), 1, { solids: [{ rod: 6.3, from: [-11, -26, ez - 9], to: [11, -26, ez - 9], colour: '#22303c' }, { rod: 6.35, from: [6, -26, ez - 9], to: [8.5, -26, ez - 9], colour: METAL }] })
  thing('motor-wire', T('Wire 20 AWG, 170 mm', 'Kabel 20 AWG, 170 mm'), 12, { solids: [-2.2, 0, 2.2].map((k): Solid => ({ rod: 0.95, from: [22, k * 2.4, ez], to: [62, k * 2.4, ez], colour: '#5a6268' })), places: four((_, u) => ({ at: [0, 0, 0], x: u })) })
  thing('battery-lead', T('XT60 plug with wire 12 AWG, 150 mm', 'XT60-Stecker mit Kabel 12 AWG, 150 mm'), 1, { solids: [-1, 1].map((k): Solid => ({ rod: 2.2, from: [k * 4, -21, ez], to: [k * 4, -21, ez + 66], colour: k > 0 ? '#b3140f' : '#15191b' })).concat([{ box: [16, 8, 16], at: [0, -21, ez + 74], colour: '#e2b600' }]) })
  const armLength = rm - 13 - 12
  thing('arm', T(`Propeller arm, square carbon tube 10 x 10 x 1 mm, ${Math.round(armLength)} mm`, `Ausleger, Carbon-Vierkantrohr 10 x 10 x 1 mm, ${Math.round(armLength)} mm`), 4, { solids: [{ box: [armLength, 10, 10], at: [12 + armLength / 2, 0, ARM], colour: CARBON }], places: four((_, u) => ({ at: [0, 0, 0], x: u })) })
  thing('motor', T('Propeller motor', 'Propellermotor'), 4, { solids: [{ rod: 14.3, from: [rm, 0, ARM + 7.2], to: [rm, 0, ARM + 12], colour: METAL }, { rod: 14.6, from: [rm, 0, ARM + 12.6], to: [rm, 0, ARM + 24], colour: CARBON }, { rod: 2.5, from: [rm, 0, ARM + 24], to: [rm, 0, ARM + 38], colour: METAL }], places: four((_, u) => ({ at: [0, 0, 0], x: u })) })
  const blades = [0, 120, 240].map((a): Solid => { const c = Math.cos((a * Math.PI) / 180), n = Math.sin((a * Math.PI) / 180), l = r.propeller / 2; return { box: [l, 9, 1.4], at: [rm + (c * l) / 2, (n * l) / 2, ARM + 29], turn: a, colour: RED } })
  thing('propeller', T('Propeller', 'Propeller'), 4, { solids: [...blades, { rod: 6, from: [rm, 0, ARM + 25], to: [rm, 0, ARM + 33], colour: RED }], places: four((_, u) => ({ at: [0, 0, 0], x: u })) })
  thing('shield', T('Aluminium disc 0.5 mm', 'Aluscheibe 0,5 mm'), 1, { solids: [{ rod: ri - 0.5, from: [0, 0, 247.4], to: [0, 0, 248], colour: METAL }] })
  const b = r.battery, bz = 415 - b.height / 2
  thing('battery', T('Battery', 'Akku'), 1, { solids: [{ box: [b.width, b.depth, b.height], at: [0, 0, 0], colour: '#2f62b8' }, { box: [b.width + 0.4, b.depth + 0.4, b.height * 0.34], at: [0, 0, 0], colour: WHITE }], places: [{ at: [0, 0, bz + b.height / 2], x: [Math.cos(Math.PI / 12), Math.sin(Math.PI / 12), 0] }] })
  thing('servo', T('Micro servo', 'Mikroservo'), 1, { solids: [{ box: [22.8, 12, 22], at: [0, 9, 521], colour: '#2b5fb0' }, { box: [32, 12, 2], at: [0, 9, 528.2], colour: '#2b5fb0' }, { rod: 5.8, from: [5.4, 9, 532], to: [5.4, 9, 536], colour: '#2b5fb0' }, { box: [20, 5, 1.6], at: [-2, 9, 538.4], colour: WHITE }] })
  thing('esp32', T('ESP32 board for live data', 'ESP32-Platine für Livedaten'), 1, { solids: [{ box: [17.8, 21, 1.2], at: [-10.4, -17.5, 523.4], colour: BOARD }, { box: [11, 11, 2.2], at: [-10.4, -15, 521.8], colour: METAL }] })
  thing('receiver', T('Radio receiver', 'Funkempfänger'), 1, { solids: [{ box: [15, 22, 1.2], at: [9.4, -17.5, 523.4], colour: '#22303c' }, { box: [8, 8, 1.6], at: [9.4, -15, 522.2], colour: METAL }] })
  thing('spring', T('Spring of the parachute, 50 x 100 mm', 'Feder für den Fallschirm, 50 x 100 mm'), 1, { solids: [{ spring: 24, from: [0, 0, 541], to: [0, 0, 555], wire: 1, turns: 4, colour: METAL }] })
  thing('parachute', T('Parachute', 'Fallschirm'), 1, { solids: [{ rod: ri - 3, from: [0, 0, 571], to: [0, 0, 640], colour: RED }, ...[584, 604, 624].map((z): Solid => ({ rod: ri - 2.6, from: [0, 0, z], to: [0, 0, z + 3], colour: WHITE }))] })
  thing('loose-plug', T('Plug that comes apart, 10 pins', 'Trennstecker, 10-polig'), 1, { solids: [{ box: [13, 5, 9], at: [0, 0, 686], colour: CARBON }, { rod: 3, from: [0, 0, 691], to: [0, 0, 699], colour: '#5a6268' }] })
  thing('gps', T('GPS with compass', 'GPS mit Kompass'), 1, { solids: [{ box: [21.2, 21.2, 2], at: [0, 0, 781.7 + F], colour: '#22303c' }, { box: [18.4, 18.4, 5.6], at: [0, 0, 785.5 + F], colour: '#3b4348' }] })
  if (r.finFlaps) {
    const o = ro + s.gap, y = FLAP.horn, m = o + FLAP.out, blue = '#2b5fb0', round = four((_, u) => ({ at: [0, 0, 0], x: u }))
    thing('hinge-wire', T('Steel wire 2 mm, 61 mm', 'Stahldraht 2 mm, 61 mm'), 4, { solids: [{ rod: 1, from: [o + 1.5, 0, FLAP.hinge], to: [o + 62.5, 0, FLAP.hinge], colour: METAL }], places: round })
    thing('flap-servo', T('Micro servo with metal gear', 'Mikroservo mit Metallgetriebe'), 4, { solids: [{ box: [12.2, 22.7, 22.8], at: [m, -3, FLAP.servo], colour: blue }, { box: [12.2, 2.4, 32.2], at: [m, 2.7, FLAP.servo], colour: blue }, { rod: 5.8, from: [m, 8, FLAP.shaft], to: [m, 12.5, FLAP.shaft], colour: blue }, { box: [12, 1.6, 5], at: [m + 3, y, FLAP.shaft], colour: WHITE }], places: round })
    thing('push-rod', T('Spring steel wire 1.2 mm', 'Federstahldraht 1,2 mm'), 4, { solids: [{ rod: 0.6, from: [o + FLAP.at, y, FLAP.hinge], to: [o + FLAP.at, y, FLAP.shaft], colour: METAL }], places: round })
  }
  // Modules on their plates
  if (r.modules.length) {
    let z = 699
    const boards: Solid[] = []
    r.modules.forEach((h, k) => {
      const top = Math.max(4, h - 5)
      boards.push({ box: [34, 26, 1.6], at: [0, 0, z + 3.4], colour: BOARD }, { box: [16, 14, top - 4], at: [0, 0, z + 4.2 + (top - 4) / 2], colour: ['#fe3a04', '#2f7de0', '#e2b600', '#1d7a3e'][k % 4] })
      const len = Math.round((h - 1.6) * 10) / 10, sp = things.get('spacer-' + len)
      if (sp) sp.places!.push(...[0, 120, 240].map((a): Place => { const c = (a * Math.PI) / 180; return { at: [0, 0, z + 1.6 - 701], x: [Math.cos(c), Math.sin(c), 0] } }))
      z += h
    })
    thing('modules', T('Modules', 'Module'), r.modules.length, { solids: boards })
    thing('m3-rod', T('Threaded rod M3, 90 mm, nylon', 'Gewindestange M3, 90 mm, Nylon'), 3, { solids: [{ rod: 1.45, from: [26, 0, 694], to: [26, 0, 784], colour: WHITE }], places: [30, 150, 270].map(a => { const c = (a * Math.PI) / 180; return { at: [0, 0, 0] as Vec, x: [Math.cos(c), Math.sin(c), 0] as Vec } }) })
  }
  if (r.tallBay) thing('can', T('Can satellite', 'Dosensatellit'), 1, { solids: [{ rod: 32.5, from: [0, 0, 699.4], to: [0, 0, 814], colour: '#b9c0c4' }, { rod: 32.6, from: [0, 0, 730], to: [0, 0, 770], colour: '#2f7de0' }] })
  if (r.clearBay) { const w = film(r, s); thing('film', T(`Clear film, ${w.length} x ${w.height} mm`, `Klare Folie, ${w.length} x ${w.height} mm`), 1, { solids: [{ rod: ro - 1.1, inner: ro - 1.4, from: [0, 0, 699.5], to: [0, 0, 699.5 + w.height], colour: '#8fc3dd', clear: true }] }) }
  if (r.camera) {
    const c = r.camera, face = Math.sqrt((ro - 1.8) ** 2 - (c.width / 2 + 0.3) ** 2), z = 790 + E, x = face - c.depth
    const at = (a: number): Place => { const q = (a * Math.PI) / 180; return { at: [0, 0, 0], x: [Math.cos(q), Math.sin(q), 0] } }
    thing('camera', T('Camera', 'Kamera'), 2, { solids: [{ box: [c.depth - 4, c.width, c.height], at: [x + (c.depth - 4) / 2, 0, z + 0.3 + c.height / 2], colour: BOARD }, { rod: 4.2, from: [face - 5, 0, z + 12], to: [face, 0, z + 12], colour: CARBON }], places: [at(45), at(225)] })
    const mid = ro + 10.25, up = z + 12.75, n: Vec = [Math.SQRT1_2, 0, Math.SQRT1_2]
    thing('window', T('Clear sheet, 25 x 25 mm', 'Klare Scheibe, 25 x 25 mm'), 1, { solids: [{ box: [25, 25, 0.8], at: [0, 0, -2], colour: '#8fc3dd' }], places: [place(45)] })
    thing('mirror', T('Mirror, 25 x 25 mm', 'Spiegel, 25 x 25 mm'), 1, { solids: [{ box: [25, 25, 1], at: [0, 0, -2], colour: '#dfe6ea' }], places: [place(225)] })
    function place(a: number): Place { const q = (a * Math.PI) / 180, turn = (v: Vec): Vec => [v[0] * Math.cos(q) - v[1] * Math.sin(q), v[0] * Math.sin(q) + v[1] * Math.cos(q), v[2]]; return { at: turn([mid, 0, up]), x: turn([Math.SQRT1_2, 0, -Math.SQRT1_2]), z: turn(n) } }
  }
  // Antennas: two strips along the tube, two around it, see antennas() in plan.ts
  if (s.antenna) { const L = s.antenna === '868' ? 167 : 58, half = (L / 2 / (Math.PI * s.tube)) * 360; thing('foil', T('Copper foil strip', 'Streifen Kupferfolie'), 4, { solids: [{ bow: ro + 0.3, z: [602, 600 + L / 2], from: 40, to: 50, colour: COPPER }, { bow: ro + 0.3, z: [600 - L / 2, 598], from: 40, to: 50, colour: COPPER }, { bow: ro + 0.3, z: [595, 605], from: 227, to: 225 + half, colour: COPPER }, { bow: ro + 0.3, z: [595, 605], from: 225 - half, to: 223, colour: COPPER }] }) }

  // Legs. Pivots as in cad.ts: the upper strut on one side, the lower one beside it
  const lift = r.legs.clearance - 150, px = ro + 8.5, fr = r.legs.radius, fz = 10 - lift, SIDE = 4.7, damped = has('damper')
  const upper = Math.hypot(fr - px, 325 - fz), lower = Math.hypot(fr - px, 170 - fz), t = 0.42 * upper
  const ends: Place[] = [], up1: Place[] = [], up2: Place[] = [], low: Place[] = [], at: Record<string, Place[]> = { damper: [], 'damper-cap': [], 'damper-piston': [], 'damper-spacer': [], 'leg-spring': [] }
  four((_, u, v) => {
    const p = (rad: number, z: number, side: number): Vec => [u[0] * rad + v[0] * side, u[1] * rad + v[1] * side, z]
    const top = p(px, 325, SIDE), foot1 = p(fr, fz, SIDE), low0 = p(px, 170, -SIDE), foot2 = p(fr, fz, -SIDE), d = unit(add3(foot1, top, -1)), e = unit(add3(foot2, low0, -1)), back = (q: Vec): Vec => [-q[0], -q[1], -q[2]]
    const cross = (a: Vec, c: Vec): Vec => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]]
    ends.push({ at: top, x: d, z: cross(d, v) }, { at: foot1, x: back(d), z: cross(back(d), v) }, { at: low0, x: e, z: cross(e, v) }, { at: foot2, x: back(e), z: cross(back(e), v) })
    up1.push({ at: top, x: v, z: d }); up2.push({ at: top, x: v, z: d }); low.push({ at: low0, x: v, z: e })
    at.damper.push({ at: add3(top, d, t), x: v, z: d }); at['damper-cap'].push({ at: add3(top, d, t + 90), x: v, z: back(d) }); at['damper-piston'].push({ at: add3(top, d, t + 74), x: v, z: d }); at['damper-spacer'].push({ at: add3(top, d, t + 69), x: v, z: d }); at['leg-spring'].push({ at: add3(top, d, t + 18), x: v, z: d })
    return { at: top }
  }, 45)
  things.get('strut-end')!.places = ends
  const rod = (id: string, en: string, de: string, a: number, z: number, places: Place[]) => thing(id, T(`${en}, ${Math.round(z - a)} mm`, `${de}, ${Math.round(z - a)} mm`), 4, { solids: [{ rod: 3, from: [0, 0, a], to: [0, 0, z], colour: CARBON }], places })
  if (damped) {
    rod('rod-upper-1', 'Upper strut, top half', 'Obere Strebe, oberer Teil', 8, t + 16, up1); rod('rod-upper-2', 'Upper strut, bottom half', 'Obere Strebe, unterer Teil', t + 76, upper - 8, up2)
    for (const id of ['damper', 'damper-cap', 'damper-piston', 'damper-spacer']) things.get(id)!.places = at[id]
    thing('leg-spring', T('Leg spring', 'Beinfeder'), 4, { solids: [{ spring: 4.6, from: [0, 0, 0], to: [0, 0, 51], wire: 0.75, turns: 10, colour: METAL }], places: at['leg-spring'] })
  } else rod('rod-upper-1', 'Upper strut', 'Obere Strebe', 8, upper - 8, up1)
  rod('rod-lower', 'Lower strut', 'Untere Strebe', 8, lower - 8, low)
  thing('rubber', T('Rubber disc', 'Gummischeibe'), 4, { solids: [{ rod: 15, from: [fr, 0, -lift - 2], to: [fr, 0, -lift], colour: '#15191b' }], places: four((_, u) => ({ at: [0, 0, 0], x: u }), 45) })
  // Range sensor on the leg at 45 degrees
  const k = (111 - lift - fz) / (170 - fz), hr = fr + (px - fr) * k, q = Math.SQRT1_2, held: Place = { at: [hr * q + SIDE * q, hr * q - SIDE * q, 100 - lift], x: [q, q, 0] }
  things.get('sensor-holder')!.places = [held]
  thing('range-sensor', T('Range and flow sensor', 'Abstands- und Driftsensor'), 1, { solids: [{ box: [29.3, 17, 1.6], at: [0, 0, -1], colour: CARBON }, ...[-7, 5].map((x): Solid => ({ rod: 4.4, from: [x, -3, -11.5], to: [x, -3, -1.8], colour: '#c9a24a' }))], places: [held] })

  // ---- Steps ----
  const steps: Step[] = [], v = (z: number): Vec => [0, 0, z]
  const finished = (stage: string, from: Vec): Add[] => steps.filter(x => x.stage === stage).flatMap(x => x.add.filter(a => !a.done).map(a => ({ ...a, from, out: undefined, only: undefined, done: true })))
  const C = {
    print: T('Print', 'Drucken'), body: T('Body', 'Rumpf'), wires: T('Electronics on the desk', 'Elektronik am Tisch'), inside: T('Into the body', 'In den Rumpf'), motor: T('Motor mount and tail', 'Motorhalterung und Heck'),
    legs: T('Legs', 'Beine'), top: T('Parachute and payload', 'Fallschirm und Nutzlast'), test: T('Before the first flight', 'Vor dem ersten Flug'),
  }
  const decks = 473

  steps.push({ chapter: C.print, stage: 'fit', title: T('Print a test fit', 'Passung testen'), look: { z: 540, size: 330 }, ghost: true, add: [{ id: 'tube', done: true }, { id: 'controller-deck', from: v(260), done: true }], text: [
    T(`Measure the tube and enter its size in Make. Print ${f('controller-deck')} first: it has to slide into the tube without force and without rattling. If not, change the play and load the files again.`, `Rohr messen und das Maß im Bauplan eintragen. Zuerst ${f('controller-deck')} drucken: Die Platte muss ohne Kraft und ohne Klappern ins Rohr gleiten. Passt es nicht, das Spiel ändern und die Dateien neu laden.`),
    T('Then print the rest. The files already lie the right way up. 0.2 mm layers, 3 walls, 25 % infill, unless a part says otherwise.', 'Dann den Rest drucken. Die Dateien liegen schon richtig herum. 0,2 mm Schichthöhe, 3 Wandlinien, 25 % Füllung, wenn beim Teil nichts anderes steht.')] })
  if (s.printTube) {
    steps.push({ chapter: C.body, stage: 'body', title: T('Glue the body tube', 'Rumpfrohr verkleben'), look: { z: 420, size: 640, turn: 20 }, add: [{ id: 'tube-1', from: v(-90) }, { id: 'coupler' }, { id: 'tube-2' }, { id: 'tube-3', from: v(90) }], text: [
      T(`Glue ${f('tube-1')}, ${f('tube-2')} and ${f('tube-3')} together with the two couplers. All holes are already there: turn the pieces until the battery opening runs through without a step. Each piece has its number inside at the joint: both numbers have to stand upright, one above the other.`, `${f('tube-1')}, ${f('tube-2')} und ${f('tube-3')} mit den zwei Verbindern verkleben. Alle Löcher sind schon drin: Die Stücke so drehen, dass die Akkuöffnung ohne Versatz durchläuft. Jedes Stück trägt innen an der Klebestelle seine Nummer: Beide Nummern müssen aufrecht direkt übereinander stehen.`)] })
  } else steps.push({ chapter: C.body, stage: 'body', title: T('Drill the body tube', 'Rumpfrohr bohren'), look: { z: 420, size: 640, turn: 200 }, add: [{ id: 'tube' }], text: [
    T('Print drill-template.svg at 100 %, wrap it around the tube and drill. Cut the four openings for the arms and the one for the battery. The left edge of the template is propeller 1: mark it on the tube.', 'drill-template.svg in 100 % drucken, um das Rohr wickeln und bohren. Die vier Öffnungen für die Ausleger und die für den Akku ausschneiden. Der linke Rand der Schablone ist Propeller 1: am Rohr anzeichnen.'),
    T('The template is larger than A4. Print it on several sheets, or measure: distance from the bottom of the tube, and around the tube from the line of propeller 1.', 'Die Schablone ist größer als A4. Auf mehrere Blätter drucken, oder abmessen: Abstand von der Unterkante des Rohrs und auf dem Umfang ab der Linie von Propeller 1.'),
    ...[...i.drill].sort((a, c) => a.z - c.z).map(d => { const list = d.angles.map(a => Math.round((a / 360) * Math.PI * s.tube)).join(', '); return T(`${Math.round(d.z - 150)} mm: ${d.what.en}, holes of ${d.size} mm at ${list} mm.`, `${Math.round(d.z - 150)} mm: ${d.what.de}, Löcher mit ${String(d.size).replace('.', ',')} mm bei ${list} mm.`) }),
    T(`181 mm: arms, four openings of 10.6 x 10.6 mm at ${[0, 1, 2, 3].map(n => Math.round((n * Math.PI * s.tube) / 4)).join(', ')} mm.`, `181 mm: Ausleger, vier Öffnungen mit 10,6 x 10,6 mm bei ${[0, 1, 2, 3].map(n => Math.round((n * Math.PI * s.tube) / 4)).join(', ')} mm.`),
    T(`${Math.round(i.door.from - 150)} to ${Math.round(i.door.to - 150)} mm: battery, ${Math.round(Math.asin(i.door.width / s.tube) * s.tube)} mm wide, centred at ${Math.round((195 / 360) * Math.PI * s.tube)} mm.`, `${Math.round(i.door.from - 150)} bis ${Math.round(i.door.to - 150)} mm: Akku, ${Math.round(Math.asin(i.door.width / s.tube) * s.tube)} mm breit, Mitte bei ${Math.round((195 / 360) * Math.PI * s.tube)} mm.`)] })
  if (s.antenna) steps.push({ chapter: C.body, stage: 'body', title: T('Antennas on the tube', 'Antennen auf dem Rohr'), look: { z: 600, size: 300, turn: -20 }, add: [{ id: 'foil', out: 30 }], text: [
    T('Only on cardboard or glass fibre: carbon and metallic paint block the radio. Print antennas.svg at 100 %, put it around the tube, 350 mm above the bottom, and stick the four strips of copper foil below it. One antenna runs along the tube, one around it.', 'Nur auf Pappe oder GFK: Carbon und Metalliclack schirmen den Funk ab. antennas.svg in 100 % drucken, 350 mm über der Unterkante um das Rohr legen und danach die vier Kupferstreifen aufkleben. Eine Antenne läuft am Rohr entlang, eine um das Rohr herum.'),
    T('Lead a coax cable through each hole. Solder its core to one strip and its shield to the other. Plug both into the receiver when the electronics go in.', 'Durch jedes Loch ein Koaxkabel führen. Die Seele an den einen Streifen löten, den Schirm an den anderen. Beide am Empfänger einstecken, wenn die Elektronik hineinkommt.'),
    T(`Measure with an antenna analyser and shorten both ends evenly until the match is best at ${s.antenna === '868' ? 868 : 2442} MHz (SWR below 2). Never switch on the radio without antennas. More in docs/antenna.md.`, `Mit einem Antennenanalysator messen und beide Enden gleichmäßig kürzen, bis die Anpassung bei ${s.antenna === '868' ? 868 : 2442} MHz am besten ist (SWR unter 2). Den Funk nie ohne Antennen einschalten. Mehr in docs/antenna.md.`)] })

  // Electronics on the desk
  const near = (z: number, size: number, o: object = {}) => ({ z, size, ...o })
  steps.push({ chapter: C.wires, stage: 'esc', title: T('Solder the motor controller', 'Motorregler löten'), look: near(ez + 10, 210, { up: -24 }), add: [{ id: 'motor-controller' }, { id: 'motor-wire', out: 40 }, { id: 'battery-lead', from: v(40) }, { id: 'capacitor', from: v(-40) }], text: [
    T('Solder three wires to each motor output, M1 to M4. They later run through the arms, so mark each group with its number.', 'An jeden Motorausgang, M1 bis M4, drei Kabel löten. Sie laufen später durch die Ausleger, deshalb jede Gruppe mit ihrer Nummer markieren.'),
    T('Solder the XT60 plug to the large pads, red to + and black to -, and the capacitor right beside it, its stripe to -.', 'Den XT60-Stecker an die großen Pads löten, rot an +, schwarz an -, und direkt daneben den Kondensator, sein Streifen an -.')],
    warn: T('Check with the multimeter: no contact between + and -. Do not connect a battery yet.', 'Mit dem Multimeter prüfen: kein Kontakt zwischen + und -. Noch keinen Akku anschließen.') })
  steps.push({ chapter: C.wires, stage: 'esc', title: T('Motor controller below the arm hub', 'Motorregler unter die Auslegernabe'), look: near(ez + 15, 190, { up: 12 }), fix: [['m3x8', 8]], add: [{ id: 'arm-hub', from: v(60) }, { id: 'spacer-20', only: [0, 1, 2, 3], n: 4, from: v(26) }], text: [
    T(`Screw four spacers below ${f('arm-hub')} and the motor controller below them. Lead the motor wires up through the middle and out through the four channels, M1 to arm 1. The XT60 plug and the cable to the flight controller go up through the middle too.`, `Vier Abstandsbolzen unter ${f('arm-hub')} schrauben und darunter den Motorregler. Die Motorkabel durch die Mitte nach oben und durch die vier Kanäle nach außen führen, M1 zu Ausleger 1. Auch der XT60-Stecker und das Kabel zum Flugregler laufen durch die Mitte nach oben.`)] })
  steps.push({ chapter: C.wires, stage: 'fc', title: T('Flight controller on its deck', 'Flugregler auf seine Platte'), look: near(decks + 14, 170), fix: [['m3x8', 8]], add: [{ id: 'controller-deck' }, { id: 'spacer-20', only: [4, 5, 6, 7], n: 4, from: v(28) }, { id: 'flight-controller', from: v(62) }], text: [
    T('The USB socket points along arm 3, the front. The side with the big processor points to the nose. Ignore the printed arrow: on the OddityRC H743 it points 90° to the side of what ArduPilot takes as the front. Check before the first flight: raise arm 3, the pitch in the ground station has to go up. Raise arm 2, the roll has to go up.', 'Die USB-Buchse zeigt entlang von Ausleger 3, das ist vorn. Die Seite mit dem großen Prozessor zeigt zur Spitze. Den aufgedruckten Pfeil nicht beachten: Beim OddityRC H743 zeigt er 90° neben das, was ArduPilot für vorn hält. Vor dem ersten Flug prüfen: Ausleger 3 anheben, in der Bodenstation muss das Nicken steigen. Ausleger 2 anheben, das Rollen muss steigen.')] })
  steps.push({ chapter: C.wires, stage: 'servo', title: T('Servo, live data and receiver', 'Servo, Livedaten und Empfänger'), look: near(526, 180, { up: -26 }), add: [{ id: 'servo-deck' }, { id: 'servo', from: v(45) }, { id: 'esp32', from: v(-45) }, { id: 'receiver', from: v(-45) }], text: [
    T(`Screw the servo on ${f('servo-deck')} with the screws from its bag. Stick the ESP32 and the receiver below with foam tape. Keep the large hole free, the cable to the payload goes through it.`, `Das Servo mit den Schrauben aus seiner Tüte auf ${f('servo-deck')} schrauben. ESP32 und Empfänger mit Schaumklebeband darunter kleben. Das große Loch frei lassen, dort läuft das Kabel zur Nutzlast durch.`),
    T('Both have an antenna: fasten them on the wall of the tube, away from metal and carbon.', 'Beide haben eine Antenne: an der Rohrwand befestigen, weg von Metall und Carbon.')] })
  steps.push({ chapter: C.wires, stage: 'plan', plan: true, title: T('Connect everything on the desk', 'Alles am Tisch verkabeln'), add: [], text: [
    T('Work through the wiring plan, one device after the other. Data lines are crossed: TX of one side goes to RX of the other.', 'Den Verkabelungsplan abarbeiten, ein Gerät nach dem anderen. Datenleitungen sind gekreuzt: TX der einen Seite geht an RX der anderen.'),
    T('Cables between the decks: 25 cm from the motor controller to the flight controller, 12 cm from the servo deck. Range sensor: 45 cm, it leaves the body through the 6 mm hole. Payload: 30 cm up to the plug that comes apart. All in 26 AWG.', 'Kabel zwischen den Platten: 25 cm vom Motorregler zum Flugregler, 12 cm von der Servoplatte. Abstandssensor: 45 cm, es verlässt den Rumpf durch das 6-mm-Loch. Nutzlast: 30 cm bis zum Trennstecker. Alles in 26 AWG.'),
    ...(r.finFlaps ? [T('Flap servos: four cables with three wires each, 40 cm, leave the body through the four 5 mm holes. Signal and minus come from the flight controller, plus from the voltage regulator (BEC). Join its minus with that of the flight controller and solder its input to the battery pads of the motor controller. Set it to 5 V and measure before you connect a servo. Glue it below the battery tray.', 'Klappenservos: Vier Kabel mit je drei Adern, 40 cm, verlassen den Rumpf durch die vier 5-mm-Löcher. Signal und Minus kommen vom Flugregler, Plus vom Spannungsregler (BEC). Sein Minus mit dem des Flugreglers verbinden, seinen Eingang an die Akkupads des Motorreglers löten. Auf 5 V stellen und nachmessen, bevor ein Servo daran kommt. Unter den Akkuhalter kleben.')] : [])],
    warn: T('The plugs of motor controller and flight controller look the same, but + and - are swapped. A straight cable destroys the flight controller. Cut the cable, extend it and connect + to + and - to -.', 'Die Stecker von Motorregler und Flugregler sehen gleich aus, aber + und - sind vertauscht. Ein gerades Kabel zerstört den Flugregler. Das Kabel durchschneiden, verlängern und + an +, - an - verbinden.') })
  steps.push({ chapter: C.wires, stage: 'plan', plan: true, title: T('First power, still on the desk', 'Erster Strom, noch am Tisch'), add: [], text: [
    T('With the multimeter: no contact between 5V and G, none between + and -. Push the memory card (microSD, FAT32) into the flight controller. Then USB only: put ArduPilot Copter for MatekH743 on the board and load flight-controller.parm from the ZIP file, restart and load it again. Read it first, only one real board has taken it so far.', 'Mit dem Multimeter: kein Kontakt zwischen 5V und G, keiner zwischen + und -. Die Speicherkarte (microSD, FAT32) in den Flugregler schieben. Dann nur USB: ArduPilot Copter für MatekH743 aufspielen und flight-controller.parm aus der ZIP-Datei laden, neu starten und noch einmal laden. Vorher durchlesen, bisher lief sie erst auf einer echten Platine.'),
    T('Then the battery, through a current limiter ("smoke stopper") if you have one. Check one after the other: GPS, compass, range sensor, receiver, live data in HopLab, servo.', 'Dann der Akku, am besten über einen Strombegrenzer („Smoke Stopper“). Nacheinander prüfen: GPS, Kompass, Abstandssensor, Empfänger, Livedaten in HopLab, Servo.')],
    warn: T('No motors with propellers on the desk. No igniter, at any time.', 'Keine Motoren mit Propellern am Tisch. Keinen Zünder, zu keiner Zeit.') })

  // Into the body
  steps.push({ chapter: C.inside, stage: 'body', ghost: true, title: T('Arm hub and motor controller', 'Auslegernabe und Motorregler'), look: near(430, 640, { up: 14 }), fix: [['m3x8', 3]], add: finished('esc', v(420)).filter(a => a.id !== 'motor-wire'), text: [
    T('Everything hangs together by its cables, so it goes in from the top one after the other. First the hub, down to the openings for the arms. Pull the motor wires out through the openings with a bent wire. Three screws.', 'Alles hängt an den Kabeln zusammen, deshalb kommt es nacheinander von oben hinein. Zuerst die Nabe, bis zu den Öffnungen der Ausleger. Die Motorkabel mit einem gebogenen Draht durch die Öffnungen ziehen. Drei Schrauben.')] })
  steps.push({ chapter: C.inside, stage: 'body', ghost: true, title: T('Battery tray and flight controller', 'Akkuhalter und Flugregler'), look: near(500, 560, { turn: -160, up: 14 }), fix: [['m3x8', 6]], add: [{ id: 'battery-tray', from: v(330) }, ...finished('fc', v(330))], text: [
    T(`Lead the XT60 plug and the cables through ${f('battery-tray')} and slide it in, the open side to the battery opening. Then the deck with the flight controller. Three screws each.`, `XT60-Stecker und Kabel durch ${f('battery-tray')} führen und ihn einschieben, die offene Seite zur Akkuöffnung. Dann die Platte mit dem Flugregler. Je drei Schrauben.`)] })
  steps.push({ chapter: C.inside, stage: 'body', ghost: true, title: T('Servo deck', 'Servoplatte'), look: near(560, 480, { up: 14 }), fix: [['m3x8', 3]], add: finished('servo', v(220)), text: [
    T('Slide in the servo deck and lead the cable to the payload up through its large hole. No cable may be squeezed between deck and tube. Three screws.', 'Die Servoplatte einschieben und das Kabel zur Nutzlast durch ihr großes Loch nach oben führen. Zwischen Platte und Rohr darf kein Kabel klemmen. Drei Schrauben.')] })
  steps.push({ chapter: C.inside, stage: 'body', title: T('Arms', 'Ausleger'), look: near(330, 380), fix: [['m3x20', 4]], add: [{ id: 'arm-ring', from: v(-110) }, { id: 'arm', out: 90 }], text: [
    T(`Push ${f('arm-ring')} over the tube from below. Pull each group of wires through its carbon arm, then push the arm through ring and tube into the hub. One M3 x 20 each.`, `${f('arm-ring')} von unten über das Rohr schieben. Jede Kabelgruppe durch ihren Carbonausleger ziehen, dann den Ausleger durch Ring und Rohr in die Nabe schieben. Je eine M3 x 20.`),
    T('Sand the cut ends of the carbon smooth, they cut through insulation. Wear a mask, the dust is harmful.', 'Die Schnittkanten des Carbons glatt schleifen, sie zerschneiden die Isolierung. Dabei Maske tragen, der Staub ist schädlich.')] })
  steps.push({ chapter: C.inside, stage: 'body', title: T('Motors', 'Motoren'), look: near(345, 400), fix: [['m3x20', 4], ['m3x8', 16]], add: [{ id: 'motor-plate', out: 60 }, { id: 'motor', from: v(60) }], text: [
    T('Shorten the wires of each motor to 45 mm, lead them through the plate, solder them to the three wires in the arm and cover every joint with heat-shrink tube. Push the joints into the arm.', 'Die Kabel jedes Motors auf 45 mm kürzen, durch die Platte führen, an die drei Kabel im Ausleger löten und jede Lötstelle mit Schrumpfschlauch isolieren. Die Lötstellen in den Ausleger schieben.'),
    T('Screw the plate to the arm and the motor to the plate. The screws must not touch the winding: turn the motor by hand, it has to run freely.', 'Die Platte am Ausleger festschrauben und den Motor auf der Platte. Die Schrauben dürfen die Wicklung nicht berühren: Den Motor von Hand drehen, er muss frei laufen.')],
    warn: T('Still no propellers.', 'Noch keine Propeller.') })

  steps.push({ chapter: C.motor, stage: 'body', ghost: true, title: T('Heat shield', 'Hitzeschott'), look: near(240, 330, { up: -12 }), fix: [['m3x8', 3]], add: [{ id: 'shield-ring', from: v(-170) }, { id: 'shield', from: v(-210) }], text: [
    T(`Glue the aluminium disc below ${f('shield-ring')} with epoxy and mount both from below. Three screws.`, `Die Aluscheibe mit Epoxid unter ${f('shield-ring')} kleben und beides von unten einbauen. Drei Schrauben.`)] })
  steps.push({ chapter: C.motor, stage: 'mount', title: T('Solid motor mount', 'Motorhalterung'), look: near(185, 190), add: [{ id: 'motor-ring-low' }, { id: 'motor-tube', from: v(-70) }, { id: 'motor-ring-high', from: v(50) }], fix: [['m3x8', 2]], text: [
    T(`Glue ${f('motor-ring-low')} and ${f('motor-ring-high')} on ${f('motor-tube')}. The two M3 x 8 in the ears hold the motor later, with large washers.`, `${f('motor-ring-low')} und ${f('motor-ring-high')} auf ${f('motor-tube')} kleben. Die zwei M3 x 8 in den Ohren halten später den Motor, mit großen Unterlegscheiben.`)] })
  steps.push({ chapter: C.motor, stage: 'body', title: T('Motor mount and tail', 'Motorhalterung und Heck'), look: near(180, 360, { up: -8 }), fix: [['m3x8', 6]], add: [...finished('mount', v(-130)), { id: 'tail', from: v(-220) }], text: [
    T(`Slide the motor mount in and screw it down. Then glue ${f('tail')} on the tube, level with the holes: the screws of the lower ring go through it. The leg brackets point between the arms.`, `Die Motorhalterung einschieben und verschrauben. Dann ${f('tail')} auf das Rohr kleben, passend zu den Löchern: Die Schrauben des unteren Rings gehen hindurch. Die Beinhalter zeigen zwischen die Ausleger.`)] })

  if (r.finFlaps) {
    steps.push({ chapter: C.motor, stage: 'body', title: T('Flaps on the fins', 'Klappen an die Flossen'), look: near(190, 260, { turn: 20, up: 4 }), add: [{ id: 'fin-flap', from: v(-40) }, { id: 'hinge-wire', out: 60 }], text: [
      T(`Clean the holes of tail and ${f('fin-flap')} with a 2 mm drill. Hold each flap in its opening, its horn above the fork, and push the wire in from outside. A drop of glue on its outer end keeps it in place, none on the flap.`, `Die Löcher in Heck und ${f('fin-flap')} mit einem 2-mm-Bohrer säubern. Jede Klappe in ihre Öffnung halten, den Hebel oben, und den Draht von außen einschieben. Ein Tropfen Kleber am äußeren Ende hält ihn fest, keiner an der Klappe.`),
      T('Every flap has to fall from one stop to the other by its own weight. The fork at the tip stops it at about 10 degrees: never file it away. It keeps a jammed servo from tipping the rocket over.', 'Jede Klappe muss durch ihr eigenes Gewicht von einem Anschlag zum anderen fallen. Die Gabel an der Spitze stoppt sie bei etwa 10 Grad: nie wegfeilen. Sie verhindert, dass ein klemmendes Servo die Rakete umkippt.')] })
    steps.push({ chapter: C.motor, stage: 'body', title: T('Flap servos and push rods', 'Klappenservos und Gestänge'), look: near(235, 330, { turn: 20, up: 4 }), add: [{ id: 'flap-servo-holder', out: 45 }, { id: 'flap-servo', out: 90 }, { id: 'push-rod', out: 60 }], text: [
      T(`Glue one ${f('flap-servo-holder')} above each fin, its lower edge ${Math.round(FLAP.servo - 23 - 150)} mm above the bottom of the tube. Slide in the servo, its shaft at the lower end, and fasten it with its two screws. Join its cable to the one from the 5 mm hole and cover it with heat-shrink tube.`, `Über jede Flosse einen ${f('flap-servo-holder')} kleben, die Unterkante ${Math.round(FLAP.servo - 23 - 150)} mm über der Unterkante des Rohrs. Das Servo einschieben, die Welle am unteren Ende, und mit seinen zwei Schrauben befestigen. Sein Kabel mit dem aus dem 5-mm-Loch verbinden und mit Schrumpfschlauch isolieren.`),
      T('Bring the servo to its middle (1500 µs, with a servo tester) before you put on its arm: straight outwards, hole at 6 mm. Bend the push rod so that the flap then stands exactly in line with the fin.', 'Das Servo erst in die Mitte stellen (1500 µs, mit einem Servotester), dann den Hebel aufstecken: gerade nach außen, Loch bei 6 mm. Das Gestänge so biegen, dass die Klappe dabei genau in einer Linie mit der Flosse steht.')],
      warn: T('Nobody has built this yet. Move every flap by hand first, then with the servo tester, and listen: a servo that hums pushes against something.', 'Das hat noch niemand gebaut. Jede Klappe zuerst von Hand bewegen, dann mit dem Servotester, und hinhören: Ein brummendes Servo drückt gegen etwas.') })
  }

  // Legs
  const clean = T('Carbon rods: roughen the last 16 mm, wipe with acetone for 10 seconds, then with isopropyl alcohol on a lint-free cloth. Printed parts: only roughen them and use the alcohol, acetone attacks the plastic. Pull hard on every joint after 24 hours.', 'Carbonstäbe: die letzten 16 mm anrauen, 10 Sekunden mit Aceton abwischen, danach mit Isopropanol und einem fusselfreien Tuch. Druckteile nur anrauen und mit Isopropanol reinigen, Aceton greift den Kunststoff an. Nach 24 Stunden an jeder Klebestelle kräftig ziehen.')
  if (damped) steps.push({ chapter: C.legs, stage: 'leg', title: T('Upper struts with damper, four times', 'Obere Streben mit Dämpfer, viermal'), look: { z: 170, size: 430, turn: -45, up: 6 }, add: [{ id: 'rod-upper-1', only: [0] }, { id: 'damper', only: [0] }, { id: 'leg-spring', only: [0] }, { id: 'damper-spacer', only: [0] }, { id: 'damper-piston', only: [0] }, { id: 'damper-cap', only: [0] }, { id: 'rod-upper-2', only: [0] }, { id: 'strut-end', only: [0, 1], n: 8 }], text: [
    clean,
    T(`Put ${f('damper-cap')} on the lower rod first, it cannot be added later. Glue ${f('damper-piston')} on the rod and the upper rod into ${f('damper')}, 16 mm deep.`, `Zuerst ${f('damper-cap')} auf den unteren Stab schieben, später geht es nicht mehr. ${f('damper-piston')} auf den Stab kleben und den oberen Stab 16 mm tief in ${f('damper')}.`),
    T(`Into the cylinder: the spring, ${f('damper-spacer')}, then the piston. Glue the cap on. Finally a ${f('strut-end')} on both ends, their holes parallel. No glue on the piston or the wall: the strut has to spring by 16 mm.`, `In den Zylinder: die Feder, ${f('damper-spacer')}, dann der Kolben. Den Deckel aufkleben. Zum Schluss an beide Enden ein ${f('strut-end')}, die Löcher parallel. Kein Kleber an Kolben oder Wand: Die Strebe muss 16 mm federn.`)] })
  else steps.push({ chapter: C.legs, stage: 'leg', title: T('Upper struts, four times', 'Obere Streben, viermal'), look: { z: 170, size: 430, turn: -45, up: 6 }, add: [{ id: 'rod-upper-1', only: [0] }, { id: 'strut-end', only: [0, 1], n: 8 }], text: [
    clean,
    T(`Glue a ${f('strut-end')} on each end, 16 mm deep, their holes parallel.`, `Auf jedes Ende ein ${f('strut-end')} kleben, 16 mm tief, die Löcher parallel.`)] })
  steps.push({ chapter: C.legs, stage: 'leg', title: T('Lower struts and feet, four times', 'Untere Streben und Füße, viermal'), look: { z: 170, size: 430, turn: -45, up: 6 }, fix: [['m3x30', 4]], add: [{ id: 'rod-lower', only: [0], from: v(-50) }, { id: 'strut-end', only: [2, 3], n: 8, from: v(-50) }, { id: 'foot', only: [0], from: v(-60) }, { id: 'rubber', only: [0], from: v(-85) }], text: [
    T(`Glue a ${f('strut-end')} on each end of the lower struts. Screw both struts into ${f('foot')}, side by side, so that they still turn. Glue the rubber disc below.`, `Auf jedes Ende der unteren Streben ein ${f('strut-end')} kleben. Beide Streben nebeneinander in ${f('foot')} schrauben, so dass sie sich noch drehen. Die Gummischeibe darunter kleben.`)] })
  steps.push({ chapter: C.legs, stage: 'body', title: T('Mount the legs', 'Beine anschrauben'), look: near(230, 720), fix: [['m3x18', 8]], add: finished('leg', [0, 0, 0]).map(a => ({ ...a, from: undefined, out: 80 })), text: [
    T('Screw each upper strut to the arm ring and each lower strut to the tail. Put the rocket on a flat table: all four feet have to touch.', 'Jede obere Strebe am Auslegerring und jede untere am Heck anschrauben. Die Rakete auf einen ebenen Tisch stellen: Alle vier Füße müssen aufliegen.')] })
  steps.push({ chapter: C.legs, stage: 'body', title: T('Range sensor', 'Abstandssensor'), look: { z: 130, size: 330, turn: -10, up: 4 }, fix: [['m3x18', 1]], add: [{ id: 'sensor-holder', from: [40, 40, 40] }, { id: 'range-sensor', from: v(-45) }], text: [
    T(`Clamp ${f('sensor-holder')} on the lower strut between arm 1 and arm 3, 100 mm above the ground. Two cable ties hold the sensor below it. It has to look straight down, past foot and strut.`, `${f('sensor-holder')} an die untere Strebe zwischen Ausleger 1 und 3 klemmen, 100 mm über dem Boden. Zwei Kabelbinder halten den Sensor darunter. Er muss senkrecht nach unten schauen, an Fuß und Strebe vorbei.`),
    T('The side with the plug points between arm 3 (front) and arm 2 (left). The settings file expects it there. Fasten its cable along the strut to the 6 mm hole.', 'Die Seite mit dem Stecker zeigt zwischen Ausleger 3 (vorn) und Ausleger 2 (links). So steht es in der Einstellungsdatei. Das Kabel an der Strebe entlang zum 6-mm-Loch befestigen.')] })

  // Parachute and payload
  steps.push({ chapter: C.top, stage: 'body', ghost: true, title: T('Spring, piston and parachute', 'Feder, Kolben und Fallschirm'), look: near(660, 420, { up: 10 }), add: [{ id: 'spring', from: v(190) }, { id: 'piston', from: v(200) }, { id: 'parachute', from: v(190) }], text: [
    T(`Put the spring on the servo deck, then ${f('piston')}, then the folded parachute. The cable to the payload runs through the middle of spring and piston, with 15 cm to spare.`, `Die Feder auf die Servoplatte stellen, darauf ${f('piston')} und der gefaltete Fallschirm. Das Kabel zur Nutzlast läuft durch die Mitte von Feder und Kolben, mit 15 cm Reserve.`),
    T('Tie body, payload bay and parachute together with the shock cord.', 'Rumpf, Nutzlastfach und Fallschirm mit der Fangleine verbinden.')] })
  steps.push({ chapter: C.top, stage: 'bay', title: T('Bay floor', 'Fachboden'), look: near(695, 170), add: [{ id: 'bay-floor' }, { id: 'loose-plug', from: v(-45) }], text: [
    T('Lead the cables of the payload through the hole in the middle and solder the plug below: 5V, G, the lines of the GPS and of the payload, as in the wiring plan. It has to come apart with a light pull.', 'Die Kabel der Nutzlast durch das Loch in der Mitte führen und darunter den Trennstecker anlöten: 5V, G, die Leitungen von GPS und Nutzlast, wie im Verkabelungsplan. Er muss sich mit leichtem Zug lösen.'),
    T('Tie the release cord to the two small holes.', 'Die Auslöseschnur an den beiden kleinen Löchern festknoten.')] })
  if (i.payload.sensors.length) steps.push({ chapter: C.top, stage: 'plan', plan: true, title: T('Sensor board', 'Sensorplatine'), add: [], text: [
    T('Hold BOOT on the QT Py while you plug it into the computer. A drive called RPI-RP2 appears. Drag sensor-board-qtpy.uf2 onto it (sensor-board-pico.uf2 for a Raspberry Pi Pico). That is all, there is nothing to program.', 'BOOT auf dem QT Py gedrückt halten und ihn an den Rechner stecken. Ein Laufwerk namens RPI-RP2 erscheint. sensor-board-qtpy.uf2 darauf ziehen (sensor-board-pico.uf2 für einen Raspberry Pi Pico). Das ist alles, programmieren musst du nichts.'),
    ...i.soldered, T('Test it on the desk before you mount it: "hoplab sensors" shows all values over USB.', 'Vor dem Einbau am Schreibtisch testen: „hoplab sensors“ zeigt alle Werte über USB.')] })
  if (r.modules.length) steps.push({ chapter: C.top, stage: 'bay', title: T('Stack the modules', 'Module stapeln'), look: near(735, 230), add: [{ id: 'm3-rod', from: v(80) }, { id: 'module-plate', from: v(50) }, ...printed.filter(p => p.id.startsWith('spacer-')).map(p => ({ id: p.id, from: v(65) })), { id: 'modules', from: v(110) }], text: [
    T(`From the bottom: ${i.modules.map(m => m.en).join(', ')}. One ${f('module-plate')} below each, the spacers in between, nuts on the threaded rods.`, `Von unten: ${i.modules.map(m => m.de).join(', ')}. Unter jedem eine ${f('module-plate')}, dazwischen die Abstandshalter, Muttern auf die Gewindestangen.`)] })
  if (r.tallBay) steps.push({ chapter: C.top, stage: 'bay', title: T('Insert the satellite', 'Satellit einsetzen'), look: near(745, 260), add: [{ id: 'can', from: v(110) }], text: [T('Pack it with foam so that it cannot move.', 'Mit Schaumstoff festsetzen, so dass er sich nicht bewegt.')] })
  const wall = has('bay-frame') ? 'bay-frame' : 'bay'
  steps.push({ chapter: C.top, stage: 'bay', title: T('Payload bay', 'Nutzlastfach'), look: near(740 + E / 2, 270 + E), fix: [['m3x8', 3]], add: [{ id: wall, from: v(120 + E) }, ...(has('bay-frame') ? [{ id: 'film', from: v(200 + E) }] : [])], text: [
    T(`Put ${f(wall)} over it and screw it to the floor.`, `${f(wall)} darüberschieben und am Boden festschrauben.`),
    ...(has('bay-frame') ? [T('Cut the clear film, roll it up and put it in from above. It springs outwards against the struts. Turn it until the gap is behind a strut. Floor and nose hold it, no glue is needed.', 'Die klare Folie zuschneiden, einrollen und von oben hineinstecken. Sie drückt von selbst nach außen an die Streben. So drehen, dass der Spalt hinter einer Strebe liegt. Boden und Spitze halten sie, Kleber ist nicht nötig.')] : [])] })
  if (r.camera) {
    steps.push({ chapter: C.top, stage: 'bay', title: T('Cameras', 'Kameras'), look: near(795 + E, 230), add: [{ id: 'camera-tray', from: v(40) }, { id: 'camera', from: v(85) }], text: [
      T(`Put the cameras back to back into ${f('camera-tray')}, lenses outwards, and fasten each with a cable tie.`, `Die Kameras Rücken an Rücken in ${f('camera-tray')} stellen, Linsen nach außen, und jede mit einem Kabelbinder befestigen.`)] })
    steps.push({ chapter: C.top, stage: 'bay', title: T('Camera ring with hoods', 'Kameraring mit Hauben'), look: near(805 + E, 270, { turn: -20 }), fix: [['m3x8', 3]], add: [{ id: 'camera-ring', from: v(80) }, { id: 'camera-hood', out: 45 }, { id: 'window', out: 28 }, { id: 'mirror-hood', out: 45 }, { id: 'mirror', out: 28 }], text: [
      T(`Glue the mirror into ${f('mirror-hood')}, its bright side to the camera, and the clear sheet into ${f('camera-hood')}. Glue both hoods over the openings of ${f('camera-ring')}.`, `Den Spiegel in ${f('mirror-hood')} kleben, die spiegelnde Seite zur Kamera, und die klare Scheibe in ${f('camera-hood')}. Beide Hauben über die Öffnungen von ${f('camera-ring')} kleben.`),
      T('Check both pictures before you go on. The one from the mirror is reversed, flip it on the computer. Then screw ring, tray and bay together.', 'Beide Bilder prüfen, bevor es weitergeht. Das Bild aus dem Spiegel ist seitenverkehrt, am Rechner spiegeln. Dann Ring, Halter und Fach zusammenschrauben.')] })
  }
  steps.push({ chapter: C.top, stage: 'bay', title: T('GPS and nose', 'GPS und Spitze'), look: near(835 + F, 320), fix: [['m3x8', 3]], add: [{ id: 'gps-plate', from: v(30) }, { id: 'gps', from: v(65) }, { id: 'nose', from: v(110) }], text: [
    T(`Press the GPS into ${f('gps-plate')}, the antenna to the sky, its arrow for the compass to the front. Screw nose and plate on.`, `Das GPS in ${f('gps-plate')} drücken, die Antenne zum Himmel, der Pfeil des Kompasses nach vorn. Spitze und Platte festschrauben.`)] })
  steps.push({ chapter: C.top, stage: 'body', title: T('Close the rocket', 'Rakete schließen'), look: near(700 + F / 2, 520), add: finished('bay', v(150)), text: [
    T('Lead the release cord past the parachute through the small hole to the servo and hook it on. Join the plug. Press the bay down against the spring until the cord is tight.', 'Die Auslöseschnur am Fallschirm vorbei durch das kleine Loch zum Servo führen und einhängen. Den Trennstecker verbinden. Das Fach gegen die Feder nach unten drücken, bis die Schnur gespannt ist.'),
    T('When the servo turns, the spring pushes everything out and the plug comes apart. Test it 20 times on the ground.', 'Dreht das Servo, wirft die Feder alles aus, und der Stecker trennt sich. 20 Mal am Boden testen.')],
    warn: T('Keep your face away from the nose while the spring is under tension.', 'Das Gesicht nie über die Spitze halten, solange die Feder gespannt ist.') })

  // Before the first flight
  steps.push({ chapter: C.test, stage: 'body', title: T('Battery and door', 'Akku und Klappe'), look: near(420, 420, { turn: 165 }), add: [{ id: 'battery', from: [-90, -24, 0] }, { id: 'battery-door', from: [-150, -40, 0] }], text: [
    T('Slide the battery in, fasten it with the strap, plug in the XT60 and tuck it beside the battery. Close the door with tape on one side and hook and loop on the other.', 'Den Akku einschieben, mit dem Klettband befestigen, den XT60 einstecken und neben den Akku legen. Die Klappe auf einer Seite mit Klebeband, auf der anderen mit Klettband schließen.')],
    warn: T('From here on the rocket is live. Plug the battery in only for tests, and as the last thing.', 'Ab hier steht die Rakete unter Strom. Den Akku nur für Tests einstecken, und immer als Letztes.') })
  steps.push({ chapter: C.test, stage: 'body', title: T('Weigh and compare', 'Wiegen und vergleichen'), look: near(440, 1000), add: [], text: [T('Weigh the finished rocket and find the point where it balances. Compare both with Build. Enter the weighed mass of the modules there and run Check again.', 'Die fertige Rakete wiegen und den Punkt suchen, an dem sie im Gleichgewicht liegt. Beides mit Bauen vergleichen. Dort die gewogene Masse der Module eintragen und Prüfen noch einmal laufen lassen.')] })
  steps.push({ chapter: C.test, stage: 'body', title: T('Motors without propellers', 'Motoren ohne Propeller'), look: near(345, 420, { up: 40 }), add: [], text: [T('Run each motor alone. Seen from above: 1 right and 2 left turn anticlockwise, 3 front and 4 back clockwise. If one is wrong, swap two of its three wires. Check sensors, parachute and the stop switch of the remote control.', 'Jeden Motor einzeln laufen lassen. Von oben gesehen: 1 rechts und 2 links drehen gegen den Uhrzeigersinn, 3 vorn und 4 hinten im Uhrzeigersinn. Ist einer falsch, zwei seiner drei Kabel tauschen. Sensoren, Fallschirm und den Notstopp der Fernsteuerung prüfen.')] })
  steps.push({ chapter: C.test, stage: 'body', title: T('Propellers, last of all', 'Propeller, ganz zum Schluss'), look: near(360, 480), add: [{ id: 'propeller', from: v(70) }], text: [
    T('Each propeller has a marked direction, it has to match its motor and push the air down. First on a test bench, then hovering on a tether, outdoors, with safety glasses.', 'Jeder Propeller hat eine Drehrichtung, sie muss zum Motor passen und die Luft nach unten drücken. Zuerst auf dem Prüfstand, dann schweben an der Leine, im Freien, mit Schutzbrille.')],
    warn: T('Do not connect an igniter. HopLab does not allow launches with a solid motor on real hardware yet.', 'Keinen Zünder anschließen. HopLab erlaubt Starts mit Feststoffmotor auf echter Hardware noch nicht.') })
  return { things, steps }
}

