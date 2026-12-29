// SPDX-License-Identifier: GPL-3.0-or-later
// Computes the printed parts beside the page, so that the page stays usable. Also packs the ZIP.
import { zipSync } from 'fflate'
import Module, { type Manifold } from 'manifold-3d'
import { design, forPrint, stl, type Printed } from './cad'
import { testboard } from './testboard'
import type { Ask, Answer } from './workshop'

const DENSITY = 1.27e-3 // PETG, g/mm³
const say = (a: Answer, move: Transferable[] = []) => (self as unknown as { postMessage: (a: Answer, move: Transferable[]) => void }).postMessage(a, move)
let parts: Printed[] = []

function shapeOf(o: Manifold) {
  const { min, max } = o.boundingBox(), size = max.map((v, i) => v - min[i]), mesh = o.getMesh(), n = mesh.numProp
  const positions = new Float32Array(mesh.vertProperties.length / n * 3)
  for (let i = 0; i < positions.length / 3; i++) for (let k = 0; k < 3; k++) positions[3 * i + k] = mesh.vertProperties[i * n + k]
  return { positions, index: new Uint32Array(mesh.triVerts), size }
}

function build(p: Pick<Printed, 'id' | 'solid' | 'turn' | 'spin'>) {
  const o = forPrint(p), shape = shapeOf(o), file = stl(o, p.id), grams = o.volume() * DENSITY, shadow = o.project().simplify(0.1), outline = shadow.toPolygons() as [number, number][][]
  shadow.delete()
  o.delete()
  const { min, max } = p.solid.rotate(0, 0, p.spin ?? 0).rotate(p.turn).boundingBox()
  return { grams, size: shape.size, shape, outline, shift: [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]], file }
}

/** The engine arrives compiled, so that several workers share it */
async function start(engine: WebAssembly.Module) {
  const wasm = await Module({ instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) => { WebAssembly.instantiate(engine, imports).then(i => done(i, engine), e => say({ is: 'failed', why: String(e) })); return {} } } as unknown as Parameters<typeof Module>[0])
  wasm.setup()
  return wasm
}

self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    if (data.do === 'design') {
      const d = design(await start(data.engine), data.rocket, data.settings)
      parts = d.parts
      say({ is: 'designed', design: { parts: parts.map(({ solid: _, ...p }) => p), rods: d.rods, drill: d.drill, armRadius: d.armRadius, door: d.door, body: shapeOf(d.body()) } })
    } else if (data.do === 'board') {
      say({ is: 'board', parts: testboard(await start(data.engine)).map(({ solid, ...p }) => ({ ...p, others: [], made: build({ ...p, solid }) })) })
    } else if (data.do === 'build') {
      const made = build(parts[data.part])
      say({ is: 'built', part: data.part, made }, [made.shape.positions.buffer, made.shape.index.buffer, made.file.buffer])
    } else {
      const zip = zipSync(data.files, { level: 6 }) as Uint8Array<ArrayBuffer>
      say({ is: 'packed', zip }, [zip.buffer])
    }
  } catch (e) { say({ is: 'failed', why: String(e) }) }
}
