// SPDX-License-Identifier: GPL-3.0-or-later
// The page explains where each flight event comes from. This compares the explanations with the flight programs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformWithOxc } from 'vite'

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), data = s => 'data:text/javascript,' + encodeURIComponent(s)
const js = async f => (await transformWithOxc(read(f), f)).code
const project = data(await js('src/project.ts'))
const { eventOrigin, SENSORS } = await import(data((await js('src/sources.ts')).replace(/from\s*["']\.\/project["']/, `from "${project}"`)))
const { eventsOf } = await import(project)
const lua = Object.fromEntries(['flight', 'high', 'hybrid'].map(f => [f, read(`../internal/onboard/${f}.lua`)]))

// What the texts say, in the words of the programs
const RULES = [
  ['flight', { motor: 'd9', count: 1 }, {
    BOOST: ['if t > 2.5 then enter("BOOST")', '2.5 s'], BOOST2: ['tilt < 20 and spin < 2 and h > 8 and sink < -5', '8 m'], COAST: ['calm > 10 or t > 4', '4 s'], FALL: ['if sink > 0 then enter("FALL")', 'below 0'],
    BRAKE: ['sink * sink / (2 * BRAKE:get())', 'just enough'], LAND: ['if h < 1.2 and sink < 1.2 then', '1.2 m/s'], DONE: ['if not arming:is_armed() then enter("DONE")', 'aborted'], EMERGENCY: ['tilt > 50 or spin > 5', '50°'] }],
  ['high', { motor: 'x', count: 1, airframe: 'high' }, {
    BOOST: ['if t > 1 then enter("BOOST")', '1 s'], COAST: ['calm > 5 and force < 0.3', '0.3 g'], RELEASE: ['"OPEN", 14)', '14 m/s'], UNFOLD: ['if t > 0.5 then share = WEIGHT:get(); enter("UNFOLD")', '0.5 s'], FALL: ['tilt < 25 and side < 6', 'steadily'],
    FLIP: ['"FLIP", 130)', '130 m'], BRAKE: ['if legs_at and open(8) then', 'legs'], LAND: ['h < 1.2 and sink < 1.2 or still > 2', '1.2 m/s'], DONE: ['if not arming:is_armed() then enter("DONE")', 'aborted'], EMERGENCY: ['"an arm stays shut"', 'arm or leg'] }],
  ['hybrid', { motor: 'x', count: 1, engine: 'hybrid-80n' }, {
    BOOST: ['if t > 1.5 then calm = 0; enter("BOOST")', '1.5 s'], COAST: ['h > 0.05 or push_now > 1.02 * mass * G', '5 cm'], FALL: ['if rest < 0.6 or t > 30 or abort', '0.6 m'], BRAKE: ['goal < SINK:get() then enter("BRAKE")', 'just enough'],
    LAND: ['if h < 1.5 and phase ~= "LAND"', '1.5 m'], DONE: ['valve(0); enter("DONE")', 'valve'], EMERGENCY: ['tilt > 45 or', '45°'] }],
]
for (const [file, rocket, rules] of RULES) {
  assert.deepEqual(Object.keys(rules).sort(), eventsOf(rocket).sort(), file + ': an event is not explained')
  for (const [event, [code, words]] of Object.entries(rules)) {
    const o = eventOrigin(event, rocket)
    assert.ok(lua[file].includes(code), `${file}.lua changed for ${event}: check the text in sources.ts, then this test`)
    assert.ok(o.rule.en.includes(words), `${event}: ${o.rule.en}`)
    assert.ok(o.rule.de && o.from.length && o.from.every(s => SENSORS[s]), event)
  }
}
console.log('sources ok')
