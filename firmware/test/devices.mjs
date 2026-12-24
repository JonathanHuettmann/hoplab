// SPDX-License-Identifier: GPL-3.0-or-later
// Pretend sensors, written from the data sheets and not from the libraries, so that both sides check each other.
// Each entry: the device on the bus and the values HopLab should receive.

const crc = (h, l) => { let c = 0xff; for (const x of [h, l]) { c ^= x; for (let i = 0; i < 8; i++) c = c & 0x80 ? ((c << 1) ^ 0x31) & 0xff : (c << 1) & 0xff } return c }
const sensirion = words => words.flatMap(w => [w >> 8, w & 0xff, crc(w >> 8, w & 0xff)])
const s16 = v => { const x = Math.round(v) & 0xffff; return [x & 0xff, x >> 8] }  // low byte first
const b16 = v => s16(v).reverse()
const float = v => { const b = Buffer.alloc(4); b.writeFloatBE(v); return [b.readUInt16BE(0), b.readUInt16BE(2)] }

/** A chip with registers of one byte. mask removes a flag from the register number, for example "read on". */
export function chip(values, { mask = 0xff, write, read } = {}) {
  const r = new Uint8Array(256)
  for (const [at, v] of Object.entries(values)) r.set([v].flat(), +at)
  let p = 0, next = 0
  const d = { r,
    write(b) { p = next = b[0] & mask; if (b.length > 1) { r.set(b.slice(1), p); write?.(p, b.slice(1), r) } },
    read(i) { if (!i) p = next; const at = (p + i) & 0xff; next = at + 1; return read?.(at, r, i) ?? r[at] },  // goes on where the last one ended
  }
  return d
}
/** Registers of two bytes, high byte first. */
const wide = values => { let p = 0; const r = { ...values }; return { r, write(b) { p = b[0]; if (b.length === 3) r[p] = (r[p] ?? 0) & 0 | (b[1] << 8) | b[2] }, read: i => { const v = r[p] ?? 0; return i ? v & 0xff : v >> 8 } } }
/** Sensirion: answers = { command: words or function } */
const commands = (answers, bytes = 2) => { let out = []; return { seen: [], write(b) { const c = bytes === 1 ? b[0] : (b[0] << 8) | b[1]; this.seen.push(c); const a = answers[c]; const w = typeof a === 'function' ? a(b) : a; out = w ? sensirion(w) : [] }, refuse(b) { return bytes === 2 && b.length === 2 && !(((b[0] << 8) | b[1]) in answers) }, read: i => out[i] ?? 0xff } }

// Compensation as printed in the Bosch data sheets, with calibration of a typical chip
function bme280() {
  const T = [27504, 26435, -1000], P = [36477, -10685, 3024, 2855, 140, -7, 15500, -14600, 6000], H = [75, 370, 0, 313, 50, 30], adcT = 519888, adcP = 415148, adcH = 28000
  const v1 = (adcT / 16384 - T[0] / 1024) * T[1], v2 = (adcT / 131072 - T[0] / 8192) ** 2 * T[2], fine = v1 + v2
  let h = fine - 76800
  h = (adcH - (H[3] * 64 + (H[4] / 16384) * h)) * ((H[1] / 65536) * (1 + (H[5] / 67108864) * h * (1 + (H[2] / 67108864) * h)))
  h *= 1 - (H[0] * h) / 524288
  const c = chip({ 0xd0: 0x60, 0x88: [...T, ...P].flatMap(s16), 0xa1: H[0], 0xe1: [...s16(H[1]), H[2], H[3] >> 4, (H[3] & 15) | ((H[4] & 15) << 4), H[4] >> 4, H[5]], 0xf3: 0,
    0xf7: [adcP >> 12, (adcP >> 4) & 255, (adcP & 15) << 4, adcT >> 12, (adcT >> 4) & 255, (adcT & 15) << 4, adcH >> 8, adcH & 255] })
  // 25.08 degrees and 1006.53 hPa are the worked example in the data sheet of the BMP280
  return { i2c: { 0x77: c }, want: { temp: [25.08, .02], pressure: [1006.53, .02], humidity: [h, .1] } }
}

