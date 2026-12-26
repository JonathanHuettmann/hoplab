// SPDX-License-Identifier: GPL-3.0-or-later
// What a blueprint can be built from. The list comes from the program (internal/wiring/catalog.go), so the page, the XML
// format and the reference for agents always say the same.
import type { Block, HopPart, Info, Project, RocketConfig, Route, Text } from '../api'
import { phaseName } from '../lang'
import { CAMERAS, moduleName, variant, withCameras } from '../project'

/** reads and own only for events: what the rule compares, and the same rule as a condition to change */
export type Origin = { from: string[]; rule: Text; reads?: string[]; own?: string }
export type Module = { id: string; name: Text; about: Text; group: 'flight' | 'sensor' | 'tool' | 'output' | 'payload' }
export type FieldDef = {
  id: 'event' | 'signal' | 'op' | 'value' | 'output' | 'mode' | 'text' | 'expr' | 'name' | 'count'; type: 'event' | 'signal' | 'output' | 'choice' | 'number' | 'formula' | 'condition' | 'text' | 'name'
  name: Text; unit?: string; min?: number; max?: number; default?: string | number; options?: { value: string; name: Text }[]; if?: string[]
}
export type Step = { type: string; module: string; kind: 'trigger' | 'logic' | 'action'; name: Text; about: Text; fields: FieldDef[]; old?: boolean }
export type Catalog = {
  modules: Module[]; functions: Step[]; values: { id: string; module: string; name: Text; unit: string; origin: Origin }[]
  math: { name: string; use: string; about: Text; example: string; gives: string }[]; recipes: { id: string; name: Text; about: Text; xml: Text }[]; sensors: { id: string; name: Text; where: Text }[]; events: Record<string, Record<string, Origin>>; order: string[]; format: string
}

let C: Catalog = { modules: [], functions: [], values: [], math: [], recipes: [], sensors: [], events: {}, order: [], format: '' }
export const setCatalog = (c: Catalog) => { C = c }
export const catalog = () => C

export const sensor = (id: string) => {
  const name = id.replace(/^payload:/, '') // a module in the payload bay
  return C.sensors.find(s => s.id === id) ?? { id, name: { de: name, en: name }, where: { de: 'Im Nutzlastfach', en: 'In the payload bay' } }
}
export const step = (type: string) => C.functions.find(f => f.type === type)
const kind = (c: RocketConfig) => (c.engine ? 'engine' : c.airframe === 'high' ? 'high' : '')
/** Which sensors a flight event comes from, and by which rule */
export const eventOrigin = (phase: string | undefined, c: RocketConfig): Origin | undefined => C.events[kind(c)]?.[phase ?? '']

type Say = (de: string | Text, en?: string) => string
/** A value steps can use: of the rocket, of a module in the payload bay, or a variable */
export type Val = { id: string; name: string; unit: string; module: string; origin?: Origin }
export type Out = { id: string; name: string; module: string }
export type Scope = { rocket: RocketConfig; values: Val[]; outputs: Out[]; modules: Module[]; vars: string[] }

/** Everything that can be used in a project right now. */
export function scope(project: Project, blocks: Block[], info: Info, L: Say): Scope {
  const values: Val[] = C.values.map(v => ({ id: v.id, name: L(v.name), unit: v.unit, module: v.module, origin: v.origin }))
  const outputs: Out[] = [], modules = [...C.modules], placed = withCameras(project)
  placed.forEach((p, i) => {
    const m = info.parts.find(x => x.id === p.module)
    if (!m || !m.signals.length && !m.outputs.length) return
    const name = p.uid === CAMERAS ? L('Kameras', 'Cameras') : moduleName(placed, i, m, L), both = { de: name, en: name }
    modules.push({ id: p.uid, name: both, about: { de: 'Im Nutzlastfach.', en: 'In the payload bay.' }, group: 'payload' })
    m.signals.filter(s => !p.signals?.[s.id]?.off).forEach(s => values.push({ id: p.uid + '.' + s.id, name: L(s.name), unit: s.unit, module: p.uid, origin: { from: ['payload:' + name], rule: measured(m) } }))
    m.outputs.forEach(o => outputs.push({ id: p.uid + '.' + o.id, name: L(o.name), module: p.uid }))
  })
  const vars = [...new Set(blocks.filter(b => step(b.type)?.fields.some(f => f.type === 'name') && b.name).map(b => b.name!))]
  vars.forEach(v => values.push({ id: 'var.' + v, name: v, unit: '', module: 'math' }))
  return { rocket: project.rocket, values, outputs, modules, vars }
}
const measured = (part: HopPart): Text => ({
  de: `Gemessen von ${part.name.de} im Nutzlastfach. In Testflügen ist der Wert erfunden.`, en: `Measured by ${part.name.en} in the payload bay. In test flights the value is made up.` })

export const COLORS: Record<string, string> = { flight: '#15191b', sensor: '#1f6fb2', payload: '#00806c', tool: '#566065', math: '#7a40ad', output: '#a35d00' }
export const colorOf = (m?: Module) => COLORS[m?.id === 'math' ? 'math' : m?.group ?? 'tool']

/** Module a step belongs to. Values and outputs decide it where the step does not. */
export function moduleOf(b: Block, s: Scope): Module | undefined {
  const f = step(b.type)
  const id = f?.module || (b.type === 'switch' ? s.outputs.find(o => o.id === b.output)?.module : s.values.find(v => v.id === b.signal)?.module)
  return s.modules.find(m => m.id === id)
}

