// SPDX-License-Identifier: GPL-3.0-or-later
// Writes the printed parts of the standard rocket, exactly as HopLab makes them for printing, into site/static/model.bin.
// Run in the folder web, after npm ci: node ../site/model/parts.mjs
import { execSync } from 'node:child_process'
import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
const { default: Module } = await import(pathToFileURL(resolve('node_modules/manifold-3d/manifold.js')).href)

const dir = mkdtempSync(join(tmpdir(), 'hoplab-model-'))
writeFileSync(join(dir, 'package.json'), '{"type":"module"}'); symlinkSync(resolve('node_modules'), join(dir, 'node_modules'))
execSync(`npx tsc --ignoreConfig --target es2022 --module esnext --moduleResolution bundler --skipLibCheck --rootDir src --outDir ${dir} src/make/cad.ts`, { stdio: 'inherit' })
const { design, defaults, offsets } = await import(pathToFileURL(join(dir, 'make/cad.js')).href)
const wasm = await Module(); wasm.setup()
const { parts, armRadius } = design(wasm, { motor: { diameter: 18, length: 70 }, battery: { height: 76, width: 36, depth: 33 }, propeller: 129, fins: true, legs: { radius: 270, clearance: 150, damping: 14 }, modules: [25, 16], camera: { width: 17.8, height: 21, depth: 15 }, offsets: offsets(1, 18, 1) }, defaults)

// Positions in 1/50 mm as 16 bit, normals split at edges sharper than 35 degrees
const list = [], blocks = []
let at = 0
const push = a => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - b.length % 4) % 4; blocks.push(b, Buffer.alloc(pad)); const from = at; at += b.length + pad; return from }
for (const p of parts) {
  if (p.apart) continue
  const m = p.solid.simplify(p.id === 'nose' ? 0.12 : 0.05).calculateNormals(0, 35).getMesh(), n = m.numProp, count = m.vertProperties.length / n
  const pos = new Int16Array(count * 3), nor = new Int8Array(count * 4)
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) { pos[3 * i + k] = Math.round((m.vertProperties[i * n + k] - (k === 2 ? 450 : 0)) * 50); nor[4 * i + k] = Math.round(m.vertProperties[i * n + 3 + k] * 127) }
  const index = count < 65536 ? new Uint16Array(m.triVerts) : new Uint32Array(m.triVerts)
  list.push({ id: p.id, others: p.others, count, tris: index.length, wide: count >= 65536, pos: push(pos), nor: push(nor), index: push(index) })
}
const head = Buffer.from(JSON.stringify({ armRadius, parts: list })), pad = Buffer.alloc((4 - head.length % 4) % 4, 32), size = Buffer.alloc(4); size.writeUInt32LE(head.length + pad.length)
const out = gzipSync(Buffer.concat([size, head, pad, ...blocks]), { level: 9 })
writeFileSync(new URL('../static/model.bin', import.meta.url), out)
console.log(list.map(p => `${p.id} ${p.tris / 3}`).join(', '), '|', Math.round(out.length / 1024), 'KB')