function bmp3() {  // BMP390, appendix 8 of the data sheet
  const n = { t1: 27212, t2: 18777, t3: -10, p1: -320, p2: -1840, p3: 35, p4: 0, p5: 25018, p6: 30560, p7: 3, p8: -6, p9: 16583, p10: 24, p11: -60 }
  const q = { t1: n.t1 * 256, t2: n.t2 / 2 ** 30, t3: n.t3 / 2 ** 48, p1: (n.p1 - 16384) / 2 ** 20, p2: (n.p2 - 16384) / 2 ** 29, p3: n.p3 / 2 ** 32, p4: n.p4 / 2 ** 37, p5: n.p5 * 8, p6: n.p6 / 64, p7: n.p7 / 256, p8: n.p8 / 32768, p9: n.p9 / 2 ** 48, p10: n.p10 / 2 ** 48, p11: n.p11 / 2 ** 65 }
  const ut = 8433664, up = 6980000
  const d = ut - q.t1, t = d * q.t2 + d * d * q.t3
  const o1 = q.p5 + q.p6 * t + q.p7 * t ** 2 + q.p8 * t ** 3, o2 = up * (q.p1 + q.p2 * t + q.p3 * t ** 2 + q.p4 * t ** 3), o3 = up ** 2 * (q.p9 + q.p10 * t) + up ** 3 * q.p11
  const le24 = v => [v & 255, (v >> 8) & 255, v >> 16]
  const cal = [...s16(n.t1), ...s16(n.t2), n.t3 & 255, ...s16(n.p1), ...s16(n.p2), n.p3, n.p4, ...s16(n.p5), ...s16(n.p6), n.p7, n.p8 & 255, ...s16(n.p9), n.p10, n.p11 & 255]
  let sum = 0xff
  for (const b of cal) { sum ^= b; for (let i = 0; i < 8; i++) sum = sum & 0x80 ? ((sum << 1) ^ 0x1d) & 0xff : (sum << 1) & 0xff }
  return { i2c: { 0x77: chip({ 0: 0x60, 3: 0x70, 0x30: sum ^ 0xff, 4: [...le24(up), ...le24(ut)], 0x31: cal },
    { write: (p, b, r) => { if (p === 0x7e) r[3] = 0x70; if (p === 0x1b) r[3] = 0x70 } }) }, want: { temp: [t, .02], pressure: [(o1 + o2 + o3) / 100, .05] } }
}

function dps310() {
  const c0 = 204, c1 = -262, c00 = 78592, c10 = -55192, c01 = -2596, c11 = 1220, c20 = -9688, c21 = 134, c30 = -1387
  const u = (v, n) => v & (2 ** n - 1), a = u(c0, 12), b = u(c1, 12), x = u(c00, 20), y = u(c10, 20)
  const coef = [a >> 4, ((a & 15) << 4) | (b >> 8), b & 255, x >> 12, (x >> 4) & 255, ((x & 15) << 4) | (y >> 16), (y >> 8) & 255, y & 255, ...[c01, c11, c20, c21, c30].flatMap(b16)]
  const rawT = 180000, rawP = -400000  // scale for 2 and 16 times oversampling: 1572864 and 253952
  const t = rawT / 1572864, p = rawP / 253952
  const be24 = v => [(v >> 16) & 255, (v >> 8) & 255, v & 255]
  return { i2c: { 0x77: chip({ 0: [...be24(rawP), ...be24(rawT)], 8: 0xf0, 0x0d: 0x10, 0x10: coef, 0x28: 0x80 }, { write: (at, v, r) => { if (at === 8) r[8] |= 0xf0 } }) },
    want: { temp: [c0 / 2 + c1 * t, .05], pressure: [(c00 + p * (c10 + p * (c20 + p * c30)) + t * c01 + t * p * (c11 + p * c21)) / 100, .05] } }
}

