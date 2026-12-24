// SPDX-License-Identifier: GPL-3.0-or-later
// Runs the finished program file in an RP2040 emulator, with pretend sensors on its pins.
import fs from 'node:fs'
import { Simulator } from 'rp2040js'
import { bootromB1 } from './bootrom.mjs'

const BOARDS = {
  qtpy: { bus: 1, rocket: 1, gps: 0, load: [27, 26], thermo: 24, rtd: 25 },
  pico: { bus: 0, rocket: 0, gps: 1, load: [14, 15], thermo: 17, rtd: 20 },
}

export function board(file, kind, devices = {}) {
  const pins = BOARDS[kind], sim = new Simulator(), mcu = sim.rp2040, out = { text: '' }
  mcu.loadBootrom(bootromB1)
  mcu.logger = { debug() {}, warn() {}, info() {}, error(c, m) { out.error ??= `${c}: ${m}` } }
  const uf2 = fs.readFileSync(file)
  for (let i = 0; i < uf2.length; i += 512) {
    if (uf2.readUInt32LE(i) !== 0x0a324655) throw new Error('not a UF2 file')
    mcu.flash.set(uf2.subarray(i + 32, i + 32 + uf2.readUInt32LE(i + 16)), uf2.readUInt32LE(i + 12) - 0x10000000)
  }
  mcu.core.PC = 0x10000000
  mcu.uart[pins.rocket].onByte = b => { out.text += String.fromCharCode(b) }

  // I2C: address -> { write(bytes), read(count of bytes so far) }
  const on = devices.i2c ?? {}, bus = mcu.i2c[pins.bus]
  let dev = null, wrote = [], n = 0
  const flush = () => { if (dev && wrote.length) dev.write(wrote); wrote = [] }
  const later = (us, f) => sim.clock.createAlarm(f).schedule(us * 1000)
  bus.onStart = () => { flush(); bus.completeStart() }
  bus.onConnect = (address, mode) => {
    dev = on[address] ?? null
    n = 0
    // A device may refuse, for example while it is measuring
    const ok = !!dev && !(mode === 1 && dev.ready && !dev.ready(sim.clock.nanos / 1e6))
    if (!ok) dev = null
    bus.completeConnect(ok)
  }
  bus.onWriteByte = v => { wrote.push(v); bus.completeWrite(!dev.refuse?.(wrote)) }
  bus.onReadByte = () => { if (!n) flush(); later(20, () => bus.completeRead(dev ? dev.read(n++) & 0xff : 0xff)) }
  bus.onStop = () => { flush(); bus.completeStop() }

  // Is somebody there? The board asks that by hand, without its I2C hardware: address bits, then a look at SDA
  const sda = mcu.gpio[kind === 'pico' ? 4 : 22], scl = mcu.gpio[kind === 'pico' ? 5 : 23]
  sda.setInputValue(true); scl.setInputValue(true)
  let bits = -1, asked = 0
  sda.addListener(() => { if (scl.value !== 0) { bits = sda.value === 0 ? 0 : -1; asked = 0 } })
  scl.addListener(() => {
    if (bits < 0) return
    if (scl.value !== 0) { if (bits++ < 8) asked = (asked << 1) | (sda.value === 0 ? 0 : 1) }
    else if (bits === 8) sda.setInputValue(!on[asked >> 1])
    else if (bits > 8) { sda.setInputValue(true); bits = -1 }
  })

  // SPI: selected by a pin
  const select = [[pins.thermo, devices.thermo], [pins.rtd, devices.rtd]].filter(x => x[1])
  mcu.spi[0].onTransmit = v => {
    const s = select.find(([pin]) => mcu.gpio[pin].value === 0)
    mcu.spi[0].completeTransmit(s ? s[1].byte(v) : 0)
  }
  for (const [pin, d] of select) mcu.gpio[pin].addListener(v => v === 0 && d.start())

  if (devices.load) {  // HX711: data goes low when ready, then 24 bits with the clock
    const [data, clock] = pins.load
    let bit = 0
    mcu.gpio[data].setInputValue(false)
    mcu.gpio[clock].addListener(v => {
      if (v !== 1) return
      if (bit < 24) mcu.gpio[data].setInputValue(!!((devices.load() >> (23 - bit)) & 1))
      else { mcu.gpio[data].setInputValue(true); later(12000, () => { bit = 0; mcu.gpio[data].setInputValue(false) }); }
      bit++
    })
  }

  const feed = (uart, text) => { let i = 0; const go = () => { if (i < text.length) { uart.feedByte(text.charCodeAt(i++)); later(uart === mcu.uart[pins.gps] ? 1040 : 87, go) } }; go() }
  return {
    out, on,
    tell: line => feed(mcu.uart[pins.rocket], line + '\n'),
    gps: text => feed(mcu.uart[pins.gps], text),
    run(seconds) {
      const until = sim.clock.nanos + seconds * 1e9, core = mcu.core, clock = sim.clock
      while (clock.nanos < until) {
        if (core.waiting) clock.tick(Math.min(clock.nanosToNextAlarm || 1e6, 1e6))
        else for (let i = 0; i < 200; i++) { clock.tick(core.executeInstruction() * 5); if (core.waiting) break }
      }
      return out.text
    },
    ms: () => sim.clock.nanos / 1e6,
  }
}
