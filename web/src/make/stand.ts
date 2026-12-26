// SPDX-License-Identifier: GPL-3.0-or-later
// Two printed parts that turn a load cell, one arm and one motor plate of the rocket into a thrust stand. Units: mm.
// z is up, the propeller pulls towards x. The load cell stands upright: 75 x 12.7 x 12.7 mm, four M4 holes 5.5 and 15.5 mm from its ends.
import type { Manifold, ManifoldToplevel } from 'manifold-3d'
import type { Name } from './cad'

export const CELL = { length: 75, width: 12.7, holes: [5.5, 15.5], foot: 10 } // foot: height of its lower end
const X = CELL.width / 2, TOP = CELL.foot + CELL.length, TUBE = 5.2 // half of the arm with play
export const ARM_FROM = 98 // height of the lower end of the arm
/** Where the shaft of the motor is, for an arm of this length */
export const shaft = (arm: number) => ARM_FROM + arm + 13

export function stand({ Manifold: M }: ManifoldToplevel): { id: string; name: Name; solid: Manifold; print: Manifold }[] {
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => M.cube([x1 - x0, y1 - y0, z1 - z0]).translate(x0, y0, z0)
  const up = (r: number, x: number, y: number) => M.cylinder(400, r, r, 32).translate(x, y, -100)
  const side = (r: number, x: number, z: number) => M.cylinder(200, r, r, 32).rotate(90, 0, 0).translate(x, 100, z)
  /** Screw along x, 2 mm of play in height */
  const bolt = (z: number) => M.hull([-1, 1].map(d => M.cylinder(200, 1.7, 1.7, 32).rotate(0, 90, 0).translate(-100, 0, z + d)))
  const lower = CELL.holes.map(h => bolt(CELL.foot + h)), upper = CELL.holes.map(h => bolt(TOP - h))

  const gusset = (y: number) => M.hull([box(-60, -10, y - 2.5, y + 2.5, 5, 6.01), box(-11, -10, y - 2.5, y + 2.5, 5, 34)])
  const base = M.union([box(-130, 40, -55, 55, 0, 6), box(-10, 0, -18, 18, 5, 34), box(-10, 18, -18, 18, 5, CELL.foot), gusset(15.5), gusset(-15.5)])
    .subtract(M.union([...lower, ...[-15.25, 15.25].flatMap(y => [-105.25, -74.75].map(x => up(1.7, x, y))), ...[-30, 30].flatMap(y => [-60, -52].map(x => up(2.2, x, y)))]))

  const clamp = M.union([box(CELL.width, CELL.width + 10, -16, 16, TOP - 24, TOP + 2), box(X - 11, CELL.width + 10, -16, 16, TOP + 1, 126), box(X - 24, X - 10, -11, 11, TOP + 1, 126)])
    .subtract(M.union([box(X - TUBE, X + TUBE, -TUBE, TUBE, ARM_FROM, 130), // the arm
      box(X - 40, X + 3.2, -3.2, 3.2, ARM_FROM - 9, ARM_FROM + 0.1), // way out for the three wires
      box(X - 40, X, -0.8, 0.8, ARM_FROM - 9, 130), // gap that the two screws close
      side(1.7, X - 17, 104), side(1.7, X - 17, 119), ...upper]))
  return [
    { id: 'thrust-stand-base', name: { en: 'Base of the thrust stand', de: 'Fuß des Prüfstands' }, solid: base, print: base },
    { id: 'thrust-stand-clamp', name: { en: 'Clamp for the arm', de: 'Klemme für den Ausleger' }, solid: clamp, print: clamp.rotate(0, 90, 0) },
  ]
}
