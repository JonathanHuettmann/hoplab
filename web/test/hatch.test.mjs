// SPDX-License-Identifier: GPL-3.0-or-later
// The hatch of the kilometre rocket: parts fit, the pin holds and lets go, the satellite gets out. Run: npm test
import { execSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, symlinkSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import Module from 'manifold-3d'

const dir = mkdtempSync(join(tmpdir(), 'hoplab-hatch-'))
writeFileSync(join(dir, 'package.json'), '{"type":"module"}'); symlinkSync(resolve('node_modules'), join(dir, 'node_modules'))
execSync(`npx tsc --ignoreConfig --target es2022 --module esnext --moduleResolution bundler --jsx react-jsx --skipLibCheck --types vite/client --rootDir src --outDir ${dir} src/make/hatchGuide.ts`, { stdio: 'inherit' })
// Node wants the ending of the file in imports
for (const f of readdirSync(join(dir, 'make'))) if (f.endsWith('.js')) { const p = join(dir, 'make', f); writeFileSync(p, readFileSync(p, 'utf8').replace(/from '(\.[^']*)'/g, "from '$1.js'")) }
const { hatch, HATCH: H, swung } = await import(pathToFileURL(join(dir, 'make/hatch.js')).href), { forPrint } = await import(pathToFileURL(join(dir, 'make/cad.js')).href)
const { hatchGuide, hatchShopping } = await import(pathToFileURL(join(dir, 'make/hatchGuide.js')).href)
const wasm = await Module(); wasm.setup()
const M = wasm.Manifold, cyl = (r, a, b, x = 0, y = 0) => M.cylinder(b - a, r, r, 96).translate(x, y, a), hit = (a, b) => a.intersect(b).volume()
let bad = 0
const fail = (...a) => { bad++; console.log('  FAIL', ...a) }
for (const [name, set] of Object.entries({ standard: { tube: 70, wall: 1, gap: 0.2 }, 'thick tube, loose fit': { tube: 70, wall: 2, gap: 0.4 } })) {
  const { parts, rods } = hatch(wasm, set), of = id => parts.find(p => p.id === id).solid
  let grams = 0
  for (const p of parts) {
    const o = forPrint(p), { min, max } = o.boundingBox(), size = max.map((v, i) => v - min[i]), g = o.volume() * 1.27e-3; grams += g
    if (o.status() !== 'NoError') fail(p.id, o.status())
    const n = o.decompose().filter(x => Math.abs(x.volume()) > 0.01).length; if (n !== 1) fail(p.id, 'falls into', n, 'pieces')
    if (size.some(v => v > 250)) fail(p.id, 'is larger than the print bed')
    if (name === 'standard') console.log(`  ${p.id.padEnd(14)} ${g.toFixed(1).padStart(5)} g  ${size.map(v => v.toFixed(0)).join(' x ')}`)
  }
  const v = H.servo, l = H.latch, r = H.pin / 2, top = l.z + 7.5, hinge = cyl(r, 1442, 1598, H.hinge.x, H.hinge.y), latch = cyl(r, top - rods[1].length, top, l.x, l.y)
  const can = cyl(H.can.r, H.floor + 0.05, H.floor + 0.05 + H.can.height, H.can.x, 0), gap = H.spring.face - H.spring.seat
  const servo = M.cube([22.8, 22.7, 12.2]).translate(v.x - 16.8, -30.7, v.z - 6.1).add(M.cube([32.2, 2.5, 12]).translate(v.x - 21.5, -26.7, v.z - 6))
  const things = { ...Object.fromEntries(parts.map(p => [p.id, p.solid])), hinge, latch, can, servo, tube: cyl(H.tube / 2, 1300, H.foot).subtract(cyl(H.tube / 2 - set.wall, 1299, H.foot + 1)), nose: cyl(H.tube / 2 - H.wall - 0.2, 1608, 1625) }
  const list = Object.entries(things)
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const o = hit(list[i][1], list[j][1]); if (o > 0.5) fail(list[i][0], 'and', list[j][0], 'overlap by', o.toFixed(1), 'mm³') }
  // Closed: neither way out. Pin down: the hatch swings free of everything
  if (hit(swung(of('hatch'), 1.5), latch) < 1) fail('the pin does not hold the hatch')
  const down = latch.translate(0, 0, -H.travel), slider = of('latch-slider').translate(0, 0, -H.travel)
  for (const id of ['hatch-floor', 'servo']) if (hit(slider, things[id]) > 0.5) fail('slider hits', id)
  for (let a = 0; a <= 125; a += 2.5) for (const [id, o] of [['bay', of('hatch-bay')], ['pin', down], ['floor', of('hatch-floor')], ['roof', of('hatch-roof')]]) { const x = hit(swung(of('hatch'), a), o); if (x > 0.3) fail('hatch open by', a, 'hits', id, x.toFixed(1)) }
  // The satellite moves out step by step and pushes the hatch ahead of it
  let angle = 0
  for (let x = 0; x <= 110; x += 2) {
    const c = can.translate(x, 0, 0)
    for (const id of ['hatch-bay', 'hatch-roof', 'hatch-floor']) if (hit(c, of(id)) > 0.3) fail('satellite hits', id, 'after', x, 'mm')
    while (hit(c, swung(of('hatch'), angle)) > 0.3 && angle < 130) angle += 1
    if (angle >= 130) { fail('the satellite is stuck in the hatch after', x, 'mm'); break }
  }
  // Every printed part is used once, the screws match the shopping list
  const { things: all, steps } = hatchGuide(parts, rods), used = new Map(), screws = {}
  for (const x of steps) {
    for (const a of x.add) { if (!all.get(a.id)) fail(x.title.en, 'uses unknown part', a.id); else if (!a.done) used.set(a.id, (used.get(a.id) ?? 0) + all.get(a.id).count) }
    for (const [id, n] of x.fix ?? []) screws[id] = (screws[id] ?? 0) + n
  }
  for (const [id, t] of all) if (used.get(id) !== t.count) fail(id, 'is used', used.get(id) ?? 0, 'times, needed', t.count)
  const wanted = hatchShopping(rods, grams).find(i => i.id === 'hatch-screws').name.en
  if (wanted !== `Screws: ${screws.m3x8} x M3 x 8, ${screws.m2x8} x M2 x 8`) fail('screws:', wanted, screws)
  if (gap < 11) fail('no room for the springs:', gap)
  console.log(`hatch, ${name}: ${parts.length} parts, ${grams.toFixed(0)} g, springs ${gap.toFixed(1)} mm long when closed, hatch opens to ${angle}°, pins ${rods.map(x => x.length).join(' ')} mm`)
}
process.exit(bad ? 1 : 0)
