// SPDX-License-Identifier: GPL-3.0-or-later
// The printed parts, built from the project. Units: mm. Everything is modelled where it sits in the rocket:
// z is the height above ground on the standard legs, x and y are the directions of the propeller arms.
import type { Manifold, ManifoldToplevel } from 'manifold-3d'
import type { MakeSettings } from '../api'
import { hatch } from './hatch'
import { carrier } from './carrier'

/** tube: outside diameter of the body tube, wall: its wall, gap: play between parts that slide into each other, on the radius */
export type Settings = MakeSettings
export const defaults: Settings = { tube: 70, wall: 1, gap: 0.2, printTube: false }

/** Screws through the tube are 8 mm long, 10 mm where tube, play and collar take more than half of that */
export const tubeScrew = (s: Settings) => s.wall + 2 * s.gap + 2 > 4.1 ? 'm3x10' : 'm3x8'

export type Rocket = {
  hatch?: boolean // kilometre rocket: only its payload bay, nothing else counts then
  motor: { diameter: number; length: number }; offsets: [number, number][]
  battery: { height: number; width: number; depth: number }
  propeller: number; fins: boolean; largeFins?: boolean; finFlaps?: boolean; tallBay?: boolean; clearBay?: boolean; camera?: { width: number; height: number; depth: number }; legs: { radius: number; clearance: number; damping: number }
  modules: number[] // heights of modules that need a carrier plate
  carried?: number // which of them is a sensor that shares its plate with the QT Py, see carrier.ts
}
export type Name = { de: string; en: string }
export type Printed = {
  id: string; name: Name; count: number; note?: Name
  solid: Manifold // where the first one sits
  turn: [number, number, number] // degrees, to lie well on the print bed
  spin?: number // degrees about z before that, for parts that point between two arms
  others: [number, number, number][] // rotation about z, shift in x (before turning) and in z of the further ones
  apart?: boolean // sits on a sloping strut, not placed in the model
  walls?: number; infill?: number // instead of 3 walls and 25 %
  hot?: boolean // needs a plastic that takes heat
  test?: boolean // printed first, on a plate of its own, to see whether everything fits
  supports?: boolean
  brim?: boolean // tall on a small foot: a rim of 3 mm around it holds it on the bed
}
export type Rod = { name: Name; count: number; length: number }

export const HOLES = [15, 135, 255] // directions of the screws that hold the decks
export const ESC = 25.5 // hole spacing of the motor controller GEPRC Taker E55, as given by its maker. The flight controller has 30.5
export const PLUG = 135 // direction of the slot for the battery plug in the arm hub
export const USB = 496.2 // height of the USB socket of the flight controller. It looks at the front and sits 4.3 mm beside the middle: 97 degrees
export const JOINTS = [246, 495] // where the pieces of a printed body tube meet. The couplers are outside: inside they would block every deck
/** A printed tube has a rib inside, every deck a groove for it: so a deck goes in at one angle only, with its screw holes behind those of the tube.
 * Direction, width, height above the wall, upper end. Above it the parachute piston slides. */
export const KEY = { angle: 45, width: 2.4, high: 0.8, to: 538 }
/** The upper piece of a printed tube is not glued: it slides into the upper coupler, and the screws of the servo deck hold it */
export const COUPLER_TOP: [number, number] = [480, 536]
/** Posts between flight controller deck and servo deck: directions, height of their lower end, length. Clear of board, servo and cable openings */
// The third one leaves room for the 8-pin plug of the flight controller, which goes in from the side
export const POSTS = { angles: [60, 210, 324], z: 473, length: 52 }
export const RING = 34 // height of the camera ring, as in internal/rocket/camera.go
export const TALL = 40 // mm more in the bay for can satellites, as in internal/rocket
/** Windows of the clear bay: struts of this width between them, film of this thickness, in mm */
export const STRUT = 16, FILM = 0.3
/** Film for the windows, cut flat. It lies inside against the struts, between the floor and the part above, and springs outwards. */
export const film = (r: Pick<Rocket, 'tallBay'>, s: Pick<Settings, 'tube'>) => ({ height: 78 + (r.tallBay ? TALL : 0), length: Math.floor(2 * Math.PI * (s.tube / 2 - 1 - FILM / 2)) - 1 })
/** Range sensor in its housing: height of its lenses above the ground on the standard legs (SensorHeight in Go), direction, hole for the cable */
export const SENSOR = { z: 268, angle: 67.5, hole: 292 }
export const onTube = (r: { finFlaps?: boolean; largeFins?: boolean }) => !(r.finFlaps && r.largeFins)
export const CLAMP = 14 // height of the strut above the underside of the sensor holder
const ARM = 10, ROD = 6, END = 9, SIDE = END / 2 + 0.2 // the two struts of a leg lie side by side

/** The same layout as rocket.Layout, in mm. */
export function offsets(n: number, diameter: number, stages = 1): [number, number][] {
  const s = diameter + 3
  if (stages > 1) return [[s / 2, s / 2], [-s / 2, -s / 2], [s / 2, -s / 2], [-s / 2, s / 2]]
  if (n === 2) return [[0, s / 2], [0, -s / 2]]
  if (n === 3) return [0, 1, 2].map(i => [(s / Math.sqrt(3)) * Math.cos((i * 2 * Math.PI) / 3), (s / Math.sqrt(3)) * Math.sin((i * 2 * Math.PI) / 3)])
  return [[0, 0]]
}

/** Where the numbers of the printed body tube are, degrees from arm 1. No hole is near them. */
export const MARK = 120

/** Tail fins: width, height of the outer and of the inner end. Areas as in internal/rocket/rocket.go */
export const FIN = [50, 193, 215], LARGE_FIN = [62, 209, 233]
/** Moving flaps. Distances out are measured from the outside of the tail ring. hinge, servo: heights of the hinge wire and of the middle of the servo,
 * shaft: height of its shaft, horn: how far the push rod sits beside the fin, at: how far out it runs, turn: degrees to each side */
export const FLAP = { from: 5, to: 57.5, bottom: 157.6, hinge: 181, horn: 14, at: 14.75, servo: 281, shaft: 275.5, out: 8.7, turn: 10 }