/** Two short lines for the canvas: the module and what it does. */
export function describe(b: Block, s: Scope, L: Say, N: (v: number, d?: number) => string): { title: string; line: string; origin?: Origin } {
  const f = step(b.type), m = moduleOf(b, s), n = (v = 0) => N(v, Number.isInteger(v) ? 0 : v * 10 % 1 ? 2 : 1), gone = L('bitte wählen', 'please choose')
  if (!f) return { title: b.type, line: L('unbekannt', 'unknown') }
  const option = (id: string) => L(f.fields.find(x => x.id === id)?.options?.find(o => o.value === (b as Record<string, unknown>)[id])?.name ?? '')
  const v = s.values.find(x => x.id === b.signal), limit = v ? `${v.name} ${b.op === '<' ? L('unter', 'below') : L('über', 'above')} ${n(b.value)} ${v.unit}` : gone
  switch (b.type) {
    case 'phase': return { title: L(m?.name ?? f.name), line: L(phaseName(b.phase ?? '', variant(s.rocket))), origin: eventOrigin(b.phase, s.rocket) }
    case 'value': return { title: m ? L(m.name) : L(f.name), line: limit, origin: v?.origin }
    case 'if': return { title: L(f.name), line: limit }
    case 'switch': {
      const o = s.outputs.find(x => x.id === b.output)
      const how = b.mode === 'pulse' ? L(`kurz an, ${n(b.value)} s`, `on for ${n(b.value)} s`) : b.mode === 'level' ? '= ' + (b.expr ?? '') : option('mode')
      return { title: m ? L(m.name) : L(f.name), line: o ? `${o.name}: ${how}` : gone }
    }
    case 'when': return { title: L(f.name), line: sayCondition(b.expr ?? '', s, L, N) + (b.value ? L(`, ${n(b.value)} s lang`, ` for ${n(b.value)} s`) : '') }
    case 'timer': return { title: L(f.name), line: L(`alle ${n(b.value)} s`, `every ${n(b.value)} s`) }
    case 'limit': case 'delay': return { title: L(f.name), line: n(b.value) + ' s' }
    case 'repeat': return { title: L(f.name), line: L(`${b.count}-mal, alle ${n(b.value)} s`, `${b.count} times, every ${n(b.value)} s`) }
    case 'once': return { title: L(f.name), line: L('pro Flug', 'per flight') }
    case 'set': return { title: L(f.name), line: `${b.name} = ${b.expr ?? ''}` }
    case 'count': return { title: L(f.name), line: `${b.name} + 1` }
    case 'aggregate': return { title: L(f.name), line: `${b.name} = ${option('mode')}, ${n(b.value)} s` }
    case 'message': return { title: L(f.name), line: b.text || L('noch ohne Text', 'no text yet') }
    default: return { title: L(f.name), line: option('mode') }
  }
}

/** A new block with everything filled in. */
export function fresh(type: string, id: string, s: Scope, preset: Partial<Block> = {}): Block {
  const b: Record<string, unknown> = { id, type, x: 0, y: 0 }
  for (const f of step(type)?.fields ?? []) if (f.default !== undefined) b[f.id === 'event' ? 'phase' : f.id] = f.default
  if (type === 'value') b.signal = 'height'
  if (type === 'switch') b.output = s.outputs[0]?.id
  if (typeof b.name === 'string' && type !== 'set') { const base = b.name; for (let k = 2; s.vars.includes(b.name as string); k++) b.name = base + k }
  return { ...b, ...preset } as Block
}

// Filters are formulas. Simple ones can be edited as a list of comparisons.
export type Row = { value: string; op: string; than: string }
export const OPS = ['>', '<', '>=', '<=', '=', '!=']
const ROW = /^([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)?)\s*(<=|>=|!=|<|>|=)\s*(-?\d+(?:\.\d+)?)$/
export function readRows(text: string): { join: 'and' | 'or'; rows: Row[] } | null {
  if (!text.trim()) return { join: 'and', rows: [] }
  const join = / or /.test(text) ? 'or' : 'and', rows: Row[] = []
  for (const part of text.split(` ${join} `)) {
    const m = ROW.exec(part.trim())
    if (!m) return null
    rows.push({ value: m[1], op: m[2], than: m[3] })
  }
  return { join, rows }
}
export const writeRows = (join: string, rows: Row[]) => rows.map(r => `${r.value} ${r.op} ${r.than}`).join(` ${join} `)

export const routeId = (e: Route) => e.from + '>' + e.to

/** A formula in words where that is possible: "Height > 20 m and Tilt < 5 °" */
export function sayCondition(text: string, s: Scope, L: Say, N: (v: number, d?: number) => string): string {
  const simple = readRows(text)
  if (!simple || !simple.rows.length) return text
  return simple.rows.map(r => { const v = s.values.find(x => x.id === r.value), d = (r.than.split('.')[1] ?? '').length; return `${v?.name ?? r.value} ${{ '>=': '≥', '<=': '≤', '!=': '≠' }[r.op] ?? r.op} ${N(+r.than, d)}${v?.unit ? ' ' + v.unit : ''}` }).join(simple.join === 'or' ? L(' oder ', ' or ') : L(' und ', ' and '))
}
/** A recorded value for people */
export function sayValue(id: string | undefined, value: string, s: Scope, L: Say, N: (v: number, d?: number) => string): string {
  if (/^-?nan$/i.test(value)) return L('kein Wert', 'no value')
  const n = +value, unit = s.values.find(v => v.id === id)?.unit
  return value.trim() === '' || !Number.isFinite(n) ? value : N(n, Number.isInteger(n) ? 0 : Math.abs(n) < 10 ? 2 : 1) + (unit ? ' ' + unit : '')
}
