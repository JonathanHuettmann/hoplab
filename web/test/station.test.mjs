// SPDX-License-Identifier: GPL-3.0-or-later
// The windows of the ground station never overlap, and the settings files of other programs can be read.
import assert from 'node:assert/strict'
import { build } from 'vite'

const load = async file => { const r = await build({ logLevel: 'error', build: { write: false, ssr: file, rollupOptions: { output: { format: 'es' } } } }); return import('data:text/javascript;base64,' + Buffer.from(r.output[0].code).toString('base64')) }
const { settle, place, clean, READY, COLUMNS } = await load('src/station/layout.ts')
const hits = (a, b) => a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const sound = (l, what) => { for (const a of l) { assert(a.x >= 0 && a.y >= 0 && a.x + a.w <= COLUMNS, what + ': outside'); for (const b of l) assert(!hits(a, b), `${what}: ${a.id} and ${b.id} overlap`) } }
for (const r of READY) { sound(r.panes, r.id); assert.deepEqual(settle(r.panes), r.panes, r.id + ' has gaps') }

const two = [{ id: 'a', type: 'map', x: 0, y: 0, w: 4, h: 9 }, { id: 'b', type: 'events', x: 0, y: 9, w: 4, h: 5 }]
const down = settle(two.map(p => (p.id === 'a' ? { ...p, y: 12 } : p)), 'a')
assert.deepEqual(down.map(p => p.y), [5, 0], 'a window can be moved below its neighbour')
assert.deepEqual(settle(down.map(p => (p.id === 'a' ? { ...p, y: 0 } : p)), 'a').map(p => p.y), [0, 9], 'and back')

let seed = 7
const rnd = n => (seed = (seed * 16807) % 2147483647) % n
for (let k = 0; k < 500; k++) {
  let l = []
  for (let i = 0; i < 8; i++) l = place(l, { id: 'w' + i, type: ['curves', 'map', 'events', 'numbers'][rnd(4)], x: 0, y: 0, w: 1 + rnd(12), h: 1 + rnd(12) })
  sound(l, 'placed')
  const i = rnd(8), id = 'w' + i
  l = settle(l.map(p => (p.id === id ? { ...p, x: rnd(16) - 2, y: rnd(30) - 3, w: 1 + rnd(14) } : p)), id)
  sound(l, 'moved'); assert.deepEqual(settle(l), l, 'settling twice changes nothing')
}
assert.equal(clean({ id: 'x', panes: 'no' }), null)
assert.deepEqual(clean({ id: 'x', name: 'n', panes: [{ id: 'a', type: 'rocket-launch', x: 0, y: 0, w: 3, h: 3 }, { id: 'b', type: 'map', x: NaN, y: -5, w: 99, h: 0 }] }).panes, [{ id: 'b', type: 'map', x: 0, y: 0, w: 12, h: 5 }], 'only known windows, at sound places')

const { readParams } = await load('src/station/params.ts')
assert.deepEqual(readParams('# note\nBATT_CAPACITY,1500\r\nATC_ANG_RLL_P 4.5 # comment\n1 1 WPNAV_SPEED 500 9\nX=\nSERVO1_FUNCTION = 33\nBAD,abc\n'), { BATT_CAPACITY: 1500, ATC_ANG_RLL_P: 4.5, WPNAV_SPEED: 500, SERVO1_FUNCTION: 33 })
console.log('ground station: windows and settings files ok')

// Live numbers glide between two measurements, but never make one up
const { valueAt, lagOf } = await load('src/station/feed.ts')
const near = (a, b, what) => assert(Math.abs(a - b) < 1e-9, `${what}: ${a} instead of ${b}`)
const p = [[0, 10], [0.5, 20], [1, 10], [4, 50], [4.5, 60]]
near(valueAt(p, 0.25), 15, 'halfway'); near(valueAt(p, 0.75, 0.5), 15, 'with a lag'); near(valueAt(p, 0.25, 0, false), 10, 'counts stay')
near(valueAt(p, 3.9), 10, 'a gap is not bridged'); near(valueAt(p, 9), 60, 'the end'); near(valueAt(p, -1), 10, 'the start'); near(lagOf(p), 0.5, 'its longest pause, without gaps')
near(Math.abs(valueAt([[0, 3.1], [1, -3.1]], 0.5, 0, true, true)), Math.PI, 'a turn takes the short way')
console.log('ground station: live numbers glide')
