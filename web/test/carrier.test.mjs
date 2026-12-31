// SPDX-License-Identifier: GPL-3.0-or-later
// Checks the sensor carrier: both boards fit with plugs and solder joints, go in at an angle, stay in, and the arms bend little.
import { execSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, symlinkSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import Module from 'manifold-3d'

const dir = mkdtempSync(join(tmpdir(), 'hoplab-carrier-'))
writeFileSync(join(dir, 'package.json'), '{"type":"module"}'); symlinkSync(resolve('node_modules'), join(dir, 'node_modules'))
execSync(`npx tsc --ignoreConfig --target es2022 --module esnext --moduleResolution bundler --jsx react-jsx --skipLibCheck --types vite/client --rootDir src --outDir ${dir} src/make/cad.ts`, { stdio: 'inherit' })
for (const f of readdirSync(join(dir, 'make'))) if (f.endsWith('.js')) { const p = join(dir, 'make', f); writeFileSync(p, readFileSync(p, 'utf8').replace(/from '(\.[^']*)'/g, "from '$1.js'")) }
const load = f => import(pathToFileURL(join(dir, 'make', f)).href)
const { design, defaults, forPrint, stl } = await load('cad.js'), { SEAT, PCB, UNDER } = await load('carrier.js')
const wasm = await Module(); wasm.setup()
const { Manifold: M, CrossSection: C } = wasm
let bad = 0
const fail = (...a) => { bad++; console.log('  FAIL', ...a) }
const base = { motor: { diameter: 18, length: 70 }, offsets: [[0, 0]], battery: { height: 76, width: 36, depth: 33 }, propeller: 129, fins: true, legs: { radius: 270, clearance: 150, damping: 14 } }
const box = (x0, x1, y0, y1, z0, z1) => M.cube([x1 - x0, y1 - y0, z1 - z0]).translate(x0, y0, z0)
const round = (w, l) => C.square([w - 5.08, l - 5.08], true).offset(2.54, 'Round').extrude(PCB)
const Z = 1.6 + UNDER // height of the underside of both boards above the plate's underside

// Middle of the board at 0, underside at 0. Measures from the board file and the CAD models of Adafruit
const pins = (x, ys, rad) => M.union(ys.map(y => M.cylinder(PCB + 2.6, rad, rad, 16).translate(x, y, -1.4)))
const qtHard = M.union([round(17.78, 20.7), box(-4.5, 4.5, -11.4, -4, PCB, 4.8), box(-1.1, 4.9, 6.2, 10.4, PCB, 4.6), box(-5.2, -2.3, 5.4, 9.8, PCB, 3.6), box(-3.7, 3.4, -0.1, 7, -1.1, 0), box(-1.8, 2.4, -7.6, -3.5, -1.1, 0)])
const seven = [-7.62, -5.08, -2.54, 0, 2.54, 5.08, 7.62], qtJoints = pins(-7.62, seven, 1.1).add(pins(7.62, seven, 1.1))
const qtPlugs = box(-6.2, 6.2, -30, -11.4, 0.1, 6.4).add(box(-1.4, 5.2, 10.4, 17, PCB, 4.6))
const seHard = M.union([round(17.78, 25.4).subtract(M.union([-10.16, 10.16].map(y => M.cylinder(9, 1.27, 1.27, 24).translate(-6.35, y, -3)))), box(-3, 3, 8.2, 12.6, PCB, 4.6), box(-3, 3, -12.6, -8.2, PCB, 4.6), box(-4, 4.2, -8, 8, PCB, 3)])
const sePlugs = box(-3.4, 3.4, 12.7, 19, PCB, 4.6)

for (const [name, modules, carried] of [['alone', [11], 0], ['above another module', [16, 11], 1], ['below another module', [11, 16], 0]]) {
  const d = design(wasm, { ...base, modules, carried }, { ...defaults, printTube: true }), p = d.parts.find(x => x.id === 'sensor-carrier'), plates = d.parts.find(x => x.id === 'module-plate')
  const floor = 699 + modules.slice(0, carried).reduce((a, b) => a + b, 0), o = p.solid.translate(0, 0, -floor), b = o.boundingBox()
  console.log(name, 'size', b.max.map((v, i) => (v - b.min[i]).toFixed(1)).join(' x '), 'mm,', (o.volume() * 1.27e-3).toFixed(1), 'g')
  if (o.decompose().length !== 1) fail(name, 'is in', o.decompose().length, 'pieces')
  if (Math.abs(b.min[2]) > 1e-3) fail('underside at', b.min[2])
  if (b.max[2] > 11 - 0.5) fail('too tall for the next plate', b.max[2])
  if (o.subtract(M.cylinder(20, 30.01, 30.01, 128)).volume() > 0.01) fail('sticks out of the plate')
  if ((plates?.count ?? 0) !== modules.length - 1) fail('module plates', plates?.count)
  const rods = M.union([30, 150, 270].map(a => M.cylinder(12, 3.3, 3.3, 24).translate(26, 0, 1.61).rotate(0, 0, a)))
  if (o.intersect(rods).volume() > 0.01) fail('spacer or nut touches', o.intersect(rods).volume())
  for (const [what, seat, hard, soft, arms] of [['QT Py', SEAT.qt, qtHard, [['solder joints', qtJoints], ['plugs', qtPlugs]], 'y'], ['sensor', SEAT.sensor, seHard, [['plug', sePlugs]], 'x']]) {
    const put = s => s.translate(seat.x, seat.y, Z + 0.02), at = put(hard)
    const hit = o.intersect(at).volume(); if (hit > 0.02) fail(what, 'overlaps by', hit)
    for (const [n, s] of soft) { const v = o.intersect(put(s)).volume(); if (v > 0.05) fail(what, n, v) }
    if (at.intersect(rods).volume() > 0.01) fail(what, 'touches a spacer')
    // It rests on its pads and is held on every side
    for (const [n, v] of [['down', [0, 0, -0.2]], ['up', [0, 0, 0.6]], ['left', [-0.7, 0, 0]], ['right', [0.7, 0, 0]], ['back', [0, 0.7, 0]], ['front', [0, -0.7, 0]]]) if (o.intersect(at.translate(v)).volume() < 0.05) fail(what, 'is loose', n)
    // Going in: hooked under the lips it swings down, only the catches may be in the way
    const edge = arms === 'y' ? [0, -seat.l / 2] : [-seat.w / 2, 0]
    const catches = arms === 'y' ? box(-40, 40, seat.y + seat.l / 2 - 1.2, 40, -1, 20) : box(seat.x + seat.w / 2 - 1.2, 40, -40, 40, -1, 20), rigid = o.subtract(catches)
    let worst = 0
    for (let a = 0; a <= 12; a += 2) {
      let best = Infinity // the hand finds the best place within the play
      for (let u = -0.2; u <= 0.6; u += 0.2) for (let h = 0; h <= 0.4; h += 0.1) {
        const t = hard.translate(-edge[0], -edge[1], 0).rotate(arms === 'y' ? [a, 0, 0] : [0, -a, 0]).translate(edge[0], edge[1], 0).translate(arms === 'y' ? [0, u, h] : [u, 0, h])
        best = Math.min(best, rigid.intersect(put(t)).volume())
      }
      worst = Math.max(worst, best)
    }
    console.log(' ', what, 'swinging in, overlap', worst.toFixed(3), 'mm³'); if (worst > 0.5) fail(what, 'does not swing in')
  }
  if (process.argv[2] && name === 'alone') {
    writeFileSync(join(process.argv[2], 'sensor-carrier.stl'), stl(forPrint(p), p.id))
    const s = (m, seat, f) => writeFileSync(join(process.argv[2], f), stl(m.translate(seat.x, seat.y, Z), f)); s(qtHard, SEAT.qt, 'qt.stl'); s(seHard, SEAT.sensor, 'sensor.stl')
  }
}
// Bending of the arms when a catch is pushed aside by 0.8 mm: 1.5 x thickness x way / length². PETG takes 2 to 3 % for a moment
for (const [n, len, thick] of [['QT Py', 17.78 / 2 - 1.3 - 1.7, 0.9], ['sensor', 11.4 - 1.3 - 2.5, 1.2]]) { const e = 150 * thick * (0.8 - 0.25) / len ** 2; console.log('arm for the', n, e.toFixed(1), '% strain'); if (e > 3) fail('arm bends too much') }
console.log(bad ? `${bad} failures` : 'sensor carrier ok'); process.exit(bad ? 1 : 0)
