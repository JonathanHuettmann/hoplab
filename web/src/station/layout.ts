// SPDX-License-Identifier: GPL-3.0-or-later
// Where the windows of the ground station are. Everybody arranges their own, and can hand an arrangement to the team.
import type { Layout, Pane, Text } from '../api'

export const COLUMNS = 12
export const TYPES = ['numbers', 'curves', 'map', 'view', 'events', 'check', 'all', 'settings', 'calibrate', 'motors'] as const
export type PaneType = typeof TYPES[number]
export const LEAST: Record<PaneType, [w: number, h: number]> = { numbers: [2, 3], curves: [3, 4], map: [3, 5], view: [3, 5], events: [2, 4], check: [3, 5], all: [3, 5], settings: [4, 6], calibrate: [3, 5], motors: [3, 6] }
const isType = (t: string): t is PaneType => (TYPES as readonly string[]).includes(t)
const least = (p: Pane) => (isType(p.type) ? LEAST[p.type] : [2, 3])

const over = (a: Pane, b: Pane) => a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const inside = (p: Pane): Pane => {
  const [lw, lh] = least(p), n = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v) || 0))
  const w = n(p.w, lw, COLUMNS), h = n(p.h, lh, 40)
  return { ...p, w, h, x: n(p.x, 0, COLUMNS - w), y: n(p.y, 0, 400) }
}

/** Moves windows out of each other's way and closes gaps from below. `first` stays where it was put, as far as possible. */
export function settle(panes: Pane[], first = ''): Pane[] {
  const list = panes.map(inside), lead = list.find(p => p.id === first), out: Pane[] = []
  // Down first: whatever lies under the moved one makes room. Those it has passed by more than half stay above it
  const others = list.filter(p => p !== lead).sort((a, b) => a.y - b.y || a.x - b.x), passed = (p: Pane) => !!lead && p.y + p.h / 2 <= lead.y
  const order = lead ? [...others.filter(passed), lead, ...others.filter(p => !passed(p))] : others, put: Pane[] = []
  for (const p of order) { const q = { ...p }; for (let hit; (hit = put.find(o => over(o, q)));) q.y = hit.y + hit.h; put.push(q) }
  // Then up, as long as nothing is in the way
  for (const p of put.sort((a, b) => a.y - b.y || a.x - b.x)) { const q = { ...p }; while (q.y > 0 && !out.some(o => over(o, { ...q, y: q.y - 1 }))) q.y--; out.push(q) }
  return panes.map(p => out.find(q => q.id === p.id)!)
}

/** A place for a new window: the first gap, else below everything. */
export function place(panes: Pane[], p: Pane): Pane[] {
  const q = inside(p), end = Math.max(0, ...panes.map(o => o.y + o.h))
  for (let y = 0; y <= end; y++) for (let x = 0; x + q.w <= COLUMNS; x++) if (!panes.some(o => over(o, { ...q, x, y }))) return [...panes, { ...q, x, y }]
  return [...panes, { ...q, x: 0, y: end }]
}

/** Whatever comes from a file or from others: only what this version can show. */
export const clean = (l: unknown): Layout | null => {
  const o = l as Layout
  if (!o || typeof o.id !== 'string' || !Array.isArray(o.panes)) return null
  const seen = new Set<string>()
  const panes = o.panes.filter(p => p && typeof p.id === 'string' && typeof p.type === 'string' && isType(p.type) && !seen.has(p.id) && seen.add(p.id)).slice(0, 24)
    .map(p => ({ id: p.id, type: p.type, x: p.x, y: p.y, w: p.w, h: p.h, ...(Array.isArray(p.ids) && { ids: p.ids.filter(i => typeof i === 'string').slice(0, 12) }), ...(typeof p.span === 'number' && { span: p.span }) }))
  return { id: o.id, name: String(o.name ?? '').slice(0, 40), by: typeof o.by === 'string' ? o.by : undefined, panes: settle(panes) }
}

const P = (id: string, type: PaneType, x: number, y: number, w: number, h: number, ids?: string[], span?: number): Pane => ({ id, type, x, y, w, h, ...(ids && { ids }), ...(span !== undefined && { span }) })
/** Arrangements every project starts with. */
export const READY: { id: string; name: Text; panes: Pane[] }[] = [
  { id: 'overview', name: { de: 'Überblick', en: 'Overview' }, panes: [
    P('a', 'numbers', 0, 0, 3, 5, ['height', 'climb', 'volts', 'sats']), P('b', 'view', 3, 0, 5, 12), P('c', 'map', 8, 0, 4, 12), P('d', 'events', 0, 5, 3, 13),
    P('e', 'curves', 3, 12, 5, 6, ['height']), P('f', 'curves', 8, 12, 4, 6, ['climb', 'speed'])] },
  { id: 'control', name: { de: 'Flugregelung', en: 'Flight control' }, panes: [
    P('a', 'curves', 0, 0, 6, 6, ['roll', 'pitch']), P('b', 'curves', 6, 0, 6, 6, ['rollrate', 'pitchrate']), P('c', 'curves', 0, 6, 6, 6, ['motor1', 'motor2', 'motor3', 'motor4']),
    P('d', 'curves', 6, 6, 6, 6, ['errpos', 'errheight', 'errcompass']), P('e', 'curves', 0, 12, 6, 6, ['shake']), P('f', 'events', 6, 12, 6, 6)] },
  { id: 'power', name: { de: 'Antrieb und Akku', en: 'Drive and battery' }, panes: [
    P('a', 'numbers', 0, 0, 3, 12, ['volts', 'amps', 'used', 'left', 'supply', 'throttle']), P('b', 'curves', 3, 0, 9, 6, ['volts']), P('c', 'curves', 3, 6, 9, 6, ['amps']),
    P('d', 'curves', 0, 12, 6, 6, ['rpm1', 'rpm2', 'rpm3', 'rpm4']), P('e', 'curves', 6, 12, 6, 6, ['hot1', 'hot2', 'hot3', 'hot4'])] },
  { id: 'engine', name: { de: 'Triebwerk', en: 'Engine' }, panes: [
    P('a', 'numbers', 0, 0, 3, 12, ['thrust', 'tank', 'chamber', 'valve', 'nozzle']), P('b', 'curves', 3, 0, 9, 6, ['thrust']), P('c', 'curves', 3, 6, 9, 6, ['tank', 'chamber']), P('d', 'curves', 0, 12, 6, 6, ['valve']), P('e', 'curves', 6, 12, 6, 6, ['height'])] },
  { id: 'bench', name: { de: 'Einrichten', en: 'Set-up' }, panes: [P('a', 'check', 0, 0, 4, 15), P('b', 'calibrate', 4, 0, 4, 15), P('e', 'motors', 8, 0, 4, 15), P('c', 'events', 0, 15, 4, 14), P('d', 'settings', 4, 15, 8, 14)] },
  { id: 'values', name: { de: 'Alle Werte', en: 'All values' }, panes: [P('a', 'all', 0, 0, 5, 16), P('b', 'curves', 5, 0, 7, 8, ['height']), P('c', 'curves', 5, 8, 7, 8, ['climb'])] },
]
export const isReady = (id: string) => READY.some(r => r.id === id)
