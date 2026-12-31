// SPDX-License-Identifier: GPL-3.0-or-later
// Can every printed part really be printed? Cuts it into layers of 0.2 mm, the way it lies on the bed, and looks for
// layers that start in the air, wide overhangs, walls thinner than one line and too little hold on the bed. Run: npm test
import { execSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, symlinkSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import Module from 'manifold-3d'

const dir = mkdtempSync(join(tmpdir(), 'hoplab-print-'))
writeFileSync(join(dir, 'package.json'), '{"type":"module"}'); symlinkSync(resolve('node_modules'), join(dir, 'node_modules'))
execSync(`npx tsc --ignoreConfig --target es2022 --module esnext --moduleResolution bundler --jsx react-jsx --skipLibCheck --types vite/client --rootDir src --outDir ${dir} src/make/cad.ts src/make/stand.ts src/make/testboard.ts`, { stdio: 'inherit' })
for (const f of readdirSync(join(dir, 'make'))) if (f.endsWith('.js')) { const p = join(dir, 'make', f); writeFileSync(p, readFileSync(p, 'utf8').replace(/from '(\.[^']*)'/g, "from '$1.js'")) }
const { design, forPrint, defaults, offsets } = await import(pathToFileURL(join(dir, 'make/cad.js')).href)
const wasm = await Module(); wasm.setup()

const LAYER = 0.2, LINE = 0.42 // height of a layer, width of a line of a 0.4 mm nozzle
const camera = { width: 17.8, height: 21, depth: 15 }, printTube = { printTube: true }
const base = { motor: { diameter: 18, length: 70 }, battery: { height: 76, width: 36, depth: 33 }, propeller: 129, fins: true, legs: { radius: 270, clearance: 150, damping: 14 }, modules: [25, 16], n: 1 }
const cases = {
  'printed tube, cameras': { camera, settings: printTube }, 'tall clear bay, two 24 mm motors': { tallBay: true, clearBay: true, modules: [], camera, motor: { diameter: 24, length: 70 }, n: 2 },
  'flaps, three motors': { largeFins: true, finFlaps: true, motor: { diameter: 24, length: 70 }, n: 3 }, 'large fins, two pairs, large battery': { largeFins: true, motor: { diameter: 24, length: 70 }, n: 2, stages: 2, battery: { height: 110, width: 50, depth: 34 } },
  'sensor carrier': { modules: [11], carried: 0 }, 'no fins, rigid legs': { fins: false, legs: { radius: 270, clearance: 150, damping: 0 }, modules: [] }, 'small propellers, 29 mm motor': { propeller: 89, motor: { diameter: 29, length: 84 }, largeFins: true }, hatch: { hatch: true },
}
const area = c => c.area()
const inside = (polys, x, y) => { let w = false; for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) w = !w; return w }
/** Goes through the overhang point by point: is there a direction in which this layer reaches solid ground on both sides within 30 mm? */
function hanging(far, now, last) {
  const held = [], loose = []
  const f = far.toPolygons(), n = now.toPolygons(), l = last.toPolygons(), b = far.bounds(), S = 0.6, out = { area: 0, reach: 0, bridge: 0, at: null }
  for (let x = b.min[0] + S / 2; x < b.max[0]; x += S) for (let y = b.min[1] + S / 2; y < b.max[1]; y += S) {
    if (!inside(f, x, y)) continue
    let best = Infinity, near = Infinity
    for (let k = 0; k < 24; k++) { const d = [0, 1].map(half => { const t = ((k + half * 24) * Math.PI) / 24, u = Math.cos(t), v = Math.sin(t); for (let r = 0.4; r <= 30; r += 0.4) { const X = x + u * r, Y = y + v * r; if (inside(l, X, Y)) return r; if (!inside(n, X, Y)) return Infinity } return Infinity }); best = Math.min(best, d[0] + d[1]); near = Math.min(near, ...d) }
    if (best <= 30) { out.bridge = Math.max(out.bridge, best); held.push([x, y]) } else loose.push([x, y, near])
  }
  // The outer line of a round wall lies a little beside the straight bridge, and lines next to a bridge hold on to it
  for (const [x, y, near] of loose) if (!held.some(h => Math.hypot(h[0] - x, h[1] - y) < 1)) { out.area += S * S; if (near > out.reach) { out.reach = near; out.at = [x.toFixed(0), y.toFixed(0)].join(',') } }
  return out
}
/** What the layers of a part say about printing it. Lengths in mm, areas in mm² */
export function layers(o) {
  const b = o.boundingBox(), out = { height: b.max[2], bed: 0, bridge: 0, air: [], wide: [], thin: [] }
  let last = null
  for (let z = LAYER / 2; z < b.max[2]; z += LAYER) {
    const now = o.slice(z)
    if (!last) out.bed = area(now)
    else {
      for (const c of now.decompose()) { const a = area(c); if (a > 0.6) { const t = c.intersect(last); if (area(t) < 0.02) out.air.push([z, a]); t.delete() } c.delete() }
      // What lies further out than the layer below can carry, unless a bridge between two sides carries it
      const near = last.offset(1.25, 'Round', 2, 16), far = now.subtract(near)
      if (area(far) > 1) { const h = hanging(far, now, last); if (h.area > 4) out.wide.push([z, h.area, h.reach, h.at]); out.bridge = Math.max(out.bridge, h.bridge) }
      near.delete(); far.delete()
    }
    const less = now.offset(-LINE / 2, 'Miter', 4), back = less.offset(LINE / 2 + 0.03, 'Miter', 4), lost = now.subtract(back)
    if (area(lost) > 1.5) out.thin.push([z, area(lost)])
    less.delete(); back.delete(); lost.delete(); last?.delete(); last = now
  }
  last?.delete()
  return out
}
let bad = 0
const seen = new Set(), short = l => l.length ? `${l.length} layers from ${l[0][0].toFixed(1)}, most ${Math.max(...l.map(x => x[1])).toFixed(0)} mm²${l[0][2] ? `, ${Math.max(...l.map(x => x[2])).toFixed(1)} mm out at ${l.reduce((a, x) => x[2] > a[2] ? x : a)[3]}` : ''}` : '-'
for (const [name, change] of Object.entries(cases)) {
  const c = { ...base, ...change }, { parts } = design(wasm, { ...c, offsets: offsets(c.n, c.motor.diameter, c.stages) }, { ...defaults, ...c.settings })
  for (const p of parts) {
    const o = forPrint(p), key = p.id + o.volume().toFixed(1)
    if (seen.has(key)) continue
    seen.add(key)
    const l = layers(o), slim = l.height / Math.sqrt(l.bed), say = process.argv.includes('-v')
    const loose = slim > 8.9 && !p.brim
    const wrong = loose || (l.air.length || l.wide.length) && !p.supports || l.thin.length > 2 || l.bed < 15
    if (wrong) bad++
    if (wrong || say) console.log(`${wrong ? '  FAIL' : '      '} ${name}: ${p.id}${p.supports ? ' (supports)' : ''}${p.brim ? ' (brim)' : loose ? ' NEEDS A BRIM' : ''}  bed ${l.bed.toFixed(0)} mm², height/hold ${slim.toFixed(1)} | in the air: ${short(l.air)} | overhang: ${short(l.wide)} | longest bridge ${l.bridge.toFixed(0)} mm | thin: ${short(l.thin)}`)
  }
}
console.log(`print: ${seen.size} different parts, ${bad} to look at`)
process.exit(bad ? 1 : 0)
