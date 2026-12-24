// SPDX-License-Identifier: GPL-3.0-or-later
import type { Project } from './api'

// The example every new project starts with: film the way down, record everything, report a height.
export const example = (de: boolean): Project => ({
  name: de ? 'Erste Rakete' : 'First rocket',
  rocket: { motor: 'd9', count: 1, fins: true, assist: 1.3 },
  payload: [{ uid: 'm1', module: 'camera' }, { uid: 'm2', module: 'air' }],
  wiring: {
    nodes: [
      { id: 'n1', type: 'phase', phase: 'BOOST', x: 40, y: 40 },
      { id: 'n2', type: 'record', mode: 'start', x: 400, y: 0 },
      { id: 'n3', type: 'switch', output: 'm1.video', mode: 'on', x: 400, y: 130 },
      { id: 'n4', type: 'value', signal: 'height', op: '>', value: 20, x: 40, y: 270 },
      { id: 'n5', type: 'once', x: 400, y: 290 },
      { id: 'n6', type: 'message', text: de ? '20 m erreicht' : '20 m reached', x: 700, y: 270 },
      { id: 'n7', type: 'phase', phase: 'FALL', x: 40, y: 460 },
      { id: 'n8', type: 'switch', output: 'm1.shutter', mode: 'pulse', value: 0.5, x: 400, y: 440 },
    ],
    edges: [{ from: 'n1', to: 'n2' }, { from: 'n1', to: 'n3' }, { from: 'n4', to: 'n5' }, { from: 'n5', to: 'n6' }, { from: 'n7', to: 'n8' }],
  },
})

const KEY = 'hoplab-project'

/** Reads a project from storage or a file and rejects anything that does not look like one. */
export function parse(json: string): Project {
  const p = JSON.parse(json)
  const ok = p && typeof p.name === 'string' && p.rocket && typeof p.rocket.motor === 'string' && typeof p.rocket.count === 'number'
    && Array.isArray(p.payload) && Array.isArray(p.wiring?.nodes) && Array.isArray(p.wiring?.edges)
    && p.wiring.nodes.every((n: any) => typeof n.id === 'string' && typeof n.x === 'number' && typeof n.y === 'number')
  if (!ok) throw new Error('not a HopLab project')
  return p
}

export function load(de: boolean): Project {
  try { return parse(localStorage.getItem(KEY) ?? '') } catch { return example(de) }
}
export const store = (p: Project) => { try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* private mode */ } }

/** A free id such as m3 or n12. */
export function freeId(prefix: string, used: string[]) {
  let i = 1
  while (used.includes(prefix + i)) i++
  return prefix + i
}
