// SPDX-License-Identifier: GPL-3.0-or-later
// What a trial flight has written down, and how to walk through it: which run a trigger started, what each step got and
// returned, why a filter let it pass or not. Everything the page shows after a trial comes from this one record.
import type { Block, FlightResult, Route } from '../api'
import { readRows, routeId } from './catalog'

export type Seen = { id: string; value: string }
/** One step that ran, or one connection that was taken or not. Everything with the same run goes back to one trigger. */
export type Ran = { time: number; height: number; run: number; step?: string; value?: string; from?: string; to?: string; passed: boolean; seen?: Seen[] }
export type Moment = { time: number; height: number; speed: number; load: number; phase: string }
/** `live` while the rocket still flies: then more comes and there is no result yet. */
export type Trial = { result: FlightResult | null; ran: Ran[]; curve: Moment[]; cut?: boolean; live?: boolean }

/** How much of the record lies before a time. */
export const indexAt = (ran: Ran[], t: number) => { let a = 0, b = ran.length; while (a < b) { const m = (a + b) >> 1; if (ran[m].time <= t) a = m + 1; else b = m } return a }

export type View = {
  runs: Map<string, number> // step: how often
  last: Map<string, number> // step or connection: index of its last entry
  routes: Map<string, [passed: number, all: number]>
  now: number // index of the entry that just happened, -1 before the first
  path: Set<string> // steps and connections of the run it belongs to
}
/** The state of the blueprint after the first k entries. */
export function viewAt(ran: Ran[], k: number): View {
  const v: View = { runs: new Map(), last: new Map(), routes: new Map(), now: k - 1, path: new Set() }, run = ran[k - 1]?.run
  for (let i = 0; i < k; i++) {
    const r = ran[i], key = r.step ?? r.from + '>' + r.to
    if (r.step) v.runs.set(key, (v.runs.get(key) ?? 0) + 1)
    else { const [a, b] = v.routes.get(key) ?? [0, 0]; v.routes.set(key, [a + (r.passed ? 1 : 0), b + 1]) }
    v.last.set(key, i)
    if (r.run === run && r.passed) v.path.add(key)
  }
  return v
}

/** The step that led to this entry: the one before it in the same run. A trigger has none. */
export function causeOf(ran: Ran[], i: number): number {
  const e = ran[i], from = e.step === undefined ? e.from : undefined
  for (let j = i - 1; j >= 0; j--) {
    const r = ran[j]
    if (r.run !== e.run) continue
    if (from !== undefined) { if (r.step === from) return j } else if (r.to === e.step && r.passed) return causeOf(ran, j)
  }
  return -1
}

export type Run = { run: number; start: number; time: number; height: number; trigger: string; entries: number[] }
/** All runs in the order they began. */
export function runsOf(ran: Ran[]): Run[] {
  const at = new Map<number, Run>()
  ran.forEach((r, i) => {
    const x = at.get(r.run)
    if (x) x.entries.push(i); else at.set(r.run, { run: r.run, start: i, time: r.time, height: r.height, trigger: r.step ?? r.from ?? '', entries: [i] })
  })
  return [...at.values()]
}

export type Verdict = { value: string; op: string; than: string; actual: number; ok: boolean }
const TESTS: Record<string, (a: number, b: number) => boolean> = { '>': (a, b) => a > b, '<': (a, b) => a < b, '>=': (a, b) => a >= b, '<=': (a, b) => a <= b, '=': (a, b) => Math.abs(a - b) < 1e-6, '!=': (a, b) => Math.abs(a - b) >= 1e-6 }
/** Compares every condition of a simple filter with what was measured. Formulas that are more than a list give null. */
export function verdicts(filter: string | undefined, seen: Seen[] = []): Verdict[] | null {
  const simple = readRows(filter ?? '')
  if (!simple || !simple.rows.length) return null
  return simple.rows.map(r => { const actual = parseFloat(seen.find(s => s.id === r.value)?.value ?? 'nan'); return { ...r, actual, ok: !Number.isNaN(actual) && TESTS[r.op](actual, +r.than) } })
}

export type Flow = { id: string; steps: string[]; triggers: string[] }
/** The parts of a blueprint that are not connected, in the order of the flight. After a trial flight that is
 * the order in which they really started, before it a guess: the same as Flows in internal/wiring/blueprint.go. */
export function flowsOf(nodes: Block[], edges: Route[], order: string[], triggers: Set<string>, first?: Map<string, number>): Flow[] {
  const group = new Map(nodes.map((n, i) => [n.id, i]))
  for (let moved = true; moved;) {
    moved = false
    for (const e of edges) {
      const a = group.get(e.from), b = group.get(e.to)
      if (a !== undefined && b !== undefined && a !== b) { group.set(e.from, Math.min(a, b)); group.set(e.to, Math.min(a, b)); moved = true }
    }
  }
  const last = order.length, after = (e: string) => order.indexOf(e) + 0.5
  const guess = (n: Block) => {
    if (n.type === 'phase') return n.phase === 'EMERGENCY' ? last + 1 : order.includes(n.phase ?? '') ? order.indexOf(n.phase!) : last + 2
    if (n.type === 'timer') return after('BOOST')
    if (n.type === 'value' && n.signal === 'height') return after(n.op === '>' ? 'COAST' : 'FALL')
    return triggers.has(n.type) ? last : last + 2
  }
  const rank = (n: Block) => (first ? first.get(n.id) ?? 1e6 + guess(n) : guess(n))
  const flows = new Map<number, Flow & { rank: number }>()
  for (const n of nodes) {
    const k = group.get(n.id)!, f = flows.get(k) ?? { id: n.id, steps: [], triggers: [], rank: Infinity }
    f.steps.push(n.id); if (triggers.has(n.type)) f.triggers.push(n.id)
    f.rank = Math.min(f.rank, rank(n)); flows.set(k, f)
  }
  return [...flows.values()].sort((a, b) => a.rank - b.rank)
}

/** Values a formula mentions */
export const usedIn = (text: string, known: { id: string }[]) => { const words = new Set(text.match(/[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)?/g)); return known.filter(v => words.has(v.id)).map(v => v.id) }
export { routeId }
