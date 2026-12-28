// SPDX-License-Identifier: GPL-3.0-or-later
// The payload bay of the kilometre rocket with its side hatch. Units: mm, z is the height above ground as in internal/rocket/high.go.
// The satellite leaves along x. In the rocket that direction lies between two arms.
//
// How it works: two springs behind the satellite push it against the hatch. A steel pin holds the free edge of the hatch.
// The servo below the floor pulls the pin down, the satellite pushes the hatch open and leaves. The hatch stays on its hinge.
import type { Manifold, ManifoldToplevel } from 'manifold-3d'
import type { Printed, Rod, Settings } from './cad'

/** The pin ends 3 mm above the tongue of the hatch (9 mm high): 13 mm of travel set it free */
export const HATCH = {
  tube: 98, wall: 1.2, foot: 1432, floor: 1440, roof: 1600, top: 1620, // body, bay from its floor to its roof
  half: 35, // half the width of the opening
  can: { r: 33, height: 115, x: 2 }, // a little off the axis, to make room for the springs
  hinge: { x: 32.9, y: 37 }, latch: { x: 22.9, y: -37, z: 1520 }, pin: 2, // axes, diameter of the steel pins
  spring: { outside: 12, wire: 1, free: 38, rate: 1, z: [1480, 1514], seat: -47.2, face: -33.3 }, // N/mm, two of them
  travel: 13, // the pin moves down by this
  servo: { y: -37, x: 12.9, z: 1424, horn: 10 },
}

