// Walks through the record of a trial flight: what started what, and why a filter held something back.
import assert from 'node:assert/strict'
import { build } from 'vite'
const out = await build({ logLevel: 'silent', configFile: false, define: { 'process.env.NODE_ENV': '"production"' }, build: { write: false, lib: { entry: new URL('../src/wire/replay.ts', import.meta.url).pathname, formats: ['es'] } } })
const R = await import('data:text/javascript,' + encodeURIComponent(out[0].output[0].code))
const step = (time, run, step, value) => ({ time, height: 0, run, step, passed: true, ...(value !== undefined ? { value } : {}) }), route = (time, run, from, to, passed = true, seen) => ({ time, height: 0, run, from, to, passed, seen })
const ran = [step(0, 1, 'a'), route(0, 1, 'a', 'w'), step(2, 2, 'b'), route(2, 2, 'b', 'c', false, [{ id: 'height', value: '12.5' }]), step(5, 1, 'w'), route(5, 1, 'w', 'c'), step(5, 1, 'c', '7')]
assert.equal(R.indexAt(ran, 2), 4); assert.equal(R.indexAt(ran, -1), 0)
assert.equal(R.causeOf(ran, 6), 4); assert.equal(R.causeOf(ran, 4), 0); assert.equal(R.causeOf(ran, 3), 2); assert.equal(R.causeOf(ran, 0), -1)
const runs = R.runsOf(ran); assert.deepEqual(runs.map(r => [r.trigger, r.entries.length]), [['a', 5], ['b', 2]]) // the delayed steps still belong to the first run
const v = R.viewAt(ran, 7); assert.deepEqual([v.routes.get('b>c'), v.routes.get('w>c'), v.runs.get('c'), [...v.path]], [[0, 1], [1, 1], 1, ['a', 'a>w', 'w', 'w>c', 'c']])
assert.deepEqual(R.viewAt(ran, 0).path.size, 0)
assert.deepEqual(R.verdicts('height > 10 and height < 12', ran[3].seen).map(x => x.ok), [true, false])
assert.equal(R.verdicts('height > 10', []).at(0).ok, false); assert.equal(R.verdicts('abs(height) > 10', []), null)
const n = (id, type, more) => ({ id, type, x: 0, y: 0, ...more }), order = ['BOOST', 'COAST', 'FALL', 'DONE', 'EMERGENCY'], first = new Set(['phase', 'timer', 'value', 'when'])
const nodes = [n('e', 'phase', { phase: 'EMERGENCY' }), n('d', 'phase', { phase: 'DONE' }), n('x', 'message'), n('h', 'value', { signal: 'height', op: '>' }), n('t', 'timer'), n('b', 'phase', { phase: 'BOOST' }), n('o', 'message')], edges = [{ from: 'b', to: 'x' }]
assert.deepEqual(R.flowsOf(nodes, edges, order, first).map(f => f.id), ['x', 't', 'h', 'd', 'e', 'o'])
assert.deepEqual(R.flowsOf(nodes, edges, order, first, new Map([['h', 0], ['b', 3]])).map(f => f.id).slice(0, 2), ['h', 'x'])
console.log('replay ok')