export function design(wasm: ManifoldToplevel, r: Rocket, s: Settings) {
  if (r.hatch) return hatch(wasm, s)
  const { Manifold: M, CrossSection: C } = wasm
  const ro = s.tube / 2, ri = ro - s.wall, rin = ri - s.gap, g = s.gap, BAY = 1 // wall of the payload bay
  const Q = 96
  const cyl = (rad: number, a: number, b: number, x = 0, y = 0, top = rad, q = Q) => M.cylinder(b - a, rad, top, q).translate(x, y, a)
  const ring = (out: number, inn: number, a: number, b: number) => cyl(out, a, b).subtract(cyl(inn, a - 1, b + 1))
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => M.cube([x1 - x0, y1 - y0, z1 - z0]).translate(x0, y0, z0)
  /** Hole or pin along x, from x0 to x1 */
  const along = (rad: number, x0: number, x1: number, y: number, z: number) => M.cylinder(x1 - x0, rad, rad, 32).rotate(0, 90, 0).translate(x0, y, z)
  const radial = (rad: number, z: number, angles = HOLES) => M.union(angles.map(a => along(rad, 20, 60, 0, z).rotate(0, 0, a)))
  /** Holes that an M3 screw cuts its thread into, from a surface with this radius. A small funnel leads the screw in */
  const bite = (z: number, angles = HOLES, out = rin) => radial(1.3, z, angles).add(M.union(angles.map(a => M.cylinder(0.6, 1.3, 1.9, 32).rotate(0, 90, 0).translate(out - 0.6, 0, z).add(along(1.9, out - 0.01, out + 4, 0, z)).rotate(0, 0, a))))
  /** Groove for the rib of a printed tube, with some more wall behind it */
  const groove = (o: Manifold) => {
    if (!s.printTube) return o
    const { min, max } = o.boundingBox(), w = KEY.width / 2 + 0.4, d = rin - KEY.high - 0.3
    return o.subtract(box(d, rin + 3, -w, w, min[2] - 1, max[2] + 1).rotate(0, 0, KEY.angle))
  }
  const backing = (a: number, c: number) => (s.printTube ? box(rin - 2.4, rin, -3, 3, a, c).rotate(0, 0, KEY.angle) : box(rin - 1, rin, -1, 1, a, c)).intersect(cyl(rin, a, c))
  const four = (o: Manifold, start = 0) => M.union([0, 90, 180, 270].map(a => o.rotate(0, 0, a + start)))
  const quarter: [number, number, number][] = [[90, 0, 0], [180, 0, 0], [270, 0, 0]]
  const cables = () => cyl(5, 0, 1000, 0, 24, 5, 32).add(cyl(5, 0, 1000, 0, -24, 5, 32))
  const square = (d: number, rad: number, a = 0) => M.union([[d, d], [d, -d], [-d, d], [-d, -d]].map(([x, y]) => cyl(rad, 0, 1000, x / 2, y / 2, rad, 24))).rotate(0, 0, a)

  const parts: Printed[] = [], drill: { z: number; angles: number[]; size: number; what: Name }[] = []
  const add = (id: string, en: string, de: string, solid: Manifold, o: Partial<Printed> = {}) => { parts.push({ id, name: { en, de }, count: 1, solid, turn: [0, 0, 0], others: [], ...o }) }
  const FLIP: [number, number, number] = [180, 0, 0]
  /** Round deck with a rim, held by three screws through the body tube */
  const domes = (z0: number, z1: number, angles = HOLES, out = rin) => M.union(angles.map(a => box(out - 6, out + 2, -4, 4, z0, z1).rotate(0, 0, a))).intersect(cyl(out, z0, z1))
  const deck = (z: number, cut: Manifold, what: Name, thick = 2, angles = HOLES) => {
    drill.push({ z: z + 5, angles, size: 3.2, what })
    return groove(M.union([cyl(rin, z, z + thick).subtract(cut), ring(rin, rin - 1.2, z, z + 8), domes(z, z + 9, angles), backing(z, z + 8)]).subtract(bite(z + 5, angles)))
  }
  /** Slit for a cable tie beside an opening for cables, centre x and y. The tie goes through the opening and back through the slit */
  const tie = (x: number, y: number) => box(x - 0.9, x + 0.9, y - 1.8, y + 1.8, 0, 1000)
  const postAt = Math.min(29, rin - 1.2 - 3.5 - 0.3), posts3 = (rad: number) => M.union(POSTS.angles.map(a => cyl(rad, 0, 1000, postAt, 0, rad, 24).rotate(0, 0, a)))
  /** Openings that save weight, n of them on a circle */
  const light = (n: number, at: number, rad: number, start = 0) => M.union(Array.from({ length: n }, (_, i) => cyl(rad, 0, 1000, at, 0, rad, 32).rotate(0, 0, start + (i * 360) / n)))

  // Nose: pointed arch, hollow, with a shoulder that slides into the payload bay
  const L = 120, arch = (rad: number, len: number) => {
    const rho = (rad * rad + len * len) / (2 * rad), p: [number, number][] = [[0, 0]]
    for (let i = 0; i <= 40; i++) p.push([Math.max(0, Math.sqrt(rho * rho - ((len * i) / 40) ** 2) + rad - rho), (len * i) / 40])
    return C.evenOdd([p]).revolve(Q)
  }
  const inBay = ro - BAY - g, E = r.tallBay ? TALL : 0, F = E + (r.camera ? RING : 0) // everything above the bay moves up, the nose also by the camera ring
  add('nose', 'Nose cone', 'Spitze', arch(ro, L).subtract(arch(ro - 1, L - 4)).translate(0, 0, 790).add(ring(inBay, inBay - 1.2, 778, 790)).add(cyl(ro - 0.4, 790, 793).subtract(cyl(inBay - 1.2, 789, 794, 0, 0, inBay + 0.2))).subtract(radial(1.6, 784)).translate(0, 0, F))
  const plate = inBay - 1.2 - g
  // the module lies on the metal cap of its lower side, antenna up; socket and plug are about 1 mm thicker and hang through the opening in front of it
  add('gps-plate', 'GPS plate', 'GPS-Platte', M.union([cyl(plate, 779, 780.6).subtract(light(4, 23, 6, 45)), ring(plate, plate - 1.2, 779, 788), domes(779, 788, HOLES, plate), box(-12.4, 12.4, -12.4, 12.4, 779, 785)]).subtract(box(-11, 11, -11, 11, 780.6, 790)).subtract(box(-9.6, 9.6, 3.2, 13.2, 700, 800)).subtract(box(-6, 6, 13, 19.6, 700, 800)).subtract(tie(8, 16.6)).subtract(bite(784, HOLES, plate)).translate(0, 0, F))
  if (r.camera) cameras(r.camera)

  /** Ring between bay and nose with two cameras of the same kind, back to back. One looks to the horizon, the other through a mirror down along the body. */
  function cameras(c: { width: number; height: number; depth: number }) {
    const z = 790 + E, HALF = 14.5, OUT = 20.5, WALL = 1.2, UP = 23, view = 45, play = 0.3 // the hoods cover z to z + UP
    const face = Math.sqrt((ro - BAY - 0.8) ** 2 - (c.width / 2 + play) ** 2), w = c.width / 2 + play, back = face - c.depth - play
    const window = box(ro - 6, ro + 2, -HALF + 2.5, HALF - 2.5, z + 2, z + UP - 1.5), both = (o: Manifold) => o.rotate(0, 0, view).add(o.rotate(0, 0, view + 180))
    add('camera-ring', 'Camera ring', 'Kameraring', ring(ro, ro - BAY, z, z + RING).add(ring(inBay, inBay - 1.2, z - 12, z)).add(cyl(ro - 0.4, z, z + 3).subtract(cyl(inBay - 1.2, z - 1, z + 4, 0, 0, inBay + 0.2)))
      .subtract(both(window)).subtract(radial(1.6, z - 6)).subtract(radial(1.6, z + RING - 6)),
      { supports: true, note: { en: 'Needs supports in both windows.', de: 'Braucht Stützen in beiden Fenstern.' } })
    // Tray: held by the three screws between bay and ring. A frame around each camera, slits for cable ties
    const frame = box(back - 1.2, face, -w - 1.2, w + 1.2, z, z + 7).subtract(box(back, face + 5, -w, w, z - 1, z + 40)).subtract(box(back - 5, back + 1, -5, 5, z + 1.2, z + 40)).intersect(cyl(inBay - 1.6, z, z + 40))
    const mid = (back + face) / 2, slits = M.union([-1, 1].map(s => box(mid - 2, mid + 2, s * (w + 2.6) - 0.8, s * (w + 2.6) + 0.8, 0, 1000)))
    add('camera-tray', 'Camera tray', 'Kamerahalter', M.union([cyl(plate, z - 1, z + 0.2), domes(z - 10, z, HOLES, plate), both(frame)]).subtract(both(slits)).subtract(cyl(6, 0, 1000)).subtract(cyl(4, 0, 1000, 0, 24, 4, 32)).subtract(bite(z - 6, HOLES, plate)),
      { supports: true, note: { en: 'Needs supports below the disc. Both cameras stand in it back to back, a cable tie holds each.', de: 'Braucht Stützen unter der Scheibe. Darin stehen beide Kameras Rücken an Rücken, je ein Kabelbinder hält sie.' } })
    // Hoods: cheeks, a roof at 45 degrees and a flange that is glued on the ring
    const side = C.evenOdd([[[ro - 6, z + UP], [ro, z + UP], [ro + OUT, z + UP - OUT], [ro + OUT, z], [ro - 6, z]]]).extrude(HALF * 2).rotate(90, 0, 0).translate(0, HALF, 0)
    const inner = C.evenOdd([[[ro - 8, z + UP - WALL * 1.42], [ro - WALL * 0.42 + 0.4, z + UP - WALL * 1.42], [ro + OUT + 2, z + UP - OUT - 2 - WALL * 1.0], [ro + OUT + 2, z - 1], [ro - 8, z - 1]]]).extrude(HALF * 2 - WALL * 2).rotate(90, 0, 0).translate(0, HALF - WALL, 0)
    const flange = ring(ro + g + 1.2, ro + g, z + 0.4, z + UP + 1).intersect(box(0, 60, -HALF - 5, HALF + 5, 0, 2000)).subtract(box(0, 60, -HALF + WALL, HALF - WALL, z - 1, z + UP - 2))
    // Nothing may stick out above the sloping roof: the hood lies on it while it is printed
    const below = C.evenOdd([[[ro - 8, z + UP + 8], [ro - 8, z - 50], [ro + UP + 50, z - 50]]]).extrude(80).rotate(90, 0, 0).translate(0, 40, 0)
    const hood = side.subtract(inner).add(flange).intersect(below).subtract(cyl(ro + g, z - 5, z + 60))
    const glass = box(-11, 9.5, -9.5, 9.5, -6, 6) // further up: the lens of the XIAO sits high.rotate(0, 45, 0).translate(ro + OUT / 2, 0, z + UP - OUT / 2)
    const turn: [number, number, number] = [0, 135, 0]
    add('camera-hood', 'Camera hood with window', 'Kamerahaube mit Fenster', hood.subtract(glass).rotate(0, 0, view), { turn, spin: -view, note: { en: 'Looks to the horizon. Glue a clear sheet of 25 x 25 mm behind the window.', de: 'Blick zum Horizont. Hinter das Fenster eine klare Scheibe mit 25 x 25 mm kleben.' } })
    add('mirror-hood', 'Camera hood with mirror', 'Kamerahaube mit Spiegel', hood.rotate(0, 0, view + 180), { turn, spin: -view - 180, note: { en: 'Looks down along the body. Glue the mirror of 25 x 25 mm below the sloping roof, with its bright side to the camera.', de: 'Blick am Rumpf hinunter. Den Spiegel mit 25 x 25 mm unter das schräge Dach kleben, die spiegelnde Seite zur Kamera.' } })
  }

  // Payload bay: a tube on a floor. The floor closes the body tube and is held by the release cord of the parachute
  const wall = ring(ro, ro - BAY, 694, 790 + E).subtract(radial(1.6, 784 + E)).subtract(radial(1.6, 696.5))
  if (r.clearBay) {
    const struts = M.union(HOLES.map(a => box(0, 60, -STRUT / 2, STRUT / 2, 0, 2000).rotate(0, 0, a)))
    add('bay-frame', 'Payload bay with windows', 'Nutzlastfach mit Fenstern', wall.subtract(cyl(60, 704, 774 + E).subtract(struts)), { supports: true, brim: true, note: { en: 'Needs supports below the upper ring. Print it slowly, the struts are thin. Clear film goes inside, see the building steps.', de: 'Braucht Stützmaterial unter dem oberen Ring. Langsam drucken, die Streben sind dünn. Innen kommt klare Folie hinein, siehe Bauschritte.' } })
  } else add('bay', 'Payload bay', 'Nutzlastfach', wall)
  const rods3 = (rad: number) => M.union([30, 150, 270].map(a => cyl(rad, 0, 1000, 26, 0, rad, 24).rotate(0, 0, a)))
  add('bay-floor', 'Bay floor', 'Fachboden', M.union([cyl(inBay, 697.4, 699).subtract(light(6, 18, 4.5)), ring(inBay, inBay - 1.2, 692, 699), ring(ro, rin - 1.2, 690, 692), ring(ro, inBay - 1.2, 691, 694), domes(690, 699, HOLES, inBay), ring(rin, rin - 1.2, 680, 690.01)]).subtract(cyl(8, 600, 800))
    .subtract(rods3(1.6)).subtract(cyl(5, 600, 800, 0, 24, 5, 32)).subtract(tie(7.4, 24)).subtract(r.tallBay ? box(-7, 7, 26, 40, 694.6, 800) : cyl(1, 0, 1)).subtract(cyl(1.5, 600, 800, 12, 0, 1.5, 24)).subtract(cyl(1.5, 600, 800, -12, 0, 1.5, 24)).subtract(bite(696.5, HOLES, inBay)),
  { turn: FLIP, note: { en: 'The release cord is tied to the two small holes.', de: 'Die Auslöseschnur wird an den beiden kleinen Löchern befestigt.' } })
  if (r.modules.length) {
    let z = 699
    const slots = M.union([-15, -5, 5, 15].map(x => box(x - 1.4, x + 1.4, -14, 14, 0, 1000)))
    const spacers = new Map<number, number>()
    const at: number[] = []
    r.modules.forEach(h => { at.push(z); z += h; const len = Math.round((h - 1.6) * 10) / 10; if (len > 0) spacers.set(len, (spacers.get(len) ?? 0) + 3) })
    const blank = cyl(30, 699, 700.6).subtract(rods3(1.6)).subtract(cyl(5, 600, 800, 0, 24, 5, 32)), plain = at.filter((_, i) => i !== r.carried)
    if (r.carried !== undefined) add('sensor-carrier', 'Sensor carrier', 'Sensorträger', carrier(wasm, blank, 699).translate(0, 0, at[r.carried] - 699), { note: { en: 'Holds the QT Py and the sensor: hook each board in on one side, press the other side down until it clicks. Print it as it lies, without supports.', de: 'Hält den QT Py und den Sensor: jede Platine auf einer Seite einhaken, die andere herunterdrücken, bis es klickt. So drucken, wie er liegt, ohne Stützen.' } })
    if (plain.length) add('module-plate', 'Module plate', 'Modulplatte', blank.subtract(slots).translate(0, 0, plain[0] - 699), { count: plain.length, others: plain.slice(1).map(h => [0, 0, h - plain[0]]), note: { en: 'Carries one module. Fasten boards with screws or cable ties in the slots.', de: 'Trägt ein Modul. Platinen mit Schrauben oder Kabelbindern in den Schlitzen befestigen.' } })
    for (const [len, count] of spacers) add('spacer-' + len, `Spacer ${len} mm`, `Abstandshalter ${len} mm`, ring(3, 1.7, 701, 701 + len).translate(26, 0, 0).rotate(0, 0, 30), { count, others: [], apart: true, brim: true })
  }

  // Parachute: a spring pushes the piston, the chute and the bay out once the servo lets go of the cord
  add('piston', 'Parachute piston', 'Fallschirmkolben', cyl(ri - 0.6, 555, 569).subtract(cyl(ri - 1.8, 556.2, 570)).subtract(light(6, 20, 6)).subtract(box(-7.6, 7.6, -3.6, 3.6, 500, 600)), { note: { en: 'Has to slide easily in the tube. Sand it if needed.', de: 'Muss leicht im Rohr gleiten, sonst nachschleifen.' } })
  add('servo-deck', 'Release servo deck', 'Servoplatte für den Auswurf', deck(525, M.union([box(-11.6, 11.6, -6.3, 6.3, 0, 1000).translate(0, 9, 0), cyl(1, 0, 1000, 13.9, 9, 1, 20), cyl(1, 0, 1000, -13.9, 9, 1, 20), cyl(2.5, 0, 1000, 0, -4, 2.5, 32), box(-7.6, 7.6, 19.5, 27, 0, 1000), tie(-9.9, 23.2), posts3(1.6), light(2, 24, 6, 0)]), { en: 'servo deck', de: 'Servoplatte' }))

  // Electronics and battery
  add('controller-deck', 'Flight controller deck', 'Platte für den Flugregler', deck(471, M.union([square(30.5, 1.6), cyl(12, 0, 1000), cables(), tie(7.4, 24), tie(7.4, -24), posts3(1.6), light(2, 24, 6)]), { en: 'flight controller deck', de: 'Platte Flugregler' }))
  const waist = (z: number) => ring(5, 2.9, z - 1.6, z + 1.6)
  add('deck-post', 'Post between the decks', 'Säule zwischen den Platten', M.union([cyl(3.5, POSTS.z, POSTS.z + POSTS.length, 0, 0, 3.5, 32)]).subtract(M.union([12, 26, 40].map(z => waist(POSTS.z + z)))).subtract(cyl(1.25, POSTS.z - 1, POSTS.z + 11, 0, 0, 1.25, 24)).subtract(cyl(1.25, POSTS.z + POSTS.length - 11, POSTS.z + POSTS.length + 1, 0, 0, 1.25, 24)).translate(postAt, 0, 0).rotate(0, 0, POSTS.angles[0]),
    { count: 3, others: POSTS.angles.slice(1).map(a => [a - POSTS.angles[0], 0, 0] as [number, number, number]), walls: 4, brim: true, note: { en: 'Print them standing, all three at once, with a brim. The grooves hold cable ties.', de: 'Stehend drucken, alle drei auf einmal, mit Rand (Brim). Die Rillen halten Kabelbinder.' } })
  drill.push({ z: USB, angles: [97], size: 14, what: { en: 'USB plug, to reach the flight controller from outside', de: 'USB-Stecker, damit der Flugregler von außen erreichbar bleibt' } })
  const b = r.battery, bz = 415 - b.height / 2 - 2, w = b.width / 2 + 0.8, d = b.depth / 2 + 0.8
  // The battery slides in through a door in the tube, 195 degrees from arm 1. So the tray is turned by 15 degrees and has neither grip nor rim on that side
  const door = box(20, 60, -d - 2.7, d + 2.7, bz + 2, Math.min(471, bz + b.height + 6)).rotate(0, 0, 195), lead = box(-8.7, 8.7, d + 1.7, d + 11.3, 0, 1000).add(cyl(6, 0, 1000, 0, -d - 7.7, 6, 32)) // for the XT60 plug and for thin cables, their 8-pin plug is 10 mm wide
  const grip = M.union([box(w, w + 1.4, -d * 0.6, d * 0.6, bz, bz + 28), box(-w * 0.6, w * 0.6, d, d + 1.4, bz, bz + 28), box(-w * 0.6, w * 0.6, -d - 1.4, -d, bz, bz + 28)]).intersect(cyl(rin, bz, bz + 60))
  const strap = M.union([box(-w - 5.6, -w - 2.2, -9, 9, 0, 1000), box(w + 2.2, w + 5.6, -9, 9, 0, 1000)]).intersect(cyl(rin - 1.5, 0, 1000))
  add('battery-tray', 'Battery tray', 'Akkuhalter', deck(bz, M.union([strap, cyl(11, 0, 1000), lead, tie(10.7, d + 5.5), tie(8.3, -d - 7.7)]).rotate(0, 0, 15), { en: 'battery tray', de: 'Akkuhalter' }).add(groove(grip.rotate(0, 0, 15).subtract(bite(bz + 5)))).subtract(box(-w - 40, w, -d, d, bz + 2, bz + 200).rotate(0, 0, 15)))
  const lid = door.boundingBox(), over = box(20, 60, -d - 6.7, d + 6.7, lid.min[2] - 4, Math.min(478, lid.max[2] + 4)).rotate(0, 0, 195)
  add('battery-door', 'Battery door', 'Akkuklappe', ring(ro + g + 1, ro + g, 300, 500).intersect(over), { spin: -195, turn: [0, 0, 0], brim: true, note: { en: 'Covers the opening from outside. Hold it with tape on one side and a strip of hook and loop on the other.', de: 'Deckt die Öffnung von außen ab. Auf einer Seite mit Klebeband, auf der anderen mit Klettband befestigen.' } })

  // Propeller arms: square carbon tubes through the body, held by the hub inside and the ring outside
  const rm = ro + r.propeller / 2 + 8.5, AZ = 331, h = (ARM + 0.4) / 2
  const passage = (m: number) => four(box(12, 200, -m, m, AZ - m, AZ + m))
  const WIRE = 3.2 // half the channel for the three wires of a motor, they run inside the arm
  const sleeve = h + 2, posts = [25, 205, 295] // clear of arms, leg brackets and the slot for the battery plug
  // An XT60 plug is 16 x 8 mm. It passes between arm 3 and arm 2, behind the spacer of the motor controller
  const lip = Math.sqrt((rin - 1.2) ** 2 - 8.7 ** 2), plug = box(lip - 9.2, lip, -8.7, 8.7, 0, 1000).rotate(0, 0, PLUG)
  add('arm-hub', 'Arm hub', 'Auslegernabe', groove(M.union([cyl(rin, AZ - sleeve, AZ - sleeve + 2).subtract(light(4, 27, 4.5, 45)), four(box(0, rin, -sleeve, sleeve, AZ - sleeve, AZ + sleeve)), domes(AZ - sleeve, AZ + 9, posts), ring(rin, rin - 1.2, AZ - sleeve, AZ + sleeve), backing(AZ - sleeve, AZ + sleeve)]).intersect(cyl(rin, 300, 360)).subtract(cyl(8, 0, 1000)).subtract(passage(h)).subtract(four(box(5, 14, -WIRE, WIRE, AZ - WIRE, AZ + WIRE))).subtract(square(ESC, 1.6)).subtract(plug).subtract(bite(AZ - 2, posts))),
    { walls: 5, infill: 50, note: { en: 'Print with 5 walls and 50 % infill. The motor controller hangs below it on four spacers.', de: 'Mit 5 Wandlinien und 50 % Füllung drucken. Der Motorregler hängt mit vier Abstandshaltern darunter.' } })
  drill.push({ z: AZ - 2, angles: posts, size: 3.2, what: { en: 'arm hub', de: 'Auslegernabe' } })
  const lug = (z0: number, z1: number, hole: number, side: number) => {
    const y = side * SIDE, plate = (a: number, c: number) => box(ro - 10, ro + 13.5, a, c, z0, z1)
    return M.union([plate(y - END / 2 - 2.5, y - END / 2 - 0.1), plate(y + END / 2 + 0.1, y + END / 2 + 2.5)]).subtract(along(1.6, -20, 20, 0, 0).rotate(0, 0, 90).translate(ro + 8.5, y, hole))
  }
  const collar = (a: number, c: number, t: number) => ring(ro + g + t, ro + g, a, c)
  // The screw of each arm sits outside, where a screwdriver reaches it with everything else in place. Its lock nut lies in a pocket and cannot turn
  const hold = box(ro, ro + 10.5, -sleeve, sleeve, 316, AZ + sleeve).subtract(cyl(ro + g, 300, 400)), nut = cyl(1.6, 0, 1000, ro + 6, 0, 1.6, 24).add(M.cylinder(12, 3.35, 3.35, 6).translate(ro + 6, 0, 310.6))
  add('arm-ring', 'Arm ring with leg brackets', 'Auslegerring mit Beinhaltern', collar(316, 342, 2).add(four(lug(316, 331, 325, 1), 45).subtract(cyl(ro + g, 300, 400))).add(four(hold)).subtract(passage(h)).subtract(four(nut)), { walls: 5, infill: 50, note: { en: 'Print with 5 walls and 50 % infill. The pockets below hold the nuts of the arms.', de: 'Mit 5 Wandlinien und 50 % Füllung drucken. In den Taschen unten sitzen die Muttern der Ausleger.' } })
  const e = rm - 13, slot = M.union([45, 135, 225, 315].map(a => M.hull([cyl(1.65, 0, 1000, 6.4, 0, 1.65, 24), cyl(1.65, 0, 1000, 11.4, 0, 1.65, 24)]).rotate(0, 0, a))).translate(rm, 0, 0)
  add('motor-plate', 'Motor plate', 'Motorplatte', M.union([box(e - 22, e + 1, -sleeve, sleeve, AZ - sleeve, AZ + sleeve), M.hull([cyl(14.5, AZ + sleeve - 4, AZ + sleeve, rm), box(e - 8, e, -sleeve, sleeve, AZ + sleeve - 4, AZ + sleeve)])]).subtract(box(e - 40, e, -h, h, AZ - h, AZ + h)).subtract(box(e - 1, e + 3, -WIRE, WIRE, AZ - WIRE, AZ + WIRE)).subtract(slot).subtract(cyl(4.6, 0, 1000, rm, 0, 4.6, 32)).subtract(cyl(1.6, 0, 1000, e - 13, 0, 1.6, 24)),
    { count: 4, turn: FLIP, others: quarter, note: { en: 'The slots fit motors with 12 x 12 to 16 x 16 mm hole spacing.', de: 'Die Schlitze passen für Motoren mit 12 x 12 bis 16 x 16 mm Lochabstand.' } })

  // Solid motor mount: tube with a stop at the top, two centring rings, a carrier for the heat shield
  const bore = r.motor.diameter / 2 + 0.2, top = 147 + r.motor.length, group = (rad: number) => C.union(r.offsets.map(([x, y]) => C.circle(rad, 64).translate(x, y)))
  const web = r.offsets.length > 1 ? group(bore + 1.6).hull() : group(bore + 1.6) // several motors share one block
  const prism = (c: ReturnType<typeof group>, a: number, z1: number) => c.extrude(z1 - a).translate(0, 0, a)
  const reach = (a: number) => Math.max(...r.offsets.map(([x, y]) => { const c = x * Math.cos(a) + y * Math.sin(a), o = -x * Math.sin(a) + y * Math.cos(a); return Math.abs(o) < bore ? c + Math.sqrt(bore * bore - o * o) : 0 }))
  const ears = [0, 90, 180, 270].map(a => ({ a, at: reach((a * Math.PI) / 180) + 4.3 })).sort((p, q) => p.at - q.at).slice(0, 2)
  const ear = (rad: number) => M.union(ears.map(p => cyl(rad, 0, 1000, p.at, 0, rad, 32).rotate(0, 0, p.a)))
  add('motor-tube', 'Solid motor tube', 'Motorrohr', groove(M.union([prism(web, 150, top + 4), prism(web.offset(1.5, 'Round'), 150, 153), ear(4).intersect(cyl(rin, 150, 156))]).subtract(prism(group(bore), 100, top)).subtract(prism(group(bore - 2.2), 100, 1000)).subtract(ear(1.3).intersect(cyl(rin, 100, 153.01).add(cyl(rin, 153, 160)))).intersect(cyl(rin, 100, 1000))),
    { hot: true, note: { en: 'Gets hot: print in ASA, ABS or PC and line it with a paper motor tube.', de: 'Wird heiß: in ASA, ABS oder PC drucken und mit einem Motorrohr aus Papier auskleiden.' } })
  // Screws between fins and leg brackets, where even four motors leave room
  const centring = (z: number) => { const room = prism(web.offset(0.15, 'Round'), 0, 1000).add(z < 160 ? ear(4.2) : cables()); return deck(z, room, { en: 'motor mount', de: 'Motorhalterung' }, 3, [16, 106, 286]).subtract(room) }
  add('motor-ring-low', 'Motor ring, bottom', 'Motorring unten', centring(153))
  add('motor-ring-high', 'Motor ring, top', 'Motorring oben', centring(top - 8))
  add('shield-ring', 'Heat shield ring', 'Ring für das Hitzeschott', deck(248, cyl(rin - 8, 0, 1000), { en: 'heat shield', de: 'Hitzeschott' }), { note: { en: 'Carries a disc cut from 0.5 mm aluminium or glass fibre.', de: 'Trägt eine Scheibe aus 0,5 mm Aluminium oder GFK.' } })

  // Tail: collar with fins and the lower leg brackets in one piece, so everything lines up
  let tail = collar(155, 178, 1.4).add(four(lug(155, 176, 170, -1), 45).subtract(cyl(ro + g, 100, 300)))
  if (r.fins) {
    const [wide, tip, root] = r.largeFins ? LARGE_FIN : FIN, outline = C.evenOdd([[[0, 155], [wide, 155], [wide, tip], [0, root]]])
    const fin = outline.extrude(1.4, 0, 0, [1, 1], true).rotate(90, 0, 0).translate(ro + g, 0, 0)
    tail = tail.add(four(fin)).add(collar(155, root, 1).intersect(four(box(0, 60, -5, 5, 150, root + 5)))) // a strip to glue each fin on
    if (r.finFlaps && r.largeFins) {
      const o = ro + g, H = FLAP.hinge, pin = along(1.05, o + 1, 200, 0, H), rib = o + FLAP.to + 1, end = o + wide + 0.5
      const post = (x0: number, x1: number) => box(x0, x1, -3, 3, 155, H + 5).add(M.hull([box(x0, x1, -3, 3, H + 4, H + 5), box(x0, x1, -1, 1, H + 8, H + 9)]))
      const thick = outline.extrude(2, 0, 0, [1, 1], true).rotate(90, 0, 0).translate(o, 0, 0).subtract(box(o + 3, rib + 1, -5, 5, 100, H + 3.5))
      // The outer post ends in a fork: a flap cannot turn further than this, whatever its servo does
      const fork = box(rib - 3.5, end, -7.4, 7.4, 155, 156.6).add(box(rib - 3.5, end, 5, 7.4, 155, 162)).add(box(rib - 3.5, end, -7.4, -5, 155, 162))
      tail = tail.subtract(four(box(o + 1.45, 200, -2, 2, 100, 300))).add(four(M.union([thick, post(o + 0.5, o + 4), post(rib, end), fork]))).subtract(four(pin))
      const x0 = o + FLAP.from, x1 = o + FLAP.to, hx = o + FLAP.at
      const dot = (y: number, z: number, rad: number) => along(rad, hx - 1.25, hx + 1.25, y, z)
      const flap = M.union([along(2.6, x0, x1, 0, H), box(x0, x1, -0.8, 0.8, FLAP.bottom, H), M.hull([dot(0, H, 2.6), dot(FLAP.horn, H, 2.4), dot(0, H - FLAP.horn - 3, 0.8)])])
        .subtract(along(1.1, 0, 200, 0, H)).subtract(along(0.65, 0, 200, FLAP.horn, H))
      add('fin-flap', 'Fin flap', 'Heckklappe', flap, { count: 4, others: quarter, walls: 4, brim: true, note: { en: 'Stands on its thin edge: print it with a brim. It has to turn easily on the wire.', de: 'Steht auf der dünnen Kante: mit Rand (Brim) drucken. Sie muss sich leicht auf dem Draht drehen.' } })
      const S = FLAP.servo, mid = o + FLAP.out
      const holder = M.union([ring(o + 2.2, o, S - 23, S + 23).intersect(box(0, 60, -10, 12, 200, 400)), box(ro - 4, mid + 9, 4, 7, S - 23, S + 19), M.hull([box(ro - 4, mid + 9, 4, 7, S - 23, S - 20), box(ro - 4, ro + 3, -8, 7, S - 23, S - 20)])])
        .subtract(cyl(o, 0, 1000)).subtract(box(mid - 6.3, mid + 6.3, -30, 30, S - 11.7, S + 11.7)).subtract(M.union([-14, 14].map(z => along(0.8, -30, 30, 0, 0).rotate(0, 0, 90).translate(mid, 0, S + z))))
      add('flap-servo-holder', 'Flap servo holder', 'Halter für ein Klappenservo', holder, { count: 4, others: quarter, walls: 5, infill: 50, note: { en: 'Glue it on the tube above each fin. The servo goes in from the back and is held by its two screws.', de: 'Über jeder Flosse auf das Rohr kleben. Das Servo kommt von hinten hinein und hält mit seinen beiden Schrauben.' } })
      drill.push({ z: 308, angles: [340, 70, 160, 250], size: 5, what: { en: 'cables of the flap servos', de: 'Kabel der Klappenservos' } })
    }
  }
  add('tail', r.fins ? 'Tail with fins and leg brackets' : 'Ring with leg brackets', r.fins ? 'Heck mit Flossen und Beinhaltern' : 'Ring mit Beinhaltern', tail,
    r.fins && r.largeFins && r.finFlaps ? { walls: 4, supports: true, note: { en: 'The edge above each flap spans 55 mm and needs supports. Take them out and file the edge smooth. Leave the forks at the tips as they are.', de: 'Die Kante über jeder Klappe ist 55 mm lang und braucht Stützen. Danach herausbrechen und glatt feilen. Die Gabeln an den Spitzen so lassen, wie sie sind.' } } : {})

  // Legs: two struts each. Rods are measured from the pivots
  const lift = r.legs.clearance - 150, foot = { r: r.legs.radius, z: 10 - lift }, px = ro + 8.5
  const upper = Math.hypot(foot.r - px, 325 - foot.z), lower = Math.hypot(foot.r - px, 170 - foot.z), damped = r.legs.damping > 10
  const end = M.union([box(0, 24, -END / 2, END / 2, -END / 2, END / 2), along(END / 2, -END / 2, END / 2, 0, 0).rotate(0, 0, 90)]).subtract(along(ROD / 2 + 0.1, 8, 40, 0, 0)).subtract(along(1.6, -20, 20, 0, 0).rotate(0, 0, 90))
  add('strut-end', 'Strut end', 'Strebenende', end, { count: 16, apart: true, note: { en: 'Glue the carbon rod in with epoxy, 16 mm deep.', de: 'Das Carbonrohr 16 mm tief mit Epoxid einkleben.' } })
  add('foot', 'Foot', 'Fuß', M.union([cyl(15, 0, 2.4), box(-5, 5, -2 * SIDE - 2.5, -2 * SIDE - 0.1, 0, 14.5), box(-5, 5, 2 * SIDE + 0.1, 2 * SIDE + 2.5, 0, 14.5)]).subtract(along(1.6, -20, 20, 0, 0).rotate(0, 0, 90).translate(0, 0, 10)).translate(foot.r, 0, -lift).rotate(0, 0, 45),
    { count: 4, others: quarter, note: { en: 'Glue a rubber disc underneath.', de: 'Unten eine Gummischeibe aufkleben.' } })
  const rod: Rod[] = [
    { name: { en: 'Propeller arm, square carbon tube 10 x 10 x 1 mm', de: 'Ausleger, Vierkantrohr Carbon 10 x 10 x 1 mm' }, count: 4, length: e - 12 },
    { name: { en: 'Lower strut, carbon tube 6 x 1 mm', de: 'Untere Strebe, Carbonrohr 6 x 1 mm' }, count: 4, length: lower - 16 },
  ]
  if (damped) {
    const t = 0.42 * upper
    add('damper', 'Damper cylinder', 'Dämpferzylinder', cyl(7.4, 0, 88, 0, 0, 7.4, 64).subtract(cyl(6.2, 18, 90, 0, 0, 6.2, 64)).subtract(ring(20, 4.6, -1, 15)).subtract(cyl(ROD / 2 + 0.1, -1, 16, 0, 0, ROD / 2 + 0.1, 48)).subtract(cyl(0.6, 15, 19, 0, 0, 0.6, 16)), { count: 4, apart: true, turn: [180, 0, 0], brim: true, note: { en: 'The small hole lets the air out slowly. That is the damping.', de: 'Durch das kleine Loch entweicht die Luft langsam. Das dämpft.' } })
    add('damper-cap', 'Damper cap', 'Dämpferdeckel', cyl(8.8, 0, 9, 0, 0, 8.8, 64).subtract(cyl(7.5, 2, 12, 0, 0, 7.5, 64)).subtract(cyl(ROD / 2 + 0.25, -1, 5, 0, 0, ROD / 2 + 0.25, 48)), { count: 4, apart: true })
    add('damper-piston', 'Damper piston', 'Dämpferkolben', cyl(6, 0, 14, 0, 0, 6, 64).subtract(cyl(ROD / 2 + 0.1, 2, 20, 0, 0, ROD / 2 + 0.1, 48)), { count: 4, apart: true, note: { en: 'Has to slide easily in the cylinder.', de: 'Muss leicht im Zylinder gleiten.' } })
    add('damper-spacer', 'Damper spacer 5 mm', 'Distanzscheibe 5 mm für den Dämpfer', cyl(6, 0, 5, 0, 0, 6, 64).subtract(cyl(1, -1, 6, 0, 0, 1, 24)), { count: 4, apart: true, note: { en: 'Lies between piston and spring. There is room for 56 mm: for another spring scale the height.', de: 'Liegt zwischen Kolben und Feder. Platz ist für 56 mm: für eine andere Feder die Höhe anpassen.' } })
    rod.push({ name: { en: 'Upper strut, top half, carbon tube 6 x 1 mm', de: 'Obere Strebe, oberer Teil, Carbonrohr 6 x 1 mm' }, count: 4, length: t + 16 - 8 }, { name: { en: 'Upper strut, bottom half, carbon tube 6 x 1 mm', de: 'Obere Strebe, unterer Teil, Carbonrohr 6 x 1 mm' }, count: 4, length: upper - 8 - (t + 76) })
  } else rod.push({ name: { en: 'Upper strut, carbon tube 6 x 1 mm', de: 'Obere Strebe, Carbonrohr 6 x 1 mm' }, count: 4, length: upper - 16 })

  // Range sensor: in a housing on the tube, between leg and fin, where it sees the ground past everything. With flaps their
  // servos sit there, so it hangs under a lower strut instead
  if (onTube(r)) {
    const o = ro + g, w = 16.75, h = 14.95, { z, angle } = SENSOR
    const shell = M.hull([box(20, o + 21, -w, w, z - 2, z + 19), box(20, o + 1.6, -12, 12, z + 41, z + 42)])
    const hollow = M.hull([box(o + 1.8, o + 19.2, -h, h, z - 10, z + 18), box(o + 1.8, o + 2.4, -10, 10, z + 36, z + 37)])
    const rails = M.union([box(o, o + 20, 9.6, h + 1, z + 12.2, z + 16.2), box(o, o + 20, -h - 1, -9.6, z + 12.2, z + 16.2)])
    const holes = M.union([-1, 1].flatMap(a => [-1, 1].map(b => cyl(0.8, z + 10, z + 17, o + 10.5 + a * 6, b * 12.15, 0.8, 20))))
    add('sensor-housing', 'Range sensor housing', 'Gehäuse für den Abstandssensor', shell.subtract(hollow).add(rails.intersect(shell)).subtract(holes).subtract(along(3.2, 20, o + 5, 0, SENSOR.hole)).subtract(cyl(o, 0, 1000)).rotate(0, 0, angle),
      { spin: -angle, note: { en: 'Glued on the tube over the 6 mm hole. The sensor is screwed in from below.', de: 'Wird über dem 6-mm-Loch auf das Rohr geklebt. Der Sensor wird von unten eingeschraubt.' } })
  } else {
    const slope = (Math.atan2(170 - foot.z, foot.r - px) * 180) / Math.PI
    add('sensor-holder', 'Range sensor holder', 'Halter für den Abstandssensor', box(-20, 20, -14, 14, 0, 2.4).add(box(-9, 9, -6, 6, 0, 23)).subtract(along(ROD / 2 + 0.15, -40, 40, 0, 0).rotate(0, slope, 0).translate(0, 0, CLAMP)).subtract(box(-40, 40, -0.7, 0.7, CLAMP, 30)).subtract(M.union([box(-18, -15.5, -12, 12, -1, 5), box(15.5, 18, -12, 12, -1, 5)])).subtract(along(1.6, -20, 20, 0, 0).rotate(0, 0, 90).translate(5, 0, CLAMP + 6.4)),
      { apart: true, note: { en: 'Clamps on a lower strut. The sensor sits underneath and looks straight down.', de: 'Klemmt an einer unteren Strebe. Der Sensor sitzt darunter und schaut senkrecht nach unten.' } })
  }

  // Screws of the decks pass through the collars on the outside
  const screws = M.union(drill.map(o => radial(o.size / 2, o.z, o.angles)))
  for (const p of parts) if (p.id === 'tail' || p.id === 'arm-ring') p.solid = p.solid.subtract(screws)

  // Body tube as three pieces with couplers, for teams that cannot get a tube
  drill.push({ ...(onTube(r) ? { z: SENSOR.hole, angles: [SENSOR.angle] } : { z: 275, angles: [45] }), size: 6, what: { en: 'cable of the range sensor', de: 'Kabel des Abstandssensors' } })
  const tubeHoles = () => M.union([...drill.map(o => radial(o.size / 2, o.z, o.angles)), passage(ARM / 2 + 0.3), door])
  // The rib gets narrow at both ends of every piece, so that a deck finds it
  const rib = () => M.union([[150, JOINTS[0]], [JOINTS[0], JOINTS[1]], [JOINTS[1], KEY.to]].map(([a, c]) => {
    const w = KEY.width / 2, x = ri - KEY.high
    return M.union([M.hull([box(x, ri, -0.5, 0.5, a, c), box(x, ri, -w, w, a + 5, c - 5)]), box(ri - 0.05, ri + 0.3, -0.5, 0.5, a, c)])
  })).rotate(0, 0, KEY.angle)
  const body = () => (s.printTube ? ring(ro, ri, 150, 690).add(rib()) : ring(ro, ri, 150, 690)).subtract(tubeHoles())
  if (s.printTube) {
    const whole = body(), at = [150, ...JOINTS, 690]
    // Each piece carries its number inside, at the ends where a coupler outside strengthens it. Bars of a seven-segment digit,
    // seen from the axis: right is -y. In a joint both numbers stand upright, one above the other, if the pieces are turned correctly
    const BARS: Record<number, string> = { 1: 'bc', 2: 'abged', 3: 'abgcd' }, W = 5, H = 7, B = 1.2, deep = Math.min(0.4, 0.4 * s.wall)
    const digit = (n: number, z: number) => M.union([...BARS[n]].map(k => {
      const [r0, r1, z0, z1] = ({ a: [0, W, H - B, H], g: [0, W, (H - B) / 2, (H + B) / 2], d: [0, W, 0, B], b: [W - B, W, H / 2, H], c: [W - B, W, 0, H / 2], e: [0, B, 0, H / 2] } as Record<string, number[]>)[k]
      return box(ri - 3, ri + deep, W / 2 - r1, W / 2 - r0, z + z0, z + z1)
    })).rotate(0, 0, MARK)
    const marks = [[digit(1, at[1] - 9)], [digit(2, at[1] + 2), digit(2, at[2] - 9)], [digit(3, at[2] + 2)]]
    for (let i = 0; i < 3; i++) add('tube-' + (i + 1), `Body tube ${i + 1} of 3`, `Rumpfrohr ${i + 1} von 3`, whole.intersect(cyl(ro + 5, at[i], at[i + 1])).subtract(M.union(marks[i])), { supports: i === 1, brim: i > 0, note: { en: `Has the number ${i + 1} inside, at the joint. Heavier than cardboard. ${i === 2 ? 'Is not glued: three screws hold it in the upper coupler.' : 'Glue 1 and 2 with the lower coupler.'}`, de: `Trägt innen die ${i + 1}, an der Verbindung. Schwerer als Pappe. ${i === 2 ? 'Wird nicht geklebt: Drei Schrauben halten es im oberen Verbinder.' : '1 und 2 mit dem unteren Verbinder verkleben.'}` } })
    const through = M.union(drill.map(o => radial(o.size / 2, o.z, o.angles)))
    add('coupler', 'Lower tube coupler', 'Unterer Rohrverbinder', ring(ro + g + 1.4, ro + g, JOINTS[0] - 11, JOINTS[0] + 11).subtract(through), { note: { en: 'Goes around the tube from outside, glued to both pieces. The three small holes are for the heat shield.', de: 'Sitzt außen um das Rohr, mit beiden Stücken verklebt. Die drei kleinen Löcher sind für das Hitzeschott.' } })
    // A slice of the tube at the lower joint. With coupler, heat shield ring and three screws it shows every fit there is
    add('fit-ring', 'Test ring', 'Passring', whole.intersect(cyl(ro + 5, JOINTS[0] - 11, JOINTS[0] + 15)), { apart: true, note: { en: 'A short piece of the tube, only for the test fit. It does not go into the rocket.', de: 'Ein kurzes Stück Rohr, nur für die Passprobe. Es kommt nicht in die Rakete.' } })
    // The antenna strip for 868 MHz reaches down behind the coupler
    const strip = s.antenna === '868' ? box(20, 60, -7, 7, 508, 600).rotate(0, 0, 45) : cyl(1, 0, 1)
    add('coupler-top', 'Upper tube coupler', 'Oberer Rohrverbinder', ring(ro + g + 1.8, ro + g, ...COUPLER_TOP).subtract(through).subtract(strip), { walls: 4, note: { en: 'Glued to tube 2 only. Tube 3 slides in from above and is held by the three screws of the servo deck, so the rocket can be opened again.', de: 'Nur mit Rohr 2 verkleben. Rohr 3 gleitet von oben hinein und wird von den drei Schrauben der Servoplatte gehalten. So lässt sich die Rakete wieder öffnen.' } })
  }
  // The test fit, see the first step of assembly.ts
  for (const p of parts) if ((s.printTube ? ['fit-ring', 'coupler', 'shield-ring'] : ['controller-deck']).includes(p.id)) p.test = true
  return { parts, rods: rod.map(x => ({ ...x, length: Math.round(x.length) })), drill, armRadius: rm, door: { from: lid.min[2], to: lid.max[2], width: 2 * d + 5.4 }, body }
}

