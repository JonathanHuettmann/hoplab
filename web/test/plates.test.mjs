// SPDX-License-Identifier: GPL-3.0-or-later
// The print plates: every part is there, nothing touches, everything lies on the bed. Run: npm test
// With an argument the plates are also written as 3MF files into that folder.
import { execSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, symlinkSync, readdirSync, readFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import Module from 'manifold-3d'
import { zipSync } from 'fflate'

const dir = mkdtempSync(join(tmpdir(), 'hoplab-plates-')), out = process.argv[2]
writeFileSync(join(dir, 'package.json'), '{"type":"module"}'); symlinkSync(resolve('node_modules'), join(dir, 'node_modules'))
execSync(`npx tsc --ignoreConfig --target es2022 --module esnext --moduleResolution bundler --jsx react-jsx --skipLibCheck --types vite/client --rootDir src --outDir ${dir} src/make/cad.ts src/make/plates.ts src/make/printers.ts src/colours.ts`, { stdio: 'inherit' })
for (const f of readdirSync(join(dir, 'make'))) if (f.endsWith('.js')) { const p = join(dir, 'make', f); writeFileSync(p, readFileSync(p, 'utf8').replace(/from '(\.[^']*)'/g, "from '$1.js'")) }
const load = f => import(pathToFileURL(join(dir, 'make', f)).href)
const { design, defaults, forPrint } = await load('cad.js'), { arrange, threeMF, towerOn } = await load('plates.js'), { PRINTERS } = await load('printers.js'), { roleOf } = await load('../colours.js')
const wasm = await Module(); wasm.setup()
const C = wasm.CrossSection
let bad = 0
const fail = (...a) => { bad++; console.log('  FAIL', ...a) }

// Layer by layer: the part has to lie on the bed, nothing may start in mid-air, and no wide ceiling without supports
function printable(o, p) {
  let under = o.slice(0.1)
  if (under.area() < 15) fail(p.id, 'hardly touches the bed:', under.area().toFixed(1), 'mm²')
  if (!p.supports) for (let z = 0.3; z < o.boundingBox().max[2]; z += 0.2) {
    const now = o.slice(z), wide = now.subtract(under.offset(0.3, 'Round')).offset(-6, 'Round').area()
    for (const c of now.decompose()) if (c.area() > 2 && c.intersect(under).area() < 0.02) fail(p.id, 'starts in mid-air at', z.toFixed(1), 'mm')
    if (wide > 1) fail(p.id, 'has a wide ceiling at', z.toFixed(1), 'mm')
    under = now
  }
}

const base = { motor: { diameter: 18, length: 70 }, offsets: [[0, 0]], battery: { height: 80, width: 35, depth: 38 }, propeller: 129.5, fins: true, legs: { radius: 260, clearance: 150, damping: 0.4 }, modules: [16], camera: { width: 21, height: 17.8, depth: 15 } }
for (const [name, rocket, set] of [['standard', base, {}], ['large fins, printed tube', { ...base, largeFins: true }, { printTube: true }], ['hatch', { ...base, hatch: true }, { wall: 1 }]]) {
  const d = design(wasm, rocket, { ...defaults, ...set }), shapes = []
  const pieces = d.parts.map(p => {
    const o = forPrint(p), { min, max } = o.boundingBox(), m = o.getMesh(), positions = new Float32Array(m.vertProperties.length / m.numProp * 3)
    for (let i = 0; i < positions.length / 3; i++) for (let k = 0; k < 3; k++) positions[3 * i + k] = m.vertProperties[i * m.numProp + k]
    shapes.push({ positions, index: new Uint32Array(m.triVerts) })
    printable(o, p)
    return { id: p.id, name: p.name.en, count: p.count, size: max.map((v, i) => v - min[i]), outline: o.project().simplify(0.1).toPolygons(), hot: p.hot, walls: p.walls, infill: p.infill, supports: p.supports, test: p.test, grams: o.volume() * 1.27e-3 }
  })
  const total = pieces.reduce((s, p) => s + p.count, 0)
  for (const printer of name === 'standard' ? PRINTERS : PRINTERS.filter(p => ['bambu-lab-p2s', 'prusa-mini-', 'prusa-core-one'].includes(p.id))) for (const gap of [4]) {
    const t0 = performance.now(), { plates, tooLarge } = arrange(pieces, printer, gap, false), ms = performance.now() - t0, [bx, by, bz] = printer.bed
    const laid = plates.reduce((s, p) => s + p.spots.length, 0), left = tooLarge.reduce((s, i) => s + pieces[i].count, 0)
    if (laid + left !== total) fail(printer.id, laid, '+', left, 'of', total, 'parts')
    // The test fit lies alone on the first plate, one copy of each of its parts
    const want = pieces.filter(p => p.test).map(p => p.id).sort().join(), got = plates.filter(p => p.test).map(p => p.spots.map(s => pieces[s.piece].id).sort().join()).join(' / ')
    if (got !== want || plates.findIndex(p => !p.test) < plates.findLastIndex(p => p.test)) fail(printer.id, 'test fit is', got, 'instead of', want)
    if (name !== 'hatch' && !want) fail('no test fit')
    let near = Infinity
    if (ms > 4000) fail(printer.id, 'takes', ms.toFixed(0), 'ms')
    // Exact shapes: no part closer than the gap to another one, none over the edge or on the blocked corner
    if (name !== 'standard' || ['bambu-lab-p1s', 'bambu-lab-a1-mini', 'prusa-core-one', 'elegoo-centauri-carbon'].includes(printer.id)) for (const pl of plates) {
      const shapes = pl.spots.map(s => new C(pieces[s.piece].outline, 'EvenOdd').rotate(s.turn).translate(s.x, s.y))
      const bed = C.square([bx, by]).subtract(printer.blocked ? C.square([printer.blocked[2] - printer.blocked[0], printer.blocked[3] - printer.blocked[1]]).translate(printer.blocked[0], printer.blocked[1]) : C.square([0.001, 0.001]))
      shapes.forEach((s, i) => {
        if (s.subtract(bed).area() > 0.01) fail(printer.id, pieces[pl.spots[i].piece].id, 'over the edge')
        if (s.area() < 1) fail(pieces[pl.spots[i].piece].id, 'has no outline')
        const wide = s.offset(gap - 0.3, 'Round')
        shapes.forEach((o, k) => { if (k > i && wide.intersect(o).area() > 0.01) fail(printer.id, pieces[pl.spots[i].piece].id, 'too close to', pieces[pl.spots[k].piece].id) })
      })
      if (pl.height > bz) fail('too high')
      if (pl.spots.some(s => !!pieces[s.piece].hot !== pl.hot)) fail('two materials on one plate')
    }
    console.log(`  ${name}, ${printer.maker} ${printer.name}: ${plates.length} plates with ${plates.map(p => p.spots.length).join(' + ')} of ${total} parts${left ? ', too large: ' + tooLarge.map(i => pieces[i].id).join(', ') : ''}, ${ms.toFixed(0)} ms`)
    // With room for the prime tower: the corner stays free, nothing gets lost, the test fit is laid out as before
    const tower = towerOn(printer.bed), t = arrange(pieces, { ...printer, tower }, gap, false), corner = C.square([tower[2] - tower[0], tower[3] - tower[1]]).translate(tower[0], tower[1])
    if (t.plates.reduce((s, p) => s + p.spots.length, 0) + t.tooLarge.reduce((s, i) => s + pieces[i].count, 0) !== total) fail(printer.id, 'loses parts beside the prime tower')
    if (t.tooLarge.length > tooLarge.length) fail(printer.id, 'has parts that no longer fit beside the prime tower:', t.tooLarge.map(i => pieces[i].id).join(', '))
    for (const pl of t.plates) if (pl.tower) for (const s of pl.spots) if (new C(pieces[s.piece].outline, 'EvenOdd').rotate(s.turn).translate(s.x, s.y).intersect(corner).area() > 0.01) fail(printer.id, pieces[s.piece].id, 'stands in the prime tower')
    // A plate of its own for every colour
    const many = pieces.map(p => ({ ...p, colour: roleOf(p.id) })), byColour = arrange(many, printer, gap, false, true)
    if (byColour.plates.reduce((s, p) => s + p.spots.length, 0) + byColour.tooLarge.reduce((s, i) => s + pieces[i].count, 0) !== total) fail(printer.id, 'loses parts when every colour has its own plates')
    for (const pl of byColour.plates) if (!pl.test && pl.spots.some(s => many[s.piece].colour !== pl.colour)) fail(printer.id, 'mixes colours on a plate')
    if (printer.id === 'bambu-lab-p3c') console.log('    by colour:', byColour.plates.map(p => `${p.test ? 'test fit' : p.colour} ${p.spots.length}`).join(', '))
    if (out && ['bambu-lab-p2s', 'prusa-core-one'].includes(printer.id)) { mkdirSync(out, { recursive: true }); plates.forEach((p, i) => writeFileSync(join(out, `${name.split(/[ ,]/)[0]} ${printer.id} ${i + 1}.3mf`), zipSync(threeMF(`Plate ${i + 1}`, p, pieces, shapes, printer)))) }
  }
}
if (new Set(PRINTERS.map(p => p.id)).size !== PRINTERS.length) fail('two printers with the same id')
if (bad) { console.log(bad, 'problems'); process.exit(1) }
console.log('plates: fine')