function ms8607() {
  const prom = [0, 46372, 43981, 29059, 27842, 31553, 28165, 0], raw = { 0x40: 6465444, 0x50: 8077636 }  // worked example of the data sheet: 20.00 degrees, 1100.02 hPa
  let rem = 0
  for (let i = 0; i < 16; i++) { rem ^= i & 1 ? prom[i >> 1] & 255 : prom[i >> 1] >> 8; for (let k = 0; k < 8; k++) rem = rem & 0x8000 ? ((rem << 1) ^ 0x3000) & 0xffff : (rem << 1) & 0xffff }
  prom[0] = ((rem >> 12) & 15) << 12
  let out = [], last = 0
  const pressure = { write(b) { const c = b[0]; if (c >= 0xa0 && c < 0xb0) out = b16(prom[(c - 0xa0) / 2]); else if (c === 0) out = [last >> 16, (last >> 8) & 255, last & 255]; else if (c >= 0x40 && c < 0x60) last = raw[c & 0xf0] }, read: i => out[i] }
  const hcrc = v => { let r = v; for (let i = 0; i < 16; i++) r = r & 0x8000 ? ((r << 1) ^ 0x3100) & 0xffff : (r << 1) & 0xffff; return r >> 8 }
  let h = [2]
  const humidity = { write(b) { if (b[0] === 0xf5 || b[0] === 0xe5) { const v = 0x7c80; h = [v >> 8, v & 255, hcrc(v)] } else h = [b[0] === 0xe7 ? 2 : 0xff] }, read: i => h[i] ?? 0xff }
  return { i2c: { 0x76: pressure, 0x40: humidity }, want: { temp: [20, .02], pressure: [1100.02, .02], humidity: [54.8, 1] } }
}

const motion = (addr, id, idReg, at, bytes, opt) => ({ [addr]: chip({ [idReg]: id, [at]: bytes }, opt) })
const nmea = body => { let s = 0; for (const c of body) s ^= c.charCodeAt(0); return `$${body}*${s.toString(16).toUpperCase().padStart(2, '0')}\r\n` }
const fix = nmea('GNGGA,120000.000,5230.0000,N,01324.0000,E,1,09,0.9,40.0,M,45.0,M,,') + nmea('GNRMC,120000.000,A,5230.0000,N,01324.0000,E,10.0,90.0,241226,,,A')

function scd4x() {
  let running = false
  return { i2c: { 0x62: commands({ 0x3f86: () => { running = false }, 0x3682: [1, 2, 3], 0x21b1: () => { running = true }, 0xe4b8: () => [running ? 0x8006 : 0x8000], 0xec05: [500, 0x6667, 0x5eb9] }) }, want: { co2: [500, 0], temp: [25, .02], humidity: [37, .02] } }  // data sheet example
}
function scd30() {
  return { i2c: { 0x61: commands({ 0xd100: [0x0342], 0x4600: null, 0x0010: null, 0x0202: [1], 0x0300: [...float(439.09), ...float(27.24), ...float(48.81)] }) }, want: { co2: [439, 0], temp: [27.24, .01], humidity: [48.81, .01] } }  // data sheet example
}

function icm20948() {
  let bank = 0, p = 0
  const r = [0, 1, 2, 3].map(() => new Uint8Array(256)), mag = new Uint8Array(64)
  mag.set([0x48, 0x09]); mag.set([1, ...s16(200), ...s16(-200), ...s16(100), 0, 0], 0x10)  // 0.15 uT per count: 45 uT
  r[0][0] = 0xea
  r[0].set([...b16(0), ...b16(0), ...b16(2048), ...b16(164), ...b16(0), ...b16(0), ...b16(0)], 0x2d)  // 1 g, 10 degrees/s at the ranges 16 g and 2000 degrees/s
  const slave = () => {
    for (const s of [0, 4]) {  // the chip reads its magnetometer by itself
      const [a, reg, ctrl, out] = [r[3][3 + s * (s ? 1 : 1)], r[3][4 + s], r[3][5 + s], r[3][6 + s]]
      if (!(ctrl & 0x80)) continue
      if (a & 0x80) for (let i = 0; i < (ctrl & 15); i++) r[0][0x3b + i] = mag[reg + i]; else mag[reg] = out
    }
    if (r[3][0x15] & 0x80 || r[3][0x13]) {
      const a = r[3][0x13], reg = r[3][0x14], ctrl = r[3][0x15]
      if (ctrl & 0x80) { if (a & 0x80) r[3][0x17] = mag[reg]; else mag[reg] = r[3][0x16]; r[3][0x15] &= 0x7f; r[0][0x17] |= 0x40 }
    }
  }
  return { i2c: { 0x69: { write(b) { p = b[0]; if (b.length > 1) { if (p === 0x7f) bank = (b[1] >> 4) & 3; else { r[bank].set(b.slice(1), p); if (bank === 0 && p === 6) r[0][6] &= 0x7f; if (bank === 3) slave() } } }, read(i) { if (bank === 0 && p === 0x2d && !i) slave(); return p + i === 0x7f ? bank << 4 : r[bank][p + i] } } },
    want: { accel: [1, .02], rate: [10, .2], field: [45, .5] } }
}