/** Turned for printing, on the bed, centred. */
export function forPrint(p: Pick<Printed, 'solid' | 'turn' | 'spin'>): Manifold {
  const o = p.solid.rotate(0, 0, p.spin ?? 0).rotate(p.turn), { min, max } = o.boundingBox()
  return o.translate(-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2])
}

/** Binary STL */
export function stl(m: Manifold, name: string): Uint8Array {
  const { numProp, vertProperties: v, triVerts: t } = m.getMesh(), n = t.length / 3
  const out = new Uint8Array(84 + 50 * n), view = new DataView(out.buffer)
  new TextEncoder().encodeInto(('HopLab ' + name).slice(0, 79), out)
  view.setUint32(80, n, true)
  for (let i = 0, at = 84; i < n; i++, at += 50) {
    const a = t[3 * i] * numProp, b = t[3 * i + 1] * numProp, c = t[3 * i + 2] * numProp
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2]
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, len = Math.sqrt(x * x + y * y + z * z) || 1
    view.setFloat32(at, x / len, true); view.setFloat32(at + 4, y / len, true); view.setFloat32(at + 8, z / len, true)
    for (let k = 0; k < 3; k++) { view.setFloat32(at + 12 + 4 * k, v[a + k], true); view.setFloat32(at + 24 + 4 * k, v[b + k], true); view.setFloat32(at + 36 + 4 * k, v[c + k], true) }
  }
  return out
}
