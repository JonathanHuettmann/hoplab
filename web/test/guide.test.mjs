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
execSync(`npx tsc --ignoreConfig --target es2022 --module esnext --moduleResolution bundler --jsx react-jsx --skipLibCheck --types vite/client --rootDir src --outDir ${dir} src/make/plan.ts src/make/boards.ts`, { stdio: 'inherit' })
// Node wants the ending of the file in imports
for (const d of ['', 'make']) for (const f of readdirSync(join(dir, d))) if (f.endsWith('.js')) { const p = join(dir, d, f); writeFileSync(p, readFileSync(p, 'utf8').replace(/from '(\.[^']*)'/g, "from '$1.js'")) }
const load = f => import(pathToFileURL(join(dir, 'make', f)).href)
const { draw } = await load('boards.js')
const { design, defaults, offsets, PLUG, ESC } = await load('cad.js'), { guide } = await load('assembly.js'), { plan, parameters } = await load('wiring.js')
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
    if (!x.plan && !x.look && !x.figure) fail(x.title.en, 'has no view')
    if (x.figure) for (const lang of ['en', 'de']) { const svg = draw(x.figure, payload, t => t[lang]); if (!svg.startsWith('<svg') || /undefined|NaN/.test(svg)) fail(x.title.en, 'has a broken drawing') }
  }
  for (const p of d.parts) if (used.get(p.id) !== p.count) fail(p.id, 'is used', used.get(p.id) ?? 0, 'times, printed', p.count)
  for (const [id, n] of used) if (n !== things.get(id).count) fail(id, 'is used', n, 'times, needed', things.get(id).count)
  for (const p of d.parts) { const t = things.get(p.id); if (t.places && t.places.length !== p.count) fail(p.id, 'has', t.places.length, 'places, printed', p.count) }
  const decks = d.parts.filter(x => ['servo-deck', 'controller-deck', 'battery-tray', 'arm-hub', 'motor-ring-low', 'motor-ring-high', 'shield-ring'].includes(x.id)).length
  const want = { m3x8: decks * 3 + 12 + 16 + 2 + 12 + (c.camera ? 3 : 0), m3x18: 9, 'm3x18-fc': 4, m3x20: 8, m3x30: 4 }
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
  // Can it be put together? Everything that slides into the body moves along its way in small steps and must not touch what is there already.
  // Cables bend out of the way, so they are not part of this, their holes are checked below. Propellers have no hole for the shaft in this model, flaps go in tilted.
  const soft = new Set(['propeller', 'fin-flap', 'motor-wires-led', 'battery-lead-led', 'motor-wire', 'battery-lead', 'cord', 'bus-cable', 'range-cable', 'payload-cable', 'payload-cable-end', 'gps-cable']), shapes = new Map()
  const shapeOf = t => {
    if (!shapes.has(t.id)) shapes.set(t.id, t.printed ? d.parts.find(p => p.id === t.id)?.solid : (t.solids ?? []).filter(s => s.box || s.rod).map(s => {
      if (s.box) return wasm.Manifold.cube(s.box, true).rotate(0, 0, s.turn ?? 0).translate(...s.at)
      const v = s.to.map((x, i) => x - s.from[i]), l = Math.hypot(...v), up = wasm.Manifold.cylinder(l, s.rod, s.rod, 24)
      return (s.inner ? up.subtract(wasm.Manifold.cylinder(l, s.inner, s.inner, 24)) : up).rotate(0, (Math.acos(v[2] / l) * 180) / Math.PI, (Math.atan2(v[1], v[0]) * 180) / Math.PI).translate(...s.from)
    }).reduce((a, b) => (a ? a.add(b) : b), undefined))
    return shapes.get(t.id)
  }
  const copies = a => { const t = things.get(a.id), m = shapeOf(t), p = t.printed && d.parts.find(p => p.id === t.id)
    const places = t.places ?? [{ at: [0, 0, 0] }, ...(p?.others ?? []).map(([w, x, z]) => { const k = Math.cos((w * Math.PI) / 180), s = Math.sin((w * Math.PI) / 180); return { at: [k * x, s * x, z], x: [k, s, 0] } })]
    return m ? places.filter((_, i) => !a.only || a.only.includes(i)).map(q => at(m, q)) : [] }
  const volume = (a, b) => { const c = a.intersect(b), v = c.volume(); c.delete(); return v } // the memory of the geometry library has to be freed by hand
  const placed = [] // name, solid
  for (const x of steps) {
    if (x.stage !== 'body') continue
    const now = x.add.filter(a => !soft.has(a.id) && !things.get(a.id).body).flatMap(a => copies(a).map(m => [a, m]))
    for (const [a, m] of now) if (a.from && !a.from[0] && !a.from[1]) for (let k = 0; k < 40; k++) {
      const part = m.translate(0, 0, (a.from[2] * k) / 40), box = part.boundingBox(), hit = placed.find(([, q, b]) => [0, 1, 2].every(i => box.min[i] < b.max[i] && box.max[i] > b.min[i]) && volume(part, q) > 5)
      if (hit) { fail(`step "${x.title.en}": ${a.id} cannot get past ${hit[0]}, ${((a.from[2] * k) / 40).toFixed(0)} mm before its place, ${volume(part, hit[1]).toFixed(0)} mm³`); part.delete(); break }
      part.delete()
    }
    for (const [a, m] of now) placed.push([a.id, m, m.boundingBox()])
  }
  // The battery plug goes through hub and tray, the 8-pin plug through hub, tray and controller deck
  const part = id => d.parts.find(p => p.id === id).solid, through = (id, w, h, deg, from, to) => { let best = Infinity; for (let r = 0; r <= 34; r += 0.5) { const a = (deg * Math.PI) / 180; const box = wasm.Manifold.cube([h, w, to - from], true).rotate(0, 0, deg).translate(r * Math.cos(a), r * Math.sin(a), (from + to) / 2); best = Math.min(best, volume(box, part(id))); box.delete() } return best }
  const hole = (id, w, h, degs) => { const b = part(id).boundingBox(), v = Math.min(...degs.flatMap(g => [through(id, w, h, g, b.min[2] - 1, b.max[2] + 1), through(id, h, w, g, b.min[2] - 1, b.max[2] + 1)])); if (v > 0.5) fail(`${id}: a plug of ${w} x ${h} mm does not fit through, ${v.toFixed(0)} mm³ in the way`) }
  hole('arm-hub', 16.2, 8.2, [PLUG]); hole('battery-tray', 16.2, 8.2, [90, 95, 100, 105]); hole('arm-hub', 10.2, 3.4, [0]); hole('battery-tray', 10.2, 3.4, [265, 270, 275]); hole('controller-deck', 10.2, 3.4, [0, 90])
  // The loose plug, 2 x 5 pins, goes through servo deck, piston and bay floor
  hole('servo-deck', 5.4, 13.2, [90]); hole('piston', 13.2, 5.4, [0]); hole('bay-floor', 13.2, 5.4, [0])
  if (through('arm-hub', 16.2, 8.2, 0, d.parts.find(p => p.id === 'arm-hub').solid.boundingBox().min[2] - 1, d.parts.find(p => p.id === 'arm-hub').solid.boundingBox().max[2] + 1) < 5) fail('the check for the battery plug finds nothing where there is no slot')
  // Cables run through openings, never through a printed part. The one of the range sensor passes the wall of the tube through its own hole
  for (const id of ['bus-cable', 'range-cable', 'payload-cable-end', 'payload-cable', 'gps-cable', 'motor-wires-led', 'battery-lead-led']) {
    const m = shapeOf(things.get(id)); if (!m) { fail('no shape for', id); continue }
    for (const p of d.parts) if (!p.apart && !(p.others.length === 0 && things.get(p.id).places)) for (const c of copies({ id: p.id })) { const v = volume(m, c); if (v > 2) fail(id, 'runs through', p.id, v.toFixed(0), 'mm³') }
  }
  // Room for the 8-pin plug beside its socket, 6 mm deep and 11 mm wide, and for the fingers that push it in
  { const plug = wasm.Manifold.cube([6, 11, 3.4], true).translate(17.4 + 3, -6.7, 491.5); for (const id of ['deck-post', 'controller-deck', 'servo-deck']) for (const c of copies({ id })) { const v = volume(plug, c); if (v > 0.1) fail('the 8-pin plug hits', id, v.toFixed(0), 'mm³') }
    const board = wasm.Manifold.cube([37, 38, 6], true).translate(0, 0, 494); for (const c of copies({ id: 'deck-post' })) { const v = volume(board, c); if (v > 0.1) fail('a post hits the flight controller', v.toFixed(1), 'mm³') } }
  { const c = things.get('bus-cable').solids.filter(s => s.rod && s.colour === '#e8b400'), l = c.reduce((n, s) => n + Math.hypot(...s.to.map((x, i) => x - s.from[i])), 0); if (l > 270) fail('the 8-pin cable has to be longer than', l.toFixed(0), 'mm'); if (name === 'standard') console.log(`  8-pin cable: ${l.toFixed(0)} mm of its 300 mm`) }
  // A cable tie of 2.5 mm goes through the slit beside every opening
  hole('controller-deck', 3, 1.5, [72, 73, 287, 288]); hole('servo-deck', 3, 1.5, [113]); hole('bay-floor', 3, 1.5, [72, 73])
  for (const [, m] of placed) m.delete()
  if (ESC !== 25.5) fail('hole pattern of the motor controller')
  // Wiring
  const svg = plan(payload, c.stages === 2, L, false), parm = parameters(payload, c.stages === 2)
  if (!svg.startsWith('<svg') || /undefined|NaN/.test(svg)) fail('wiring plan'); if (/undefined|NaN/.test(parm)) fail('settings file')
  // What happens when the radio is lost has to be the same as in the test flights
  for (const [, k, v] of flightParm.matchAll(/^(FS_\w+) (\S+)$/gm)) if (!parm.includes(`\n${k},${v}\n`)) fail(`settings file needs ${k},${v} like the simulation`)
  const keys = parm.split('\n').filter(l => /^[A-Z]/.test(l)).map(l => l.split(',')[0]); if (new Set(keys).size !== keys.length) fail('settings twice:', keys.filter((k, i) => keys.indexOf(k) !== i))
  console.log(`${name}: ${steps.length} steps, ${[...used.values()].reduce((a, b) => a + b, 0)} pieces, ${Object.values(screws).reduce((a, b) => a + b, 0)} screws`)
}
process.exit(bad ? 1 : 0)
