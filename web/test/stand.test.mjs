// SPDX-License-Identifier: GPL-3.0-or-later
// Checks the thrust stand with the load cell, an arm, the motor plate of the rocket and the propeller in place.
// node test/stand.test.mjs --write  also writes the files to print into public/thrust-stand.zip
import { execSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, symlinkSync, readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import Module from 'manifold-3d'
import { zipSync, unzipSync, strToU8 } from 'fflate'

const dir = mkdtempSync(join(tmpdir(), 'hoplab-stand-'))
writeFileSync(join(dir, 'package.json'), '{"type":"module"}'); symlinkSync(resolve('node_modules'), join(dir, 'node_modules'))
execSync(`npx tsc --ignoreConfig --target es2022 --module esnext --moduleResolution bundler --jsx react-jsx --skipLibCheck --types vite/client --rootDir src --outDir ${dir} src/make/cad.ts src/make/stand.ts`, { stdio: 'inherit' })
// Node wants the ending of the file in imports
for (const f of readdirSync(join(dir, 'make'))) if (f.endsWith('.js')) { const p = join(dir, 'make', f); writeFileSync(p, readFileSync(p, 'utf8').replace(/from '(\.[^']*)'/g, (_, f) => `from '${f.replace(/\.js$/, '')}.js'`)) }
const load = f => import(pathToFileURL(join(dir, 'make', f)).href)
const { design, forPrint, stl, defaults, offsets } = await load('cad.js'), { stand, shaft, CELL, ARM_FROM } = await load('stand.js')
const wasm = await Module(); wasm.setup()
const { Manifold: M } = wasm
let bad = 0
const fail = (...a) => { bad++; console.log('  FAIL', ...a) }

const rocket = design(wasm, { motor: { diameter: 18, length: 70 }, battery: { height: 76, width: 36, depth: 33 }, propeller: 129, fins: true, legs: { radius: 270, clearance: 150, damping: 14 }, modules: [], offsets: offsets(1, 18) }, defaults)
const plate = rocket.parts.find(p => p.id === 'motor-plate'), arm = rocket.rods.find(r => r.name.en.startsWith('Propeller arm')).length
// From the rocket to the stand: the arm points up, the motor to the front
const onStand = m => m.translate(-12, 0, -331).rotate(0, -90, 0).mirror([1, 0, 0]).translate(CELL.width / 2, 0, ARM_FROM)
const parts = stand(wasm), axis = shaft(arm)
const hole = M.cylinder(40, 2, 2, 24).rotate(0, 90, 0).translate(-10, 0, 0)
const cell = CELL.holes.flatMap(h => [h, CELL.length - h]).reduce((c, h) => c.subtract(hole.translate(0, 0, h)), M.cube([CELL.width, CELL.width, CELL.length]).translate(0, -CELL.width / 2, 0)).translate(0, 0, CELL.foot)
const tube = M.cube([10, 10, arm]).subtract(M.cube([8, 8, arm]).translate(1, 1, 0)).translate(CELL.width / 2 - 5, -5, ARM_FROM)
const motor = M.cylinder(20, 14, 14, 48).rotate(0, 90, 0).translate(CELL.width / 2 + 7.2, 0, axis), disc = M.cylinder(12, 64.5, 64.5, 96).rotate(0, 90, 0).translate(CELL.width / 2 + 24, 0, axis)
const all = [...parts.map(p => [p.id, p.solid]), ['motor-plate', onStand(plate.solid)], ['load cell', cell], ['arm', tube], ['motor', motor], ['propeller', disc]]
for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const v = all[i][1].intersect(all[j][1]).volume(); if (v > 0.5 && !(all[i][0] === 'motor' && all[j][0] === 'propeller')) fail(all[i][0], 'and', all[j][0], 'overlap by', v.toFixed(1), 'mm³') }
// Only the ends of the load cell may touch anything
const middle = M.cube([30, 30, 27]).translate(-8, -15, CELL.foot + 24)
for (const p of parts) if (p.solid.intersect(middle.intersect(M.cube([15, 15, 27]).translate(-1, -7.5, CELL.foot + 24))).volume() > 0.01) fail(p.id, 'touches the middle of the load cell')
// Screws go through
for (const z of [CELL.foot + 5.5, CELL.foot + 15.5, CELL.foot + CELL.length - 5.5, CELL.foot + CELL.length - 15.5]) for (const [id, o] of all.slice(0, 5)) if (o.intersect(M.cylinder(60, 1.5, 1.5, 24).rotate(0, 90, 0).translate(-20, 0, z)).volume() > 0.01) fail('screw at', z, 'hits', id)
const files = {}
for (const p of [...parts.map(p => ({ id: p.id, solid: p.print, turn: [0, 0, 0] })), plate]) {
  const o = forPrint(p), { min, max } = o.boundingBox(), size = max.map((v, i) => v - min[i])
  if (o.status() !== 'NoError' || o.decompose().length !== 1 || size.some(v => v > 250)) fail(p.id, o.status(), o.decompose().length, size)
  console.log(`  ${p.id.padEnd(20)} ${(o.volume() * 1.27e-3).toFixed(0)} g solid  ${size.map(v => v.toFixed(0)).join(' x ')}`)
  files[p.id + '.stl'] = stl(o, p.id)
}
console.log(`thrust stand: arm ${arm} mm, shaft ${axis} mm above the table, propeller ${(axis - 64.5).toFixed(0)} mm`)
files['read-me.txt'] = strToU8('HopLab thrust stand. PETG, 5 walls, 50 % infill, no supports.\nGuide: https://github.com/JonathanHuettmann/hoplab/blob/main/docs/thrust-stand.md\nLicence: GPL-3.0-or-later\n')
const target = 'public/thrust-stand.zip'
if (process.argv.includes('--write')) writeFileSync(target, zipSync(files, { level: 9, mtime: new Date('2027-01-01T12:00:00') }))
if (process.argv.includes('--show')) for (const [id, o] of all) writeFileSync(join(process.argv.at(-1), id.replace(' ', '-') + '.stl'), stl(o, id))
if (!existsSync(target)) fail(target, 'is missing')
else { const have = unzipSync(readFileSync(target)); for (const [n, d] of Object.entries(files)) if (!have[n] || Buffer.compare(Buffer.from(have[n]), Buffer.from(d))) fail(n, 'in', target, 'is not up to date, run with --write') }
process.exit(bad ? 1 : 0)