function as7341() {
  const lo = [100, 200, 300, 400, 90, 80], hi = [500, 600, 700, 800, 90, 80]  // F1-F4, clear, NIR and F5-F8, clear, NIR
  let second = false
  const c = chip({ 0x92: 0x24, 0x71: 0xff, 0xa3: 0x40 }, { read: (at, r) => at === 0xa3 ? 0x40 : at === 0x80 ? r[0x80] & ~0x10 : at >= 0x95 && at < 0xa1 ? s16((second ? hi : lo)[(at - 0x95) >> 1])[(at - 0x95) & 1] : undefined })
  const w = c.write.bind(c)
  c.write = b => { if (b[0] === 0x00 && b.length > 1) second = b[1] === 0 || b[1] !== 0x30; w(b) }  // the first switch setting begins with 0x30
  return { i2c: { 0x39: c }, want: { blue: [300, 0], green: [500, 0], red: [700, 0], nir: [80, 0] } }
}

function mlx90393() {
  let out = []
  const r = new Array(64).fill(0), s = 0x02
  return { i2c: { 0x0c: { write(b) { const c = b[0]; if ((c & 0xf0) === 0x40) out = [s, ...b16(300), ...b16(0), ...b16(400)]; else if ((c & 0xf0) === 0x50) out = [s, ...b16(r[b[1] >> 2])]; else if ((c & 0xf0) === 0x60) { r[b[3] >> 2] = (b[1] << 8) | b[2]; out = [s] } else out = [c === 0xf0 ? 4 : s] }, read: i => out[i] ?? 0xff } }, want: { field: [NaN, 0] } }
}

function vl53l0x() { return null }

const bh = { write() {}, read: i => b16(20000)[i] }
const tsl = chip({ 0x12: 0x50, 0x13: 1, 0x14: [...s16(20000), ...s16(5000)] }, { mask: 0x1f })
const weigh = { t: 0 }

