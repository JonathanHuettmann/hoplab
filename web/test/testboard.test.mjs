// SPDX-License-Identifier: GPL-3.0-or-later
// Checks the test board: every screw and nut fits at its place, nothing sticks out or overlaps, every part can be printed.
// node test/testboard.test.mjs --write  also writes the files to print into public/test-board.zip
import { execSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, symlinkSync, readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import Module from 'manifold-3d'
import { zipSync, unzipSync, strToU8 } from 'fflate'

const dir = mkdtempSync(join(tmpdir(), 'hoplab-board-'))
writeFileSync(join(dir, 'package.json'), '{"type":"module"}'); symlinkSync(resolve('node_modules'), join(dir, 'node_modules'))
execSync(`npx tsc --ignoreConfig --target es2022 --module esnext --moduleResolution bundler --jsx react-jsx --skipLibCheck --types vite/client --rootDir src --outDir ${dir} src/make/cad.ts src/make/testboard.ts src/make/plates.ts src/make/printers.ts`, { stdio: 'inherit' })
for (const f of readdirSync(join(dir, 'make'))) if (f.endsWith('.js')) { const p = join(dir, 'make', f); writeFileSync(p, readFileSync(p, 'utf8').replace(/from '(\.[^']*)'/g, (_, f) => `from '${f.replace(/\.js$/, '')}.js'`)) }
const load = f => import(pathToFileURL(join(dir, 'make', f)).href)
const { arrange, threeMF } = await load('plates.js'), { PRINTERS } = await load('printers.js'), { forPrint, stl } = await load('cad.js'), { testboard, layout, SPOTS, GRID, NUT } = await load('testboard.js')
const wasm = await Module(); wasm.setup()
const { Manifold: M } = wasm
let bad = 0
const fail = (...a) => { bad++; console.log('  FAIL', ...a) }
const parts = testboard(wasm), board = parts.find(p => p.id === 'test-board').solid, S = GRID.side
const pin = (r, z0, z1, x, y, n) => M.cylinder(z1 - z0, r, r, n).translate(x, y, z0)
for (const s of SPOTS) {
  if (s.x - s.w / 2 < 0 || s.x + s.w / 2 > S || s.y - s.h / 2 < 0 || s.y + s.h / 2 > S) fail(s.name.en, 'sticks out')
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const x = s.x + a * s.hx, y = s.y + b * s.hy
    if (board.intersect(pin(1.5, -5, 20, x, y, 48)).volume() > 0.01) fail('screw of', s.name.en)
    if (board.intersect(pin(5.5 / Math.sqrt(3), 0.1, 2.5, x, y, 6)).volume() > 0.01) fail('nut of', s.name.en)
  }
}
for (const p of SPOTS) for (const q of SPOTS) if (p !== q && Math.abs(p.x - q.x) < (p.w + q.w) / 2 && Math.abs(p.y - q.y) < (p.h + q.h) / 2) fail(p.name.en, 'and', q.name.en, 'overlap')
if (!(NUT.across > 5.5 && GRID.thick - NUT.deep >= 2)) fail('nut pocket')
// The holders have the holes the drawing shows
for (const [id, holder] of [['test-board-holder', s => s.holder && !s.motor], ['test-board-motor', s => s.motor]]) {
  const o = parts.find(p => p.id === id), s = SPOTS.find(holder)
  if (SPOTS.filter(holder).length !== o.count) fail(id, 'count')
  for (const a of [-1, 1]) for (const b of [-1, 1]) if (o.solid.intersect(pin(1.5, -5, 20, a * s.hx, b * s.hy, 48)).volume() > 0.01) fail('holes of', id)
}
const files = {}
for (const p of parts) {
  const o = forPrint(p), { min, max } = o.boundingBox(), size = max.map((v, i) => v - min[i])
  if (o.status() !== 'NoError' || o.decompose().length !== 1 || size.some(v => v > 220)) fail(p.id, o.status(), o.decompose().length, size)
  console.log(`  ${p.id.padEnd(20)} ${(o.volume() * 1.27e-3).toFixed(0)} g solid  ${size.map(v => v.toFixed(0)).join(' x ')}`)
  files[`${p.count ? p.count + 'x ' : ''}${p.id}.stl`] = stl(o, p.id)
}
for (const l of ['en', 'de']) { const svg = layout(t => t[l]); if (/undefined|NaN/.test(svg)) fail('drawing', l); files[l === 'en' ? 'layout.svg' : 'layout-de.svg'] = strToU8(svg) }
files['read-me.txt'] = strToU8('HopLab test board. PETG, no supports, no filament with carbon: it conducts.\nPrint test-piece.stl first and try a nut and your motor controller on it.\nNever run a propeller on this board.\nGuide: https://github.com/JonathanHuettmann/hoplab/blob/main/docs/test-board.md\nLicence: CERN-OHL-S-2.0\n')
// All parts find room on the plates, the test piece alone on the first one. A bed under 210 mm is too small for the board
const pieces = parts.filter(p => p.count).map(p => { const o = forPrint(p), { min, max } = o.boundingBox(); return { id: p.id, name: p.name.en, count: p.count, test: p.test, size: max.map((v, i) => v - min[i]), outline: o.project().simplify(0.1).toPolygons(), grams: 1 } })
for (const printer of PRINTERS) {
  const { plates, tooLarge } = arrange(pieces, printer, 4, false), ids = plates.map(p => p.spots.map(s => pieces[s.piece].id))
  if (ids[0].join() !== 'test-piece') fail(printer.id, 'first plate', ids[0])
  if (tooLarge.some(i => pieces[i].id !== 'test-board' || Math.min(printer.bed[0], printer.bed[1]) >= 215)) fail(printer.id, 'too large', tooLarge.map(i => pieces[i].id))
  if (ids.flat().length + tooLarge.length !== 12) fail(printer.id, ids.flat().length, 'of 12 parts')
  if (printer.id === 'bambu-lab-p3c') {
    console.log(`  ${printer.name}: plates with ${ids.map(p => p.length).join(' + ')} parts`)
    const shapes = parts.filter(p => p.count).map(p => { const m = forPrint(p).getMesh(), n = m.numProp; return { positions: Float32Array.from({ length: m.vertProperties.length / n * 3 }, (_, i) => m.vertProperties[Math.floor(i / 3) * n + i % 3]), index: new Uint32Array(m.triVerts) } })
    const out = process.argv[process.argv.indexOf('--plates') + 1]
    if (process.argv.includes('--plates')) plates.forEach((p, i) => writeFileSync(join(out, `p${i}board.3mf`), zipSync(threeMF('Test board', p, pieces, shapes, printer))))
  }
}
const target = 'public/test-board.zip'
if (process.argv.includes('--write')) writeFileSync(target, zipSync(files, { level: 9, mtime: new Date('2027-01-01T12:00:00') }))
if (!existsSync(target)) fail(target, 'is missing')
else { const have = unzipSync(readFileSync(target)); for (const [n, d] of Object.entries(files)) if (!have[n] || Buffer.compare(Buffer.from(have[n]), Buffer.from(d))) fail(n, 'in', target, 'is not up to date, run with --write') }
console.log(`test board: ${SPOTS.length} places`)
process.exit(bad ? 1 : 0)
