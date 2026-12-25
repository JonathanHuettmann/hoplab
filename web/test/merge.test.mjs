// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformWithOxc } from 'vite'

const { code } = await transformWithOxc(readFileSync(new URL('../src/merge.ts', import.meta.url), 'utf8'), 'merge.ts')
const { merge } = await import('data:text/javascript,' + encodeURIComponent(code))

const base = { name: 'A', rocket: { motor: 'd9', count: 1, legs: 'x' }, payload: [{ uid: 'm1', module: 'camera' }, { uid: 'm2', module: 'air' }], wiring: { nodes: [{ id: 'n1', x: 1, y: 1 }, { id: 'n2', x: 2, y: 2 }], edges: [{ from: 'n1', to: 'n2' }] } }
const change = f => { const c = structuredClone(base); f(c); return c }
const both = (f, g) => merge(base, change(f), change(g))

assert.deepEqual(both(() => {}, p => { p.name = 'B' }).name, 'B')
assert.deepEqual(both(p => { p.name = 'B' }, () => {}).name, 'B')
// Different fields: both stay. The same field: the own one wins
assert.deepEqual(both(p => { p.rocket.motor = 'e20' }, p => { p.rocket.count = 2; delete p.rocket.legs }).rocket, { motor: 'e20', count: 2 })
assert.equal(both(p => { p.rocket.motor = 'e20' }, p => { p.rocket.motor = 'c6' }).rocket.motor, 'c6')
// Lists: new, changed and removed items of both
const r = both(p => { p.payload.push({ uid: 'm3', module: 'gps' }); p.wiring.nodes[0].x = 9 }, p => { p.payload = p.payload.slice(1); p.payload.push({ uid: 'm4', module: 'light' }); p.wiring.nodes[1].y = 7 })
assert.deepEqual(r.payload.map(m => m.uid), ['m2', 'm3', 'm4'])
assert.deepEqual(r.wiring.nodes, [{ id: 'n1', x: 9, y: 1 }, { id: 'n2', x: 2, y: 7 }])
// Both add a module with the same id: nothing appears twice
assert.equal(both(p => { p.payload.push({ uid: 'm3', module: 'gps' }) }, p => { p.payload.push({ uid: 'm3', module: 'light' }) }).payload.length, 3)
// Changing the order survives a new item of somebody else
assert.deepEqual(both(p => { p.payload.push({ uid: 'm3', module: 'gps' }) }, p => { p.payload.reverse() }).payload.map(m => m.uid), ['m2', 'm1', 'm3'])
// Removing beats changing, also for connections
assert.deepEqual(both(p => { p.wiring.edges = [] }, p => { p.payload[0].name = 'Eye' }).wiring.edges, [])
console.log('merge: ok')
