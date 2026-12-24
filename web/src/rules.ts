// SPDX-License-Identifier: GPL-3.0-or-later
// "At this flight event, switch that output": the simple rules a module shows in Build. They are ordinary blocks of the
// wiring, so Wire shows the same ones and there is only one truth.
import type { Block, Project } from './api'
import { freeId } from './project'

type Wiring = Project['wiring']
export type Rule = { id: string; from: string; phase: string; mode: string; value: number }

/** Rules of an output, and how many blocks switch it in a way too elaborate for a rule. */
export function rulesOf(w: Wiring, output: string): { rules: Rule[]; other: number } {
  const rules: Rule[] = []
  let other = 0
  for (const b of w.nodes) {
    if (b.type !== 'switch' || b.output !== output) continue
    const from = w.edges.filter(e => e.to === b.id), a = from.length === 1 ? w.nodes.find(n => n.id === from[0].from) : undefined
    if (a?.type === 'phase') rules.push({ id: b.id, from: a.id, phase: a.phase ?? '', mode: b.mode ?? 'on', value: b.value ?? 0.5 })
    else other++
  }
  return { rules, other }
}

/** Connects a block to the event, using a block of that event if there is one, and clears away what is no longer needed. */
function attach(w: Wiring, id: string, phase: string): Wiring {
  const before = w.edges.filter(e => e.to === id).map(e => e.from)
  let nodes = w.nodes, edges = w.edges.filter(e => e.to !== id)
  let event = nodes.find(n => n.type === 'phase' && n.phase === phase)
  if (!event) {
    const target = nodes.find(n => n.id === id)!
    event = { id: freeId('n', nodes.map(n => n.id)), type: 'phase', phase, x: 40, y: target.y }
    nodes = [...nodes, event]
  }
  edges = [...edges, { from: event.id, to: id }]
  return tidy({ nodes, edges }, before)
}
const tidy = (w: Wiring, ids: string[]): Wiring => ({ ...w, nodes: w.nodes.filter(n => !ids.includes(n.id) || n.type !== 'phase' || w.edges.some(e => e.from === n.id)) })

export function addRule(w: Wiring, output: string): Wiring {
  const y = w.nodes.length ? Math.max(...w.nodes.map(n => n.y)) + 170 : 40
  const block: Block = { id: freeId('n', w.nodes.map(n => n.id)), type: 'switch', output, mode: 'on', value: 0.5, x: 400, y }
  return attach({ ...w, nodes: [...w.nodes, block] }, block.id, 'BOOST')
}
export function changeRule(w: Wiring, r: Rule, p: Partial<Rule>): Wiring {
  const n = { ...r, ...p }
  const next = { ...w, nodes: w.nodes.map(b => (b.id === r.id ? { ...b, mode: n.mode, value: n.value } : b)) }
  return n.phase === r.phase ? next : attach(next, r.id, n.phase)
}
export function removeRule(w: Wiring, r: Rule): Wiring {
  return tidy({ nodes: w.nodes.filter(b => b.id !== r.id), edges: w.edges.filter(e => e.to !== r.id && e.from !== r.id) }, [r.from])
}
/** Takes a module out, with the simple rules that only make sense together with it. */
export function removeModule(p: Project, uid: string): Partial<Project> {
  const outputs = [...new Set(p.wiring.nodes.map(n => n.output ?? '').filter(o => o.startsWith(uid + '.')))]
  const wiring = outputs.reduce((w, o) => rulesOf(w, o).rules.reduce(removeRule, w), p.wiring)
  return { payload: p.payload.filter(m => m.uid !== uid), wiring }
}