export const devices = {
  sht4x: { i2c: { 0x44: commands({ 0xfd: [26214, 29360] }, 1) }, want: { temp: [25, .01], humidity: [50, .01] } },
  aht20: { i2c: { 0x38: { write() {}, read: i => [0x18, 0x80, 0x00, 0x06, 0x00, 0x00, 0][i] } }, want: { temp: [25, .01], humidity: [50, .01] } },
  bme280: bme280(), bmp3xx: bmp3(), dps310: dps310(), ms8607: ms8607(),
  bmp5xx: { i2c: { 0x47: chip({ 1: 0x50, 2: 0x32, 0x1d: [0, 0, 25, ...(v => [v & 255, (v >> 8) & 255, v >> 16])(101325 * 64)], 0x28: 2, 0x37: 0x70 }, { read: at => at === 0x27 ? 0x11 : undefined }) }, want: { temp: [25, .01], pressure: [1013.25, .01] } },
  tmp117: { i2c: { 0x48: (d => { const w = d.write.bind(d); d.write = b => { w(b); if (b[0] === 1 && b.length === 3) d.r[1] = (d.r[1] & ~2) | 0x2000 }; return d })(wide({ 0: 0x0c80, 1: 0x2220, 15: 0x0117 })) }, want: { temp: [25, .001] } },
  mcp9808: { i2c: { 0x18: wide({ 5: 0xc194, 6: 0x0054, 7: 0x0400 }) }, want: { temp: [25.25, .01] } },
  scd4x: scd4x(), scd30: scd30(),
  sgp40: { i2c: { 0x59: commands({ 0x260f: [30000] }) }, want: { voc: [100, 100] }, seconds: 55, slow: true },
  sgp41: { i2c: { 0x59: commands({ 0x2612: [30000], 0x2619: [30000, 15000] }) }, want: { voc: [100, 100], nox: [1, 1] }, seconds: 60, slow: true },
  ens160: { i2c: { 0x53: chip({ 0: [0x60, 0x01], 0x20: [0x02, 1, ...s16(120), ...s16(650)] }) }, want: { tvoc: [120, 0], eco2: [650, 0] } },
  pmsa003i: { i2c: { 0x12: (() => { const b = [0x42, 0x4d, 0, 28, ...[1, 2, 3, 5, 8, 14, 0, 0, 0, 0, 0, 0, 0x9700].flatMap(b16)], s = b.reduce((x, y) => x + y); b.push(s >> 8, s & 255); return { write() {}, read: i => b[i] } })() }, want: { pm1: [5, 0], pm25: [8, 0], pm10: [14, 0] } },
  adxl343: { i2c: motion(0x53, 0xe5, 0, 0x32, [...s16(0), ...s16(0), ...s16(256)]), want: { accel: [1, .03] } },
  adxl375: { i2c: motion(0x53, 0xe5, 0, 0x30, [0x80, 0, ...s16(0), ...s16(1000), ...s16(0)]), list: true, want: { accel: [49, 1] } },
  lis3dh: { i2c: motion(0x18, 0x33, 0x0f, 0x27, [0x0f, ...s16(0), ...s16(0), ...s16(83 * 16)], { mask: 0x7f }), want: { accel: [1, .04] } },
  h3lis331: { i2c: motion(0x18, 0x32, 0x0f, 0x27, [0x0f, ...s16(512 * 16), ...s16(0), ...s16(0)], { mask: 0x7f }), want: { accel: [100, 1.5] } },
  lsm6dsox: { i2c: { ...motion(0x6a, 0x6c, 0x0f, 0x20, [...s16(0), ...s16(1000), ...s16(0), ...s16(0), ...s16(0), ...s16(0), ...s16(2049)], { write: (at, v, r) => { if (at === 0x12) r[0x12] &= ~1 } }), ...motion(0x1c, 0x3d, 0x0f, 0x28, [...s16(3421), ...s16(0), ...s16(0)], { mask: 0x7f, write: (at, v, r) => { if (at === 0x21) r[0x21] &= ~4 } }) }, want: { accel: [1, .01], rate: [70, .5], field: [50, .2] } },
  lis3mdl: { i2c: motion(0x1c, 0x3d, 0x0f, 0x28, [...s16(0), ...s16(3421), ...s16(0)], { mask: 0x7f, write: (at, v, r) => { if (at === 0x21) r[0x21] &= ~4 } }), want: { field: [50, .2] } },
  mpu6050: { i2c: motion(0x68, 0x68, 0x75, 0x3b, [...b16(2048), ...b16(0), ...b16(0), ...b16(0), ...b16(0), ...b16(328), ...b16(0)], { write: (at, v, r) => { if (at === 0x6b) r[0x6b] &= 0x7f } }), want: { accel: [1, .01], rate: [20, .2] } },
  icm20948: icm20948(),
  bno055: { i2c: { 0x28: chip({ 0: 0xa0, 8: [...s16(0), ...s16(0), ...s16(981)], 0x14: [...s16(160), ...s16(0), ...s16(0)], 0x20: [Math.cos(Math.PI / 12), Math.sin(Math.PI / 12), 0, 0].flatMap(v => s16(v * 16384)) }) }, want: { tilt: [30, .2], accel: [1, .01], rate: [10, .1] }, seconds: 6 },
  mmc5603: { i2c: { 0x30: chip({ 0x39: 0x10, 0x18: 0xd0, 0: (v => [v >> 12, (v >> 4) & 255, 0x80, 0, 0x80, 0, (v & 15) << 4, 0, 0])(524288 + 8192) }) }, want: { field: [51.2, .1] } },  // 8192 counts of 0.00625 uT
  bh1750: { i2c: { 0x23: bh }, want: { lux: [20000 / 1.2 * 69 / 31, 2] } },
  tsl2591: { i2c: { 0x29: tsl }, want: { lux: [(20000 - 5000) * (1 - 5000 / 20000) / (100 / 408), 5] } },
  veml7700: { i2c: { 0x10: (() => { let p = 0; const r = [0, 0, 0, 0, 5000, 5100, 0, 0xc481]; return { write(b) { p = b[0]; if (b.length === 3) r[p] = b[1] | (b[2] << 8) }, read: i => s16(r[p])[i & 1] } })() }, want: { lux: [(x => (((6.0135e-13 * x - 9.3924e-9) * x + 8.1488e-5) * x + 1.0023) * x)(5000 * 2.1504), 60] } },
  ltr390: { i2c: { 0x53: chip({ 6: 0xb2, 7: 0x08, 0x0d: [s16(10000), 0].flat(), 0x10: [s16(1150), 0].flat() }, { read: at => at === 7 ? 0x08 : undefined, write: (at, v, r) => { if (at === 0) r[0] &= ~0x10 } }) }, want: { uvi: [2, .01], lux: [24000, 1] } },
  as7341: as7341(),
  amg8833: { i2c: { 0x69: chip({ 0x80: Array.from({ length: 64 }, (_, i) => s16(i === 20 ? 400 : 80)).flat() }) }, want: { hot: [100, .1], mean: [21.3, .1] } },
  ina260: { i2c: { 0x40: wide({ 1: 800, 2: 9600, 0xfe: 0x5449, 0xff: 0x2270 }) }, want: { voltage: [12, .001], current: [1000, .1] } },
  nau7802: { i2c: { 0x2a: (() => { const c = chip({ 0x1f: 0x0f }, { read: (at, r) => at === 0 ? r[0] | 0x28 : at === 2 ? r[2] & ~4 : at === 0x12 ? (weigh.v >> 16) & 255 : at === 0x13 ? (weigh.v >> 8) & 255 : at === 0x14 ? weigh.v & 255 : undefined }); return c })() }, load: true, tell: ['nau7802.scale=1000'], want: { force: [5, .001] } },
  hx711: { load: true, list: true, tell: ['hx711.scale=1000'], want: { force: [5, .001] } },
  max31855: { list: true, spi: ['thermo', () => [0x19, 0x00, 0x19, 0x00]], want: { hot: [400, .1] } },
  max31865: { list: true, spi: ['rtd', null], tell: ['max31865.wires=4'], want: { probe: [100, .3] } },
  pa1010d: { i2c: { 0x10: (() => { let s = fix + '\n'.repeat(400), k = 0; return { write() {}, read: () => s.charCodeAt(k++ % s.length) } })() }, want: { sats: [9, 0], speed: [5.14, .01] } },
  pa1616d: { list: true, gps: fix, want: { sats: [9, 0], speed: [5.14, .01] } },
}
devices.mlx90393 = mlx90393()
// Gain 1x, 16 bit: 0.150 uT per count in x and y, 0.242 in z, data sheet table 17
devices.mlx90393.want = { field: [Math.hypot(300 * .15, 400 * .242), .5] }

/** SPI devices for one test */
export function spi(id) {
  if (id === 'max31855') { let i = 0; return { thermo: { start: () => { i = 0 }, byte: () => [0x19, 0x00, 0x19, 0x00][i++] ?? 0 } } }
  if (id === 'max31865') {
    let i = 0, a = 0
    const raw = Math.round(138.51 / 430 * 32768) << 1, r = [0, raw >> 8, raw & 255, 255, 255, 0, 0, 0]  // PT100 at 100 degrees: 138.51 ohms (IEC 60751)
    return { rtd: { start: () => { i = 0 }, byte: v => { if (!i++) { a = v; return 0 } const at = (a & 7) + i - 2; if (a & 0x80) { r[at] = v; return 0 } return r[at] ?? 0 } }, wires: () => !(r[0] & 0x10) }
  }
  return {}
}
export { weigh }