export function hatch(wasm: ManifoldToplevel, s: Settings) {
  const { Manifold: M } = wasm, H = HATCH, Q = 128
  const ro = H.tube / 2, ri = ro - H.wall, g = s.gap, inBay = ri - g, shoulder = ro - s.wall - g
  const cyl = (rad: number, a: number, b: number, x = 0, y = 0, top = rad, q = Q) => M.cylinder(b - a, rad, top, q).translate(x, y, a)
  const ring = (out: number, inn: number, a: number, b: number) => cyl(out, a, b).subtract(cyl(inn, a - 1, b + 1))
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => M.cube([x1 - x0, y1 - y0, z1 - z0]).translate(x0, y0, z0)
  const alongX = (rad: number, x0: number, x1: number, y: number, z: number) => M.cylinder(x1 - x0, rad, rad, 40).rotate(0, 90, 0).translate(x0, y, z)
  const alongY = (rad: number, y0: number, y1: number, x: number, z: number) => M.cylinder(y1 - y0, rad, rad, 32).rotate(-90, 0, 0).translate(x, y0, z)
  const radial = (rad: number, z: number, angles: number[]) => M.union(angles.map(a => alongX(rad, 20, 60, 0, z).rotate(0, 0, a)))
  const LOW = [100, 180, 260], HIGH = [60, 180, 300], NOSE = [15, 135, 255]
  const domes = (z0: number, z1: number, angles: number[]) => M.union(angles.map(a => box(inBay - 6, inBay + 2, -4, 4, z0, z1).rotate(0, 0, a))).intersect(cyl(inBay, z0, z1))
  const cables = M.union([125, 235].map(a => cyl(4, 0, 3000, 40, 0, 4, 32).rotate(0, 0, a))) // cables to the nose pass behind the satellite

  const parts: Printed[] = []
  const add = (id: string, en: string, de: string, solid: Manifold, o: Partial<Printed> = {}) => { parts.push({ id, name: { en, de }, count: 1, solid, turn: [0, 0, 0], others: [], ...o }) }

  // Hinge: knuckles of bay and hatch take turns along one steel pin
  const h = H.hinge, KN = 2.9, bore = H.pin / 2 + 0.1, mid = (H.floor + H.roof) / 2
  const onDoor: [number, number][] = [[1452, 1462], [mid - 5, mid + 5], [1578, 1588]], onBay = onDoor.flatMap(([a, b]): [number, number][] => [[a - 8.4, a - 0.4], [b + 0.4, b + 8.4]])
  const knuckle = ([a, b]: [number, number], side: number) => M.hull([cyl(KN, a, b, h.x, h.y, KN, 40), side > 0 ? box(24.4, 26.2, 40, 42, a, b) : box(34.4, 35.8, 32, 34, a, b)])
  const swing = (list: [number, number][]) => M.union(list.map(([a, b]) => cyl(KN + 0.4, a - 0.4, b + 0.4, h.x, h.y, KN + 0.4, 40)))
  const hingePin = cyl(bore, 1300, 1700, h.x, h.y, bore, 24)

  // Latch: the pin runs through guide, tongue of the hatch, guide
  const l = H.latch, T = 4.5, notch = box(15, 60, -41.6, -30, l.z - T - 0.5, l.z + T + 0.5)
  const guide = (a: number, b: number) => M.hull([cyl(KN, a, b, l.x, l.y, KN, 40), box(l.x - 1, l.x + 5, -40.5, -38.5, a, b).intersect(cyl(ri + 0.5, a, b))]).intersect(cyl(ri + 0.5, a, b))
  const latchPin = cyl(bore, 1300, l.z + T + 4, l.x, l.y, bore, 24)

  // Bay: a tube with an opening as high as the bay
  const seat = M.union(H.spring.z.map(z => alongX(7.5, H.spring.seat - 3, H.spring.seat, 0, z).add(alongX(4.7, H.spring.seat, H.spring.seat + 3.5, 0, z)))).intersect(cyl(ro - 0.5, 1400, 1650))
  add('hatch-bay', 'Payload bay with opening', 'Nutzlastfach mit Öffnung', M.union([
    ring(ro, ri, H.foot, H.top).subtract(box(0, 60, -H.half, H.half, H.floor, H.roof)).subtract(notch).subtract(swing(onDoor)),
    // Frame along both edges of the opening and around both ends, the wall alone is thin
    ring(ri + 0.01, ri - 1.4, H.floor + 1, H.roof - 1).intersect(M.union([box(0, 60, H.half, 42.5, 0, 3000), box(0, 60, -42.5, -H.half, 0, 3000)])).subtract(notch).subtract(swing(onDoor)),
    ...onBay.map(k => knuckle(k, 1)), guide(l.z - T - 10, l.z - T - 0.5), guide(l.z + T + 0.5, l.z + T + 8), guide(1444, 1454), seat,
  ]).subtract(hingePin).subtract(latchPin).subtract(radial(1.6, 1436, LOW)).subtract(radial(1.6, 1604, HIGH)).subtract(radial(1.6, 1614, NOSE)).subtract(radial(1.5, 1560, [110, 150, 210, 250])),
  { supports: true, brim: true, note: { en: 'Print it standing, 3 walls, with a brim and supports, also below the hinge. The four small holes let the air out on the way up.', de: 'Stehend drucken, 3 Wandlinien, mit Rand (Brim) und Stützen, auch unter dem Scharnier. Durch die vier kleinen Löcher entweicht die Luft im Steigflug.' } })

  // Hatch: closes the opening flush. Two ribs hold the satellite in the middle
  const e = H.half - 0.4, c = H.can
  const rib = (z: number) => box(20, ri + 0.5, -17, 17, z - 13.6, z + 2.4).intersect(cyl(ri + 0.5, z - 20, z + 5)).subtract(cyl(c.r + 14.4, z - 13.7, z, c.x, 0, c.r + 0.7)).subtract(cyl(c.r + 0.7, z - 0.01, z + 5, c.x, 0))
  const ear = ring(ro, ri, l.z - T, l.z + T).intersect(box(15, 60, -41, -33.4, 0, 3000))
  const tongue = M.hull([cyl(KN, l.z - T, l.z + T, l.x, l.y, KN, 40), box(28, 34, -36.6, -33.4, l.z - T, l.z + T)]).intersect(cyl(ri + 0.5, 0, 3000))
  add('hatch', 'Hatch', 'Klappe', M.union([ring(ro, ri, H.floor + 0.6, H.roof - 0.6).intersect(box(0, 60, -e, e, 0, 3000)).subtract(swing(onBay)), rib(1466), rib(1532), ear, tongue, ...onDoor.map(k => knuckle(k, -1).intersect(box(0, 60, -60, h.y + KN, 0, 3000)))]).subtract(hingePin).subtract(cyl(bore + 0.1, l.z - 20, l.z + 20, l.x, l.y, bore + 0.1, 24)),
    { supports: true, brim: true, note: { en: 'Print it standing with a brim and supports below hinge and latch. Stick 1 mm of foam on both ribs.', de: 'Stehend mit Rand (Brim) und Stützen unter Scharnier und Riegel drucken. Auf beide Rippen 1 mm Schaumstoff kleben.' } })

  // Pusher behind the satellite, with a peg for each spring
  const back = H.spring.face, [z0, z1] = [1467, 1527]
  // Printed standing: below, both rise from the plate at 45 degrees instead of hanging in the air
  const seat2 = (z: number) => M.hull([alongX(7.5, back, back + 0.1, 0, z), alongX(7.5, back + 3.9, back + 4, 0, z), box(back + 3.9, back + 4, -2, 2, z - 13, z)]), peg = (z: number) => alongX(4.7, back - 3.5, back, 0, z).subtract(M.hull([box(back - 5, back - 4.9, -6, 6, z - 6, z + 0.3), box(back - 0.1, back, -6, 6, z - 6, z - 4.7)]))
  add('pusher', 'Pusher', 'Auswerfer', M.union([ring(c.r + 1.7, c.r + 0.5, z0, z1).translate(c.x, 0, 0).intersect(box(-60, -14, -40, 40, 0, 3000)).subtract(M.union([-1, 1].flatMap(q => H.spring.z.map(z => alongX(9, -60, 0, q * 19, z))))), ...H.spring.z.map(z => seat2(z).subtract(cyl(c.r + 0.5, 0, 3000, c.x, 0)).add(peg(z)))])
    .subtract(M.union([-26, 26].map(y => alongX(1, -60, 0, y, mid)))), { note: { en: 'Glue both springs on its pegs and on the pegs of the bay, they hold it back. Tie it to the bay with thin cord through the two holes as well.', de: 'Beide Federn auf seine Zapfen und auf die Zapfen im Fach kleben, sie halten ihn zurück. Zusätzlich mit dünner Schnur durch die zwei Löcher am Fach festbinden.' } })

  // Floor: closes the body tube, carries the servo. Slides out when the emergency parachute opens
  const v = H.servo, plate = box(v.x - 23.6, v.x + 13.4, -29.8, -26.8, v.z - 9, H.floor - 1)
  const window_ = box(v.x - 17.1, v.x + 6.3, -40, -20, v.z - 6.4, v.z + 6.4), ribs = M.union([v.x - 23.6, v.x + 11.4].map(x => M.hull([box(x, x + 2, -29.8, -26.8, v.z - 9, H.floor - 1), box(x, x + 2, -27, -14, H.floor - 4, H.floor - 1)])))
  add('hatch-floor', 'Bay floor with servo mount', 'Fachboden mit Servohalter', M.union([cyl(inBay, H.floor - 1.6, H.floor), ring(inBay, inBay - 1.2, H.foot, H.floor), domes(H.foot, H.floor, LOW), ring(shoulder, shoulder - 1.2, H.foot - 20, H.foot), ring(inBay, inBay - 2.4, H.foot, H.foot + 1.4), ring(Math.min(inBay, shoulder), inBay - 2.4, H.foot - 1.4, H.foot + 0.01), plate, ribs])
    .subtract(box(l.x - 16, l.x + 6, -60, -31, H.foot - 30, H.floor - 1.6)).subtract(M.union([10, 50, 90, 135, 180, 225].map(a => cyl(8, 1300, 1600, 27, 0, 8, 40).rotate(0, 0, a))))
    .subtract(window_).subtract(alongY(1, -40, -20, v.x - 5.4 - 13.9, v.z)).subtract(alongY(1, -40, -20, v.x - 5.4 + 13.9, v.z)).subtract(radial(1.3, 1436, LOW)).subtract(cables)
    .subtract(cyl(1.6, 1300, 1600, l.x, l.y, 1.6, 24)).subtract(M.union([-12, 12].map(x => cyl(1.5, 1300, 1600, x, 0, 1.5, 24)))),
  { turn: [180, 0, 0], note: { en: 'The release cord of the emergency parachute is tied to the two small holes in the middle.', de: 'Die Auslöseschnur des Notfallschirms wird an den beiden kleinen Löchern in der Mitte befestigt.' } })

  // Slider: turns the swing of the servo horn into a straight pull. Shown with the latch closed
  const up = v.z + H.travel / 2
  add('latch-slider', 'Latch slider', 'Riegelschieber', box(l.x - 13.5, l.x + 3, v.y - 2.6, v.y + 2.6, up - 3.2, up + 3.2).subtract(box(l.x - 11.5, l.x - 1.8, v.y - 5, v.y + 5, up - 1.1, up + 1.1)).subtract(cyl(H.pin / 2 + 0.05, up - 10, up + 10, l.x, l.y, H.pin / 2 + 0.05, 24)).intersect(cyl(ro - s.wall - 0.4, 1300, 1700)),
    { turn: [90, 0, 0], note: { en: 'Glue the long steel pin in. An M2 screw in the servo horn, 10 mm from its axis, runs in the slot.', de: 'Den langen Stahlstift einkleben. Eine M2-Schraube im Servohorn, 10 mm von der Achse, läuft im Schlitz.' } })

  // Upper ring: holds the end of the bay round. The parachute of the satellite may reach through it up to the nose
  add('hatch-roof', 'Upper ring of the bay', 'Oberer Ring des Fachs', M.union([ring(inBay, 37.5, H.roof, H.roof + 1.4), ring(inBay, inBay - 1.2, H.roof, H.roof + 7), domes(H.roof, H.roof + 8, HIGH)]).subtract(radial(1.3, 1604, HIGH)))

  const pin = (en: string, de: string, length: number): Rod => ({ name: { en, de }, count: 1, length })
  return {
    parts, rods: [pin('Hinge pin, carbon rod 2 mm', 'Scharnierstift, Carbonstab 2 mm', 156), pin('Latch pin, steel wire 2 mm', 'Riegelstift, Stahldraht 2 mm', Math.round(l.z + T + 3 - (up - 3.2)))],
    drill: [], armRadius: 0, door: { from: 0, to: 0, width: 0 }, body: () => ring(ro, ro - s.wall, H.foot - 60, H.foot),
  }
}

/** The hatch turned open by an angle in degrees */
export const swung = (o: Manifold, angle: number) => o.translate(-HATCH.hinge.x, -HATCH.hinge.y, 0).rotate(0, 0, angle).translate(HATCH.hinge.x, HATCH.hinge.y, 0)
