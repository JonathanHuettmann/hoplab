// SPDX-License-Identifier: GPL-3.0-or-later
// Checks the printed parts of several rockets: closed bodies, print bed, no two parts in the same place. Run: npm test
import { execSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, symlinkSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import Module from 'manifold-3d'

const dir = mkdtempSync(join(tmpdir(), 'hoplab-cad-'))
writeFileSync(join(dir, 'package.json'), '{"type":"module"}'); symlinkSync(resolve('node_modules'), join(dir, 'node_modules'))
execSync(`npx tsc --ignoreConfig --target es2022 --module esnext --moduleResolution bundler --jsx react-jsx --skipLibCheck --types vite/client --rootDir src --outDir ${dir} src/make/cad.ts`, { stdio: 'inherit' })
// Node wants the ending of the file in imports
for (const f of readdirSync(join(dir, 'make'))) if (f.endsWith('.js')) { const p = join(dir, 'make', f); writeFileSync(p, readFileSync(p, 'utf8').replace(/from '(\.[^']*)'/g, "from '$1.js'")) }
const { design, forPrint, stl, defaults, offsets, film, FILM, FLAP } = await import(pathToFileURL(join(dir, 'make/cad.js')).href)
const wasm = await Module(); wasm.setup()

const base = { motor: { diameter: 18, length: 70 }, battery: { height: 76, width: 36, depth: 33 }, propeller: 129, fins: true, legs: { radius: 270, clearance: 150, damping: 14 }, modules: [25, 16], n: 1 }
const cases = {
  standard: {}, 'no fins, rigid legs': { fins: false, legs: { radius: 270, clearance: 150, damping: 0 }, modules: [] },
  'two 24 mm motors': { motor: { diameter: 24, length: 70 }, n: 2 }, 'three 18 mm motors': { n: 3 }, 'large fins, one 29 mm motor': { largeFins: true, motor: { diameter: 29, length: 84 } }, 'large fins, two pairs of 24 mm, large battery': { largeFins: true, motor: { diameter: 24, length: 70 }, n: 2, stages: 2, battery: { height: 110, width: 50, depth: 34 } }, 'two pairs of 18 mm': { n: 2, stages: 2 }, 'two pairs of 24 mm': { motor: { diameter: 24, length: 70 }, n: 2, stages: 2 }, 'long motor': { motor: { diameter: 24, length: 80 } }, 'short motor': { motor: { diameter: 18, length: 50 } },
  'large battery': { battery: { height: 110, width: 50, depth: 34 } }, 'small propellers': { propeller: 89 }, 'wide legs': { legs: { radius: 330, clearance: 180, damping: 14 } },
  'tall bay': { tallBay: true, modules: [] },
  'clear bay': { clearBay: true }, 'clear tall bay with cameras': { clearBay: true, tallBay: true, modules: [], camera: { width: 17.8, height: 21, depth: 15 } },
  'cameras': { camera: { width: 17.8, height: 21, depth: 15 } }, 'cameras above a tall bay': { tallBay: true, modules: [], camera: { width: 17.8, height: 21, depth: 15 } },
  'fins with flaps': { largeFins: true, finFlaps: true, motor: { diameter: 24, length: 70 }, n: 3 }, 'flaps, large battery, printed tube': { largeFins: true, finFlaps: true, battery: { height: 110, width: 50, depth: 34 }, settings: { printTube: true } },
  'printed tube': { settings: { printTube: true } },
  'other tube, printed': { settings: { tube: 72, wall: 1.5, gap: 0.25, printTube: true } },
}
let bad = 0
const fail = (...a) => { bad++; console.log('  FAIL', ...a) }
for (const [name, change] of Object.entries(cases)) {
  const c = { ...base, ...change }, s = { ...defaults, ...c.settings }
  const { parts, rods, drill, armRadius, door, body } = design(wasm, { ...c, offsets: offsets(c.n, c.motor.diameter, c.stages) }, s)
  let grams = 0
  const placed = []
  for (const p of parts) {
    const o = forPrint(p), { min, max } = o.boundingBox(), size = max.map((v, i) => v - min[i]), g = o.volume() * 1.27e-3
    grams += g * p.count
    if (o.status() !== 'NoError' || o.volume() < 50) fail(p.id, o.status(), o.volume())
    if (o.decompose().filter(x => Math.abs(x.volume()) > 0.01).length !== 1) fail(p.id, 'falls into', o.decompose().length, 'pieces')
    if (size.some(v => v > 250)) fail(p.id, 'is larger than the print bed', size)
    if (Math.abs(min[2]) > 1e-3) fail(p.id, 'is not on the bed')
    const n = new DataView(stl(o, p.id).buffer).getUint32(80, true); if (n !== o.numTri()) fail(p.id, 'STL')
    if (name === 'standard' || process.argv.includes('-v')) console.log(`  ${p.id.padEnd(18)} ${p.count} x ${g.toFixed(1).padStart(5)} g  ${size.map(v => v.toFixed(0)).join(' x ')}`)
    if (!p.apart) for (const [a, x, z] of [[0, 0, 0], ...p.others]) placed.push([p.id, p.solid.translate(x, 0, z).rotate(0, 0, a)])
    if (!p.apart && p.others.length + 1 !== p.count) fail(p.id, 'count')
  }
  const tube = wasm.Manifold.cylinder(540, s.tube / 2, s.tube / 2, 96).subtract(wasm.Manifold.cylinder(540, s.tube / 2 - s.wall, s.tube / 2 - s.wall, 96)).translate(0, 0, 150)
  const pack = wasm.Manifold.cube([c.battery.width, c.battery.depth, c.battery.height], true).rotate(0, 0, 15).translate(0, 0, 415)
  const motors = offsets(c.n, c.motor.diameter, c.stages).map(([x, y]) => wasm.Manifold.cylinder(c.motor.length, c.motor.diameter / 2, c.motor.diameter / 2, 48).translate(x, y, 147))
  placed.push(['battery', pack], ...motors.map(m => ['motor', m]))
  for (const a of [0, 90, 180, 270]) placed.push(['arm', wasm.Manifold.cube([armRadius - 26, 10, 10]).translate(12, -5, 326).rotate(0, 0, a)])
  for (const d of drill) for (const a of d.angles) placed.push(['screw at ' + d.z, wasm.Manifold.cylinder(14, 1.2, 1.2, 24).rotate(0, 90, 0).translate(s.tube / 2 - 6, 0, d.z).rotate(0, 0, a)])
  if (c.tallBay) placed.push(['can satellite', wasm.Manifold.cylinder(115, 33, 33, 96).translate(0, 0, 699.1)])
  if (c.clearBay) {
    const { height, length } = film(c, s), r = s.tube / 2 - 1
    if (length > 2 * Math.PI * (r - FILM / 2)) fail('film is too long')
    placed.push(['film', wasm.Manifold.cylinder(height, r - 0.02, r - 0.02, 96).subtract(wasm.Manifold.cylinder(height, r - FILM, r - FILM, 96)).translate(0, 0, 699.5)])
  }
  if (c.camera) for (const a of [45, 225]) { const { width: w, height: h, depth: d } = c.camera, x = Math.sqrt((s.tube / 2 - 1.8) ** 2 - (w / 2 + 0.3) ** 2); placed.push(['camera at ' + a, wasm.Manifold.cube([d, w, h]).translate(x - d, -w / 2, 790 + (c.tallBay ? 40 : 0) + 0.3).rotate(0, 0, a)]) }
  if (c.finFlaps) { // servos as they are sold, their arms, push rods and hinge wires
    const o = s.tube / 2 + s.gap, { Manifold: M } = wasm, box = (x0, x1, y0, y1, z0, z1) => M.cube([x1 - x0, y1 - y0, z1 - z0]).translate(x0, y0, z0), m = o + FLAP.out
    const servo = M.union([box(m - 6.1, m + 6.1, -14.4, 8.3, FLAP.servo - 11.4, FLAP.servo + 11.4), box(m - 6.1, m + 6.1, 1.5, 3.95, FLAP.servo - 16.1, FLAP.servo + 16.1)])
    const lever = box(m - 3, o + FLAP.at + 2, 12.5, 15.5, FLAP.shaft - 3, FLAP.shaft + 3), rod = M.cylinder(FLAP.shaft - FLAP.hinge - 8, 0.6, 0.6, 16).translate(o + FLAP.at, FLAP.horn, FLAP.hinge + 4), wire = M.cylinder(FLAP.to + 2, 1, 1, 16).rotate(0, 90, 0).translate(o + 1.5, 0, FLAP.hinge)
    for (const a of [0, 90, 180, 270]) for (const [n, p] of [['flap servo', servo], ['servo arm', lever], ['push rod', rod], ['hinge wire', wire]]) placed.push([n, p.rotate(0, 0, a)])
    // A flap turns 10 degrees to each side without touching anything and is stopped by the tail before 12
    const tail = parts.find(p => p.id === 'tail').solid, flap = parts.find(p => p.id === 'fin-flap').solid
    for (const d of [-12, -FLAP.turn, -5, 5, FLAP.turn, 12]) {
      const turned = flap.translate(0, 0, -FLAP.hinge).rotate(d, 0, 0).translate(0, 0, FLAP.hinge), hit = turned.intersect(tail).volume()
      if (Math.abs(d) <= FLAP.turn ? hit > 0.02 : hit < 0.5) fail('flap at', d, 'degrees touches the tail by', hit.toFixed(2), 'mm³')
    }
  }
  if (!s.printTube) placed.push(['tube', drill.reduce((t, d) => d.angles.reduce((u, a) => u.subtract(wasm.Manifold.cylinder(60, d.size / 2, d.size / 2, 24).rotate(0, 90, 0).translate(0, 0, d.z).rotate(0, 0, a)), t), tube).subtract(wasm.Manifold.union([0, 90].map(a => wasm.Manifold.cube([200, 10.6, 10.6], true).translate(0, 0, 331).rotate(0, 0, a))))])
  // The battery goes in and out through the door, past everything else that is mounted
  for (let out = 5; out < 80; out += 5) { const moving = pack.translate(out * Math.cos((195 * Math.PI) / 180), out * Math.sin((195 * Math.PI) / 180), 0)
    for (const [id, o] of [...placed.filter(p => !['battery', 'battery-door'].includes(p[0]) && !p[0].startsWith('tube')), ['tube', body()]]) { const v = moving.intersect(o).volume(); if (v > 0.5) { fail('battery hits', id, 'on its way out,', v.toFixed(1), 'mm³'); out = 80; break } } }
  if (door.to - door.from < 60) fail('door', door)
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
    const v = placed[i][1].intersect(placed[j][1]).volume()
    if (v > 0.5) fail(placed[i][0], 'and', placed[j][0], 'overlap by', v.toFixed(1), 'mm³')
  }
  // The rib in a printed tube lets every deck in at one angle only, also where the holes would fit after a third of a turn
  if (s.printTube) for (const id of ['shield-ring', 'battery-tray', 'arm-hub', 'controller-deck', 'servo-deck', 'motor-ring-low', 'motor-ring-high']) for (const turn of [5, 120, 240]) {
    if (parts.find(p => p.id === id).solid.rotate(0, 0, turn).intersect(body()).volume() < 0.5) fail(id, 'also goes in turned by', turn, 'degrees')
  }
  // Numbers in the printed tube: complete, nowhere near a hole, hidden behind the coupler, and at least half of the wall stays
  if (s.printTube) {
    const pieces = [1, 2, 3].map(i => parts.find(p => p.id === 'tube-' + i).solid), cut = body().subtract(wasm.Manifold.union(pieces)).decompose().filter(x => x.volume() > 0.01)
    const covered = wasm.Manifold.union(['coupler', 'coupler-top'].map(id => { const b = parts.find(p => p.id === id).solid.boundingBox(); return wasm.Manifold.cube([200, 200, b.max[2] - b.min[2]], true).translate(0, 0, (b.max[2] + b.min[2]) / 2) }))
    const area = { 1: 7 * 1.2, 2: 3 * 5 * 1.2 + 2 * 1.2 * 2.6, 3: 3 * 5 * 1.2 + 7 * 1.2 - 3 * 1.44 }, want = [1, 2, 2, 3].reduce((t, n) => t + area[n], 0), got = cut.reduce((t, x) => t + x.volume(), 0) / Math.min(0.4, 0.4 * s.wall)
    if (Math.abs(got / want - 1) > 0.25) fail('numbers in the tube', got.toFixed(1), 'instead of', want.toFixed(1), 'mm²')
    for (const x of cut) {
      if (x.subtract(covered).volume() > 0.01) fail('a number is not covered by the coupler', x.boundingBox())
      if (x.subtract(wasm.Manifold.cylinder(900, s.tube / 2 - s.wall / 2, s.tube / 2 - s.wall / 2, 200)).volume() > 0.01) fail('a number is cut too deep')
    }
    console.log(`  numbers: ${cut.length} cuts, ${got.toFixed(1)} of ${want.toFixed(1)} mm²`)
  }
  if (rods.some(r => !(r.length > 30))) fail('rods', rods)
  console.log(`${name}: ${parts.length} parts, ${grams.toFixed(0)} g, rods ${rods.map(r => r.length).join(' ')}`)
}
process.exit(bad ? 1 : 0)
