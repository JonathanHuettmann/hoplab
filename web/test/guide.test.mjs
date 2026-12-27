// SPDX-License-Identifier: GPL-3.0-or-later
// Checks the building guide of several rockets: every printed part is used once, screws match the shopping list,
// both strut and damper parts sit in the right place, the wiring uses every pad once. Run: npm test
import { execSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, symlinkSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import Module from 'manifold-3d'

const dir = mkdtempSync(join(tmpdir(), 'hoplab-guide-'))
writeFileSync(join(dir, 'package.json'), '{"type":"module"}'); symlinkSync(resolve('node_modules'), join(dir, 'node_modules'))
execSync(`npx tsc --ignoreConfig --target es2022 --module esnext --moduleResolution bundler --jsx react-jsx --skipLibCheck --types vite/client --rootDir src --outDir ${dir} src/make/plan.ts`, { stdio: 'inherit' })
// Node wants the ending of the file in imports
for (const d of ['', 'make']) for (const f of readdirSync(join(dir, d))) if (f.endsWith('.js')) { const p = join(dir, d, f); writeFileSync(p, readFileSync(p, 'utf8').replace(/from '(\.[^']*)'/g, "from '$1.js'")) }
const load = f => import(pathToFileURL(join(dir, 'make', f)).href)
const { design, defaults, offsets } = await load('cad.js'), { guide } = await load('assembly.js'), { plan, parameters } = await load('wiring.js')
const wasm = await Module(); wasm.setup()
const flightParm = readFileSync('../internal/onboard/flight.parm', 'utf8')

const base = { motor: { diameter: 18, length: 70 }, battery: { height: 76, width: 36, depth: 33 }, propeller: 129, fins: true, legs: { radius: 270, clearance: 150, damping: 14 }, modules: [25, 16], n: 1 }
const camera = { width: 17.8, height: 21, depth: 15 }, L = (de, en) => (typeof de === 'object' ? de.en : en)
const cases = {
  standard: {}, 'rigid legs, no modules': { fins: false, legs: { radius: 270, clearance: 150, damping: 0 }, modules: [] }, 'three motors': { n: 3 }, 'two pairs': { n: 2, stages: 2 }, flaps: { largeFins: true, finFlaps: true },
  'clear bay with cameras': { clearBay: true, camera }, 'tall bay with cameras': { tallBay: true, modules: [], camera }, 'wide legs': { legs: { radius: 330, clearance: 180, damping: 14 } },
  'printed tube, antennas': { settings: { tube: 72, wall: 1.5, gap: 0.25, printTube: true, antenna: '868' } },
}
let bad = 0
const fail = (...a) => { bad++; console.log('  FAIL', ...a) }
for (const [name, change] of Object.entries(cases)) {
  const c = { ...base, ...change }, s = { ...defaults, ...c.settings }, rocket = { ...c, offsets: offsets(c.n, c.motor.diameter, c.stages) }, d = design(wasm, rocket, s)
  const payload = { sensors: [{ name: 'Air' }], serial: undefined, cameras: !!c.camera, flaps: !!c.finFlaps, outputs: [{ module: { en: 'Flash', de: 'Blitz' }, output: { en: 'Light', de: 'Licht' } }] }
  const { things, steps } = guide({ rocket, settings: s, printed: d.parts, armRadius: d.armRadius, door: d.door, drill: d.drill, payload, modules: [], soldered: [], twoPairs: c.stages === 2, ownModels: [] })
  const used = new Map(), screws = {}
  for (const x of steps) {
    for (const a of x.add) { if (!things.get(a.id)) fail(x.title.en, 'uses unknown part', a.id); else if (!a.done) used.set(a.id, (used.get(a.id) ?? 0) + (a.n ?? things.get(a.id).count)) }
    for (const [id, n] of x.fix ?? []) screws[id] = (screws[id] ?? 0) + n
    for (const t of [x.title, ...x.text]) if (!t.en || !t.de) fail('missing text in', x.title.en)
    if (!x.plan && !x.look) fail(x.title.en, 'has no view')
  }
  for (const p of d.parts) if (used.get(p.id) !== p.count) fail(p.id, 'is used', used.get(p.id) ?? 0, 'times, printed', p.count)
  for (const [id, n] of used) if (n !== things.get(id).count) fail(id, 'is used', n, 'times, needed', things.get(id).count)
  for (const p of d.parts) { const t = things.get(p.id); if (t.places && t.places.length !== p.count) fail(p.id, 'has', t.places.length, 'places, printed', p.count) }
  const decks = d.parts.filter(x => ['servo-deck', 'controller-deck', 'battery-tray', 'arm-hub', 'motor-ring-low', 'motor-ring-high', 'shield-ring'].includes(x.id)).length
  const want = { m3x8: decks * 3 + 6 + 16 + 2 + 16 + (c.camera ? 3 : 0), m3x18: 9, m3x20: 8, m3x30: 4 }
  for (const [id, n] of Object.entries(want)) if (screws[id] !== n) fail(id, 'steps use', screws[id], 'shopping list has', n)
  // Parts of one leg in their places, bodies as they are printed
  const at = (o, p) => { const x = p.x ?? [1, 0, 0], z = p.z ?? [0, 0, 1], y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]; return o.transform([...x, 0, ...y, 0, ...z, 0, ...p.at, 1]) }
  const leg = []
  for (const id of ['strut-end', 'damper', 'damper-piston', 'damper-spacer', 'damper-cap', 'foot']) {
    const p = d.parts.find(p => p.id === id); if (!p) continue
    const places = things.get(id).places ?? [{ at: [0, 0, 0] }]
    places.slice(0, id === 'strut-end' ? 4 : 1).forEach((q, i) => leg.push([id + ' ' + i, at(p.solid, q)]))
  }
  for (const id of ['rod-upper-1', 'rod-upper-2', 'rod-lower']) { const t = things.get(id); if (t) { const r = t.solids[0]; leg.push([id, at(wasm.Manifold.cylinder(r.to[2] - r.from[2], 2.95, 2.95, 32).translate(0, 0, r.from[2]), t.places[0])]) } }
  for (let i = 0; i < leg.length; i++) for (let j = i + 1; j < leg.length; j++) { const v = leg[i][1].intersect(leg[j][1]).volume(); if (v > 1) fail(leg[i][0], 'and', leg[j][0], 'overlap by', v.toFixed(1), 'mm³') }
  // Wiring
  const svg = plan(payload, c.stages === 2, L, false), parm = parameters(payload, c.stages === 2)
  if (!svg.startsWith('<svg') || /undefined|NaN/.test(svg)) fail('wiring plan'); if (/undefined|NaN/.test(parm)) fail('settings file')
  // What happens when the radio is lost has to be the same as in the test flights
  for (const [, k, v] of flightParm.matchAll(/^(FS_\w+) (\S+)$/gm)) if (!parm.includes(`\n${k},${v}\n`)) fail(`settings file needs ${k},${v} like the simulation`)
  const keys = parm.split('\n').filter(l => /^[A-Z]/.test(l)).map(l => l.split(',')[0]); if (new Set(keys).size !== keys.length) fail('settings twice:', keys.filter((k, i) => keys.indexOf(k) !== i))
  console.log(`${name}: ${steps.length} steps, ${[...used.values()].reduce((a, b) => a + b, 0)} pieces, ${Object.values(screws).reduce((a, b) => a + b, 0)} screws`)
}
process.exit(bad ? 1 : 0)
