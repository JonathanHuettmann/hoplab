// SPDX-License-Identifier: GPL-3.0-or-later
// node run.mjs [sensor ...]   every sensor: is it found, are the values right?
import { spawn } from 'node:child_process'
import os from 'node:os'
import { board } from './emulator.mjs'
import { devices, spi, weigh } from './devices.mjs'

const file = b => new URL(`../sensor-board-${b}.uf2`, import.meta.url).pathname
const only = process.argv.slice(2).filter(a => !a.startsWith('-')), verbose = process.argv.includes('-v')
let bad = 0

function values(text) {
  const v = {}
  for (const m of text.matchAll(/^([a-z0-9_]+\.[a-z0-9]+)=(-?[\d.]+)\r?$/gm)) (v[m[1]] ??= []).push(+m[2])
  return v
}

// Several sensors together
const scenes = {
  // A full payload bay with a list from the rocket, then one sensor loses contact and comes back
  bay(check) {
    const i2c = Object.assign({}, ...['sht4x', 'bmp3xx', 'adxl375', 'lsm6dsox', 'ina260'].map(d => devices[d].i2c))
    const b = board(file('qtpy'), 'qtpy', { i2c })
    b.run(1.5)
    check('without a list the ADXL375 looks like an ADXL343', values(b.out.text)['adxl343.accel'])
    b.tell('sensors=sht4x,bmp3xx,adxl375,lsm6dsox,ina260'); b.run(.3)
    b.tell('ina260.interval=1'); b.run(1.5); b.out.text = ''; b.run(3)
    const v = values(b.out.text)
    for (const d of ['sht4x', 'bmp3xx', 'adxl375', 'lsm6dsox', 'ina260']) for (const [k, [want, tol]] of Object.entries(devices[d].want)) check(`${d}.${k}`, Math.abs(v[`${d}.${k}`]?.at(-1) - want) <= tol)
    check(`rates: 15 of sht4x, 30 of adxl375, 3 of ina260, got ${v['sht4x.temp']?.length} ${v['adxl375.accel']?.length} ${v['ina260.voltage']?.length}`,
      Math.abs(v['sht4x.temp']?.length - 15) <= 2 && Math.abs(v['adxl375.accel']?.length - 30) <= 3 && Math.abs(v['ina260.voltage']?.length - 3) <= 1)
    const gone = b.on[0x44]; delete b.on[0x44]; b.out.text = ''; b.run(3)
    check('says that a sensor is lost', b.out.text.includes('# lost sht4x at 0x44'))
    check('the others go on', values(b.out.text)['bmp3xx.temp']?.length > 10)
    b.on[0x44] = gone; b.out.text = ''; b.run(5)
    check('finds it again', values(b.out.text)['sht4x.temp']?.length > 3)
    return b
  },
  // Two of the same kind, other board
  pico(check) {
    const b = board(file('pico'), 'pico', { i2c: { ...devices.sht4x.i2c, 0x45: devices.sht4x.i2c[0x44], ...devices.mpu6050.i2c } })
    b.run(2); b.tell('?'); b.run(.5)
    const v = values(b.out.text)
    check('first', v['sht4x.temp']?.at(-1) === 25); check('second', v['sht4x_2.temp']?.at(-1) === 25); check('mpu6050', v['mpu6050.accel']?.at(-1) === 1)
    check('list', /# HopLab sensor board \d+, Raspberry Pi Pico/.test(b.out.text))
    return b
  },
}

if (!only.length) {  // all of them: one process for each, as many at a time as there are processors
  const todo = [...Object.keys(devices), ...Object.keys(scenes)].sort((a, b) => !!devices[b]?.slow - !!devices[a]?.slow)
  await Promise.all(Array.from({ length: os.availableParallelism() }, async () => {
    for (let id; (id = todo.shift());) {
      await new Promise(done => spawn(process.execPath, [new URL(import.meta.url).pathname, id], { stdio: 'inherit' }).on('exit', code => { if (code) bad++; done() }))
    }
  }))
  console.log(bad ? `${bad} failed` : `all ${Object.keys(devices).length + Object.keys(scenes).length} fine`)
  process.exit(bad ? 1 : 0)
}

for (const id of only) {
  if (scenes[id]) {
    const failed = []
    const b = scenes[id]((what, ok) => { if (!ok) failed.push(what) })
    if (failed.length) { bad++; console.log(b.out.text.split('\n').slice(-30).map(l => '       ' + l.trim()).join('\n')) }
    console.log(`${failed.length ? 'FAIL' : 'ok  '} ${id.padEnd(10)} ${failed.join('; ')}`)
    continue
  }
  const d = devices[id]
  const t = Date.now()
  weigh.v = 100000
  const b = board(file('qtpy'), 'qtpy', { i2c: { ...d.i2c }, ...spi(id), ...(d.load && !d.i2c && { load: () => weigh.v }) })
  b.run(.4)
  if (d.list) b.tell('sensors=' + id)
  for (const l of d.tell ?? []) { b.run(.1); b.tell(l) }
  if (d.gps) { b.run(.3); b.gps(d.gps) }
  if (d.load) { b.run(4); weigh.v = 105000; b.run(.3); b.out.text = '' }
  b.run(d.seconds ?? 3)
  const got = values(b.out.text), wrong = []
  for (const [k, [want, tol]] of Object.entries(d.want)) {
    const v = got[`${id}.${k}`]?.at(-1)
    if (v === undefined || !(Math.abs(v - want) <= tol + 1e-6)) wrong.push(`${k}: ${v}, should be ${+want.toFixed(3)}`)
  }
  // A new list from the rocket makes the board let go of its sensors and start them again
  b.out.text = ''
  b.tell(`sensors=${id},another`); b.run(d.load ? 4 : (d.seconds && !d.slow) || 3.5)
  if (d.gps) { b.gps(d.gps); b.run(1) }
  const again = values(b.out.text)
  if (!b.out.text.includes('# ' + id) || (!d.slow && Object.keys(d.want).some(k => !again[`${id}.${k}`]))) wrong.push('does not start again')
  if (wrong.length) bad++
  console.log(`${wrong.length ? 'FAIL' : 'ok  '} ${id.padEnd(10)} ${wrong.join('; ') || Object.entries(got).map(([k, v]) => k.split('.')[1] + ' ' + v.at(-1)).join(', ')}  (${((Date.now() - t) / 1000).toFixed(0)} s)`)
  if (wrong.length || verbose) console.log(b.out.text.split('\n').slice(0, verbose ? 40 : 8).map(l => '       ' + l.trim()).join('\n'), b.out.error ?? '')
}
process.exit(bad ? 1 : 0)
