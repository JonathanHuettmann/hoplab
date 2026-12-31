// SPDX-License-Identifier: GPL-3.0-or-later
// The rocket for Build, Test flight and Ground station, made of every part of the building guide at its place. One source:
// what the guide builds in is drawn here too. Until the printed parts are computed, scene.ts shows a sketch.
import { QTPY } from './make/assembly'
import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Info, Project } from './api'
import { inside, type Guide } from './make/assembly'
import { placesOf, printedShape, shapeOf, solid } from './make/Model'
import { guideOf } from './make/plan'
import { order, useJob, type Design, type Made } from './make/workshop'
import { kitOf, partOf } from './project'
import { roleOf, type Colours } from './colours'
import { hasFlaps } from './make/wiring'

export type Exact = { key: string; guide: Guide; design: Design; made: (Made | undefined)[]; modules: { id: string; color: string }[]; carried?: { id: string }; fins: boolean }
/** One mesh per part of the tree and colour. shell: hides what is inside, becomes glass for a look into the rocket */
export type Piece = { part: string; colour: string; shell: boolean; clear: boolean; geometry: THREE.BufferGeometry }

/** Undefined while the parts are being computed, and for rockets without a building guide */
export function useExact(project?: Project, info?: Info): Exact | undefined {
  const job = useJob(), wanted = project && info && order(project, info)
  const ready = !!wanted && !wanted.rocket.hatch && job?.key === wanted.key && !!job.design && job.done === job.design.parts.length
  const key = ready ? JSON.stringify([wanted.key, project!.payload.map(p => [p.uid, p.module])]) : ''
  return useMemo(() => {
    if (!key) return
    const modules = project!.payload.flatMap(p => { const part = partOf(info!.parts, p); return part ? [{ p, part, name: part.name.en }] : [] })
    const { guide } = guideOf(project!, kitOf(info!.parts, project!.rocket), wanted!.rocket, wanted!.settings, job!.design!, modules)
    const stack = modules.filter(m => m.part.height > 0 && !m.part.model && m.part.category !== 'satellite').map(m => ({ id: 'm:' + m.p.uid, color: m.part.color })), carried = wanted!.rocket.carried
    return { key, guide, design: job!.design!, made: job!.made, fins: project!.rocket.fins || hasFlaps(project!.rocket),
      modules: stack.filter((_, i) => i !== carried), carried: carried === undefined ? undefined : stack[carried] }
  }, [key]) // eslint-disable-line
}

/** Part of the tree in Build. The first match counts */
const KINDS: [RegExp, string][] = [
  [/^(tube|coupler)/, 'body'], [/^nose/, 'body'], [/^battery-door/, 'body'],
  [/^(camera|window|mirror)/, 'cameras'],
  [/^(tail|fin|flap|hinge|push)/, 'fins'],
  [/^(arm|motor-plate|motor-wire|propeller|motor$)/, 'propellers'],
  [/^(motor-tube|motor-ring|shield)/, 'motor'],
  [/^(strut|damper|rod-|foot|rubber|leg)/, 'legs'],
  [/^(spring|piston|parachute)/, 'parachute'],
  [/^battery/, 'battery'],
  [/^(bay|module|sensor-carrier|sensor-boards|m3-rod|film|can$|payload|loose|spacer-(?!20$))/, 'bay'],
  [/^sensor/, 'electronics'],
  [/./, 'electronics'],
]
const SHELL = /^(tube|coupler|nose|bay$|battery-door|motor-tube)/
let last: { key: string; pieces: Piece[] } | undefined
/** In metres and in the axes of the 3D view: x to arm 1 (right), y up, -z to arm 3 (front) */
export function piecesOf(e: Exact, colours: Colours): Piece[] {
  const key = e.key + JSON.stringify(colours)
  if (last?.key === key) return last.pieces
  const { things } = e.guide, used = inside(e.guide)
  const heap = new Map<string, Omit<Piece, 'geometry'> & { list: THREE.BufferGeometry[] }>()
  const view = new THREE.Matrix4().makeScale(0.001, 0.001, 0.001).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
  for (const [id, only] of used) {
    if (id === 'propeller') continue // they turn, scene.ts draws them
    const t = things.get(id)!, [, tree] = KINDS.find(([r]) => r.test(id))!, kind = tree === 'fins' && !e.fins ? 'motor' : tree
    const shapes: { g: THREE.BufferGeometry; colour: string; part: string; clear: boolean }[] = []
    if (t.body || t.printed) {
      const g = t.body ? shapeOf(e.design.body) : printedShape(e.design, e.made, id)
      if (g) shapes.push({ g: toCreasedNormals(g, 0.6), colour: colours[roleOf(t.body ? 'tube-' : id)], part: kind, clear: false })
    } else (t.solids ?? []).forEach((s, i) => {
      const m = id === 'modules' ? e.modules[i >> 1] : undefined, g = solid(s), own = id === 'sensor-boards' && i >= QTPY ? e.carried?.id : undefined
      shapes.push({ g: g.index ? g.toNonIndexed() : g, colour: m && i % 2 ? m.color : s.colour, part: own ?? m?.id ?? kind, clear: ('clear' in s && !!s.clear) || id === 'window' || id === 'film' })
    })
    placesOf(e.design, t).forEach((p, i) => {
      if (only && !only.has(i)) return
      const x = new THREE.Vector3(...(p.x ?? [1, 0, 0])), z = new THREE.Vector3(...(p.z ?? [0, 0, 1])), at = view.clone().multiply(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z).setPosition(...p.at))
      for (const s of shapes) {
        const shell = SHELL.test(id), kin = [s.part, s.colour, shell, s.clear].join(), g = s.g.clone().applyMatrix4(at)
        for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal') g.deleteAttribute(n)
        const h = heap.get(kin) ?? { part: s.part, colour: s.colour, shell, clear: s.clear, list: [] }
        h.list.push(g); heap.set(kin, h)
      }
    })
  }
  const pieces = [...heap.values()].map(({ list, ...h }) => ({ ...h, geometry: mergeGeometries(list)! }))
  last = { key, pieces }
  return pieces
}
