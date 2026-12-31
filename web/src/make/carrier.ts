// SPDX-License-Identifier: GPL-3.0-or-later
// Plate of the payload stack with a place for the QT Py RP2040 and one sensor board beside it. Units: mm.
// Each board hooks under two lips on one side and clicks under two catches on the other. The catches sit at the ends
// of arms that bend along the print layers, so they do not break off. Outlines and free edges of the boards come from
// the board file of the QT Py and the CAD models that Adafruit publishes.
import type { Manifold, ManifoldToplevel } from 'manifold-3d'

/** Sensors that fit: boards of 25.4 x 17.8 mm, holes along one long side, pins along the other, STEMMA QT at both ends */
export const CARRIED = ['sensor-bmp580']
export const PCB = 1.6, UNDER = 2.4 // the QT Py carries chips of 1.1 mm on its lower side
/** Middle of each board on the plate. qt: its USB socket points to -y. sensor: its pins point to +x */
export const SEAT = { qt: { x: -12, y: -3.4, w: 17.78, l: 20.7 }, sensor: { x: 10.4, y: -4.7, w: 17.78, l: 25.4 } }

export function carrier(wasm: ManifoldToplevel, base: Manifold, z: number) {
  const { Manifold: M, CrossSection: C } = wasm
  const PLATE = 1.6, PLAY = 0.25, up = PLATE + UNDER + PCB + 0.25, HEAD = 1.4, SLOT = 1.1
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => M.cube([x1 - x0, y1 - y0, z1 - z0]).translate(x0, y0, z0)
  /** Seen from the board: x along its edge, y = 0 at the edge and outwards. over: how far it reaches over the board */
  const profile = (over: number, thick: number, from: number, slope: boolean) => C.evenOdd([slope
    ? [[PLAY, from], [PLAY, up], [-over, up], [-over, up + 0.4], [PLAY + 0.2, up + HEAD + 0.5], [PLAY + thick, up + HEAD + 0.5], [PLAY + thick, from]]
    : [[PLAY, from], [PLAY, up], [-over, up], [-over, up + HEAD], [PLAY + thick, up + HEAD], [PLAY + thick, from]]])
  const wall = (x0: number, x1: number, p: ReturnType<typeof profile>) => p.extrude(x1 - x0).rotate(90, 0, 90).translate(x0, 0, 0)
  const lip = (x0: number, x1: number, over: number, thick = 1.5) => wall(x0, x1, profile(over, thick, 0.4, false))
  /** Two arms from a root in the middle, a catch at each end */
  const spring = (half: number, catches: [number, number][], over: number, thick: number) => {
    const y0 = PLAY, y1 = PLAY + thick
    const arm = box(-half, half, y0, y1, 0, PLATE + UNDER - 0.4).add(M.union(catches.map(([a, b]) => wall(a, b, profile(over, thick, 0, true)))))
    const free = box(-half - 0.8, half + 0.8, y0 - 0.6, y1 + SLOT, -1, PLATE + 1).subtract(box(-1.3, 1.3, -5, 5, -2, 5))
    return { arm, free }
  }
  const pad = (x0: number, x1: number, y0: number, y1: number) => box(x0, x1, y0, y1, 0.4, PLATE + UNDER)

  // QT Py. Its long sides belong to the solder joints: held at both ends, two low stops beside the middle keep it straight
  const q = SEAT.qt, qe = q.l / 2, qs = q.w / 2
  const qtSpring = spring(qs + 0.6, [[-qs - 0.6, -qs + 3.3], [qs - 3.6, qs + 0.6]], 0.8, 0.9)
  const qt = M.union([
    ...[[-qs - 0.6, -4.8], [4.8, qs + 0.6]].map(([a, b]) => lip(a, b, 1, 0.8).rotate(0, 0, 180).translate(0, -qe, 0)), // no thicker, the socket ends there
    qtSpring.arm.translate(0, qe, 0),
    ...[[-qs + 1, -4.9], [4.9, qs - 1]].map(([a, b]) => pad(a, b, -qe - PLAY, -qe + 1.4)), ...[[-qs + 1.2, -qs + 3.2], [qs - 3.2, qs - 1.2]].map(([a, b]) => pad(a, b, qe - 1.5, qe - 0.4)),
    ...[-1, 1].map(k => box(Math.min(k * (qs + PLAY), k * (qs + 1.5)), Math.max(k * (qs + PLAY), k * (qs + 1.5)), -1, 2, 0.4, PLATE + UNDER + 1)),
  ]).translate(q.x, q.y, 0)
  const qtFree = qtSpring.free.translate(q.x, q.y + qe, 0)

  // Sensor, turned: its long sides point to -x (mounting holes, lips) and +x (pins, catches)
  const s = SEAT.sensor, se = s.l / 2, ss = s.w / 2
  const seSpring = spring(11.4, [[-11.4, -6.4], [6.4, 11.4]], 0.8, 1.2)
  const sensor = M.union([
    ...[[-7.5, -2], [2, 7.5]].map(([a, b]) => lip(a, b, 1.2, 1.3).rotate(0, 0, 90).translate(-ss, 0, 0)), seSpring.arm.rotate(0, 0, -90).translate(ss, 0, 0),
    ...[-8.5, 4.5].map(a => pad(-ss - PLAY, -ss + 1.6, a, a + 4)), ...[-10.2, 7.2].map(a => pad(ss - 1.5, ss - 0.4, a, a + 3)),
    ...[-1, 1].map(k => box(-ss + 2.6, -ss + 5.4, Math.min(k * (se + PLAY), k * (se + 1.5)), Math.max(k * (se + PLAY), k * (se + 1.5)), 0.4, PLATE + UNDER + 1)),
  ]).translate(s.x, s.y, 0)
  const seFree = seSpring.free.rotate(0, 0, -90).translate(s.x + ss, s.y, 0)

  const arms = qtSpring.arm.translate(q.x, q.y + qe, 0).add(seSpring.arm.rotate(0, 0, -90).translate(s.x + ss, s.y, 0))
  const tie = M.union([-7.6, 7.6].map(x => box(x - 0.9, x + 0.9, 20.2, 24.2, -1, 5))) // for a cable tie beside the opening for cables
  // Less weight, and air below the sensor
  const windows = box(q.x - 5, q.x + 5, q.y - 6, q.y + 6, -1, PLATE + 0.01).add(box(s.x - 4.6, s.x + 5, s.y - 8, s.y + 8, -1, PLATE + 0.01))
  return base.translate(0, 0, -z).subtract(tie).subtract(windows).subtract(qtFree).subtract(seFree).add(qt).add(sensor).add(arms).translate(0, 0, z)
}
