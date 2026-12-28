// SPDX-License-Identifier: GPL-3.0-or-later
// Close-ups for the building guide: the real boards to scale, with every pad where it is, and only the ones of this step in colour.
// Positions were read in December 2026 from the makers' plans and photos: manual of the OddityRC H743 (V1.0) by Rotorama, GEPRC, HGLRC,
// Seeed Studio, Adafruit. Drawn by us, in mm, y points up. Boards of other revisions may differ, the print on the board decides.
import type { Text } from '../api'
import { COLOURS, devices, german, plugPins, type Colour, type Payload, type Wire } from './wiring'

const T = (en: string, de: string): Text => ({ en, de })
type L = (t: Text) => string
/** What a step of the guide shows instead of the 3D picture */
export type Figure = { show: 'solder' | 'motors' | 'power' | 'overview' | 'cross' | 'plug' | 'chain' } | { show: 'device'; id: string }
type Pad = { id: string; name: string; x: number; y: number }

/** Top of the flight controller, USB socket up. Pads that exist more than once have a letter: 5V.a */
const px = (x: number, y: number) => ({ x: (x - 790) / 41.64, y: (790 - y) / 41.64 }), ROWS = [323, 418, 511, 605, 698, 790, 884, 976, 1070, 1163, 1255]
const column = (x: number, names: string) => names.split(' ').flatMap((n, i): Pad[] => n === '_' ? [] : [{ id: n, name: n.split('.')[0], ...px(x, ROWS[i]) }])
export const TOP: Pad[] = [
  ...column(98, 'G.b 5V.c G.c CL1 DA1 VTX 12V.a G.d RX8.b TX8 G.e'), ...column(215, '5V.b RX6 TX1 RX1 TX2 RX2 RX4 TX4 CL CH 5V.d'), ...column(332, 'TX6 _ _ _ 12V.b G.f _ _ _ S11 S12'),
  ...column(1480, 'S8 S7 5V.g G.i Vbat VB2 G.j S1 S2 S3 S4'), ...column(1363, 'S9 C1 C2 Cts7 Rts7 TX7 RX7 S6 S5 Curr RX8'), ...column(1247, 'S10 _ _ _ TX3 RX3 AirS _ _ CU2 _'),
  ...([['G.a', 327, 68], ['5V.a', 327, 183], ['G.h', 855, 60], ['PIN2', 940, 60], ['5V.f', 1022, 60], ['PIN1', 855, 152], ['G.g', 518, 1312], ['12V.c', 603, 1312], ['5V.e', 688, 1312]] as const).map(([id, x, y]): Pad => ({ id, name: id.split('.')[0], ...px(x, y) })),
]
/** Underside, seen from below, USB socket down */
const ux = (x: number, y: number) => ({ x: (x - 845) / 44.26, y: (855 - y) / 44.26 })
export const UNDER: Pad[] = ([['LED', 912, 1512], ['G.u', 912, 1620], ['5V.u', 1000, 1620], ['Buz-', 553, 1620], ['5V.v', 655, 1620], ['G.v', 765, 1620], ['D+', 603, 1490], ['D-', 715, 1490], ['CL2', 1450, 853], ['DA2', 1450, 950], ['RSSI', 1327, 853]] as const).map(([id, x, y]) => ({ id, name: id.split('.')[0], ...ux(x, y) }))

/** Which of the many pads for 5 V and ground each device takes: the ones closest to its data lines, never beside each other's.
 *  Everything behind the loose plug shares one pair, the one of the GPS: the plug has 5 V and ground only once */
const POWER: Record<string, [string, string]> = { gps: ['5V.c', 'G.c'], receiver: ['5V.b', 'G.b'], esp32: ['5V.a', 'G.a'], range: ['5V.d', 'G.d'], servo: ['5V.f', 'G.h'], 'flap-servos': ['5V.e', 'G.g'] }
export function padOf(device: string, w: Wire): string {
  const p = POWER[device] ?? POWER.gps
  return w.pad === '5V' ? p[0] : w.pad === 'G' ? p[1] : w.pad
}

const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const INK = '#15191b', SOFT = '#566065', PALE = '#4a5256', HOT = '#b3140f'
class Sheet {
  private o: string[] = []
  constructor(private width: number, private height: number) {}
  add(...t: string[]) { this.o.push(...t); return this }
  text(x: number, y: number, t: string, a: { size?: number; bold?: boolean; end?: boolean; mid?: boolean; fill?: string } = {}) { return this.add(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${a.size ?? 14}"${a.bold ? ' font-weight="700"' : ''}${a.end ? ' text-anchor="end"' : a.mid ? ' text-anchor="middle"' : ''} fill="${a.fill ?? INK}">${esc(t)}</text>`) }
  /** Lines of text, broken by hand */
  lines(x: number, y: number, t: string[], a: Parameters<Sheet['text']>[3] = {}) { t.forEach((l, i) => this.text(x, y + i * 19, l, a)); return this }
  rect(x: number, y: number, w: number, h: number, fill: string, more = '') { return this.add(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}" ${more}/>`) }
  svg() { return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.width} ${this.height}" font-family="Archivo Variable, Archivo, Helvetica, Arial, sans-serif"><rect width="${this.width}" height="${this.height}" fill="#fff"/>${this.o.join('')}</svg>` }
}
/** A wire with a white edge, so that crossings stay readable */
const wire = (s: Sheet, x0: number, y0: number, x1: number, y1: number, c: string, w = 4) => { const m = (x0 + x1) / 2, d = `M${x0.toFixed(1)} ${y0.toFixed(1)}C${m.toFixed(1)} ${y0.toFixed(1)} ${m.toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`; s.add(`<path d="${d}" stroke="#fff" stroke-width="${w + 3}" fill="none"/><path d="${d}" stroke="${c}" stroke-width="${w}" fill="none"/>`) }
/** Name beside a pad in use */
const tag = (s: Sheet, x: number, y: number, t: string, c: string, end = false) => { const w = t.length * 9 + 10; s.rect(end ? x - w : x, y - 11, w, 22, c); s.text((end ? x - w : x) + w / 2, y + 5, t, { size: 14, bold: true, mid: true, fill: '#fff' }) }

type Lit = Map<string, string> // pad: colour
function flightController(s: Sheet, cx: number, cy: number, k: number, lit: Lit, under = false) {
  const at = (p: { x: number; y: number }) => [cx + p.x * k, cy - p.y * k] as const
  s.rect(cx - 18.7 * k, cy - 18.5 * k, 37.4 * k, 37 * k, '#20262a', `rx="${2 * k}"`)
  for (const a of [-1, 1]) for (const b of [-1, 1]) s.add(`<circle cx="${cx + a * 15.25 * k}" cy="${cy + b * 15.25 * k}" r="${2.5 * k}" fill="#fff" stroke="#b9c4c9" stroke-width="${0.9 * k}"/>`)
  if (under) {
    s.rect(cx - 8.6 * k, cy + 18.3 * k, 8.8 * k, 1.6 * k, '#aeb4b8').rect(cx - 9.4 * k, cy + 1.4 * k, 11.6 * k, 5.6 * k, '#aeb4b8').text(cx - 3.6 * k, cy + 4.6 * k, 'microSD', { size: 1.15 * k, mid: true, bold: true })
    s.rect(cx + 13 * k, cy - 11.8 * k, 4.4 * k, 10.2 * k, '#e8e4d6').text(cx + 12.2 * k, cy - 5.6 * k, '8 pin', { size: 1.1 * k, end: true, fill: '#dfe6e9' })
    for (const y of [-11.8, -2.2, 5.4]) s.rect(cx - 17.4 * k, cy + y * k, 4.4 * k, (y < -5 ? 8.2 : 6.3) * k, '#e8e4d6')
  } else {
    s.rect(cx - 9 * k, cy - 20 * k, 9.4 * k, 7.6 * k, '#c3c9cc').text(cx - 4.3 * k, cy - 15.4 * k, 'USB', { size: 1.4 * k, bold: true, mid: true })
    s.rect(cx - 6.9 * k, cy - 6.7 * k, 13.8 * k, 13.5 * k, '#31383d').text(cx, cy - 8.6 * k, 'H743', { size: 1.7 * k, bold: true, mid: true, fill: '#dfe6e9' }).text(cx, cy + 0.6 * k, 'STM32', { size: 1.3 * k, mid: true, fill: '#8d989d' })
  }
  for (const p of under ? UNDER : TOP) {
    const [x, y] = at(p), c = lit.get(p.id)
    s.rect(x - k * 0.95, y - k * 0.78, k * 1.9, k * 1.56, c ?? '#8c7a45', `rx="${0.35 * k}"${c ? ' stroke="#fff" stroke-width="2"' : ''}`)
  }
  return at
}
/** Names of the pads, after the wires so that nothing covers them */
function label(s: Sheet, at: (p: Pad) => readonly [number, number], k: number, pads: Pad[], lit: Lit) {
  for (const p of pads) {
    const [x, y] = at(p), c = lit.get(p.id)
    if (c) s.rect(x - k * 1.12, y - k * 0.9, k * 2.24, k * 1.8, c, `rx="${0.35 * k}" stroke="#fff" stroke-width="2"`)
    s.text(x, y + (c ? 0.36 : 0.3) * k, p.name, { size: c ? Math.min(1.02 * k, (3 * k) / p.name.length) : Math.min(0.85 * k, (2.6 * k) / p.name.length), bold: !!c, mid: true, fill: c ? '#fff' : '#1b1b14' })
  }
}

const names = (n: string, x: number, from: number, step: number, down = true): Pad[] => n.split(' ').map((name, i) => ({ id: name, name, x: down ? x : from + i * step, y: down ? from - i * step : x }))
/** The other boards: size, pins, and what helps to tell which way round they lie */
const DEVICES: Record<string, { w: number; h: number; pins: Pad[]; colour: string; marks: { x: number; y: number; w: number; h: number; name?: string; colour?: string }[]; view: Text }> = {
  gps: { w: 21, h: 21, colour: '#20262a', pins: names('C D R T V G', -9.6, -1.1, 2.06, false), view: T('side with the plug, antenna away from you', 'Seite mit dem Stecker, Antenne von dir weg'), marks: [{ x: 0, y: 3.2, w: 17, h: 11.6, name: 'M100-PRO', colour: '#c3c9cc' }, { x: 4.6, y: -5.8, w: 8, h: 4.4, name: 'SH1.0', colour: '#e8e4d6' }] },
  esp32: { w: 17.8, h: 21, colour: '#20262a', pins: [...names('D0 D1 D2 D3 D4 D5 D6', -7.7, 7.6, 2.54), ...names('5V GND 3V3 D10 D9 D8 D7', 7.7, 7.6, 2.54)], view: T('side with the metal lid', 'Seite mit dem Blechdeckel'), marks: [{ x: 0, y: 8.8, w: 9, h: 7.4, name: 'USB', colour: '#c3c9cc' }, { x: 0, y: -1.4, w: 11.6, h: 10.8, name: 'XIAO', colour: '#dfe6e9' }, { x: -4.7, y: -9, w: 2.8, h: 2.4, colour: '#d6b35a' }] },
  payload: { w: 17.8, h: 21, colour: '#20262a', pins: [...names('A0 A1 A2 A3 SDA SCL TX', -7.7, 7.6, 2.54), ...names('5V GND 3V MO MI SCK RX', 7.7, 7.6, 2.54)], view: T('side with the USB socket', 'Seite mit der USB-Buchse'), marks: [{ x: 0, y: 8.8, w: 9, h: 7.4, name: 'USB', colour: '#c3c9cc' }, { x: 0, y: 0, w: 7, h: 7, name: 'RP2040', colour: '#31383d' }, { x: 0, y: -9.4, w: 6.4, h: 4.2, name: 'QT', colour: '#e8e4d6' }] },
}

function overview(p: Payload, t: L): string {
  const s = new Sheet(1120, 640), lit: Lit = new Map(), low: Lit = new Map(), used: string[] = []
  const all = devices(p).filter(d => d.id !== 'esc'), palette = ['#1f6fb2', '#1d7a3e', '#fe3a04', '#7a3fa0', '#a86400', '#0d7d84', '#b3246f', '#5c6b00', '#444ec2']
  all.forEach((d, i) => { for (const w of d.wires) { const id = padOf(d.id, w); const on = TOP.some(q => q.id === id) ? lit : low; if (!on.has(id)) on.set(id, palette[i % palette.length]) } used.push(d.id) })
  label(s, flightController(s, 330, 330, 14.2, lit), 14.2, TOP, lit); label(s, flightController(s, 850, 240, 9.6, low, true), 9.6, UNDER, low)
  s.text(330, 28, t(T('Top, big processor towards you', 'Oberseite, großer Prozessor zu dir')), { bold: true, mid: true }).text(850, 28, t(T('Underside', 'Unterseite')), { bold: true, mid: true })
  all.forEach((d, i) => { const x = 660 + (i % 2) * 230, y = 474 + Math.floor(i / 2) * 26; s.rect(x, y - 12, 15, 15, palette[i % palette.length]).text(x + 22, y, t(d.name).split(',')[0].slice(0, 31), { size: 13 }) })
  s.text(24, 626, t(T('Pads marked 12V stay empty. They sit right beside 5V.', 'Pads mit 12V bleiben leer. Sie sitzen direkt neben 5V.')), { bold: true, fill: HOT })
  return s.svg()
}

/** One device and the flight controller, with every wire between them */
function device(p: Payload, id: string, t: L): string {
  const d = devices(p).find(x => x.id === id)!, s = new Sheet(1120, 600), K = 13, cx = 800, cy = 306
  const lit: Lit = new Map(), under = d.wires.some(w => UNDER.some(q => q.id === w.pad)), ids = d.wires.map(w => padOf(id, w))
  const mixed = under && ids.some(n => !UNDER.some(q => q.id === n)) // one wire below, the others on top: show the top and name the pad below
  const face = under && !mixed ? UNDER : TOP
  d.wires.forEach((w, i) => { if (face.some(q => q.id === ids[i])) lit.set(ids[i], COLOURS[w.colour].hex) })
  const at = flightController(s, cx, cy, K, lit, face === UNDER)
  s.text(cx, 28, t(face === UNDER ? T('Flight controller, underside', 'Flugregler, Unterseite') : T('Flight controller, top', 'Flugregler, Oberseite')), { bold: true, mid: true })
  const b = DEVICES[id === 'payload' && !p.sensors.length ? '' : id], kd = 13, ox = 230, oy = 300, from: [number, number, boolean][] = []
  s.text(ox, 28, t(d.name).split(',')[0], { bold: true, mid: true })
  if (b) {
    s.text(ox, 48, t(b.view), { size: 13, mid: true, fill: SOFT }); s.rect(ox - (b.w / 2) * kd, oy - (b.h / 2) * kd, b.w * kd, b.h * kd, b.colour, 'rx="10"')
    for (const m of b.marks) { s.rect(ox + (m.x - m.w / 2) * kd, oy - (m.y + m.h / 2) * kd, m.w * kd, m.h * kd, m.colour ?? PALE); if (m.name) s.text(ox + m.x * kd, oy - m.y * kd + 5, m.name, { size: 14, bold: true, mid: true, fill: m.colour === '#31383d' ? '#dfe6e9' : INK }) }
    const mine = d.wires.map(w => w.pin.split(' ')[0])
    for (const q of b.pins) { const i = mine.indexOf(q.name), x = ox + q.x * kd, y = oy - q.y * kd; s.add(`<circle cx="${x}" cy="${y}" r="9" fill="${i < 0 ? '#8c7a45' : COLOURS[d.wires[i].colour].hex}" stroke="#fff" stroke-width="${i < 0 ? 0 : 2}"/>`)
      if (i < 0) s.text(x, y + 3, q.name, { size: 8, mid: true, fill: '#1b1b14' }); else from[i] = [x, y, q.x < 0 && b.pins.some(z => z.x > q.x + 10 && z.y === q.y)] }
  } else {
    const h = d.wires.length * 44 + 28; s.rect(ox - 150, oy - h / 2, 300, h, '#20262a', 'rx="10"').text(ox, 48, t(T('names as printed on it, their order may differ', 'Namen wie aufgedruckt, Reihenfolge kann anders sein')), { size: 13, mid: true, fill: SOFT })
    d.wires.forEach((w, i) => { const y = oy - h / 2 + 36 + i * 44; s.add(`<circle cx="${ox + 128}" cy="${y}" r="9" fill="${COLOURS[w.colour].hex}" stroke="#fff" stroke-width="2"/>`); s.text(ox + 106, y + 5, t(pinName(w.pin)), { bold: true, end: true, fill: '#fff' }); from[i] = [ox + 128, y, false] })
  }
  const tags: (() => void)[] = []
  d.wires.forEach((w, i) => {
    const c = COLOURS[w.colour].hex, q = face.find(z => z.id === ids[i]), [x0, y0, back] = from[i] ?? [ox, oy, false]
    if (q) { const [x1, y1] = at(q); wire(s, x0, y0, x1, y1, c) } else { wire(s, x0, y0, cx - 262, 566, c); tags.push(() => s.text(cx - 254, 571, `${w.pad}: ${t(T('on the underside, next to the USB socket', 'auf der Unterseite, neben der USB-Buchse'))}`, { bold: true, fill: c })) }
    if (b) tags.push(() => id === 'gps' ? tag(s, x0 + 5.5 - (w.pin.split(' ')[0].length * 9) / 2 - 10, y0 + 26, w.pin.split(' ')[0], c) : tag(s, back ? x0 - 14 : x0 + 14, y0, w.pin.split(' ')[0], c, back))
  })
  label(s, at, K, face, lit); tags.forEach(f => f())
  const uses = [...new Set(d.wires.map(w => w.colour))]; let x = 24
  if (!mixed) for (const u of uses) { const n = t(COLOURS[u].name); s.add(`<path d="M${x} 582h20" stroke="${COLOURS[u].hex}" stroke-width="5"/>`).text(x + 27, 587, n, { size: 12.5 }); x += 46 + n.length * 6.9 }
  return s.svg()
}
const pinName = (pin: string): Text => ({ en: pin, de: german(pin) })

/** The motor controller, side with the 8-pin plug */
function motorController(show: 'motors' | 'power', t: L): string {
  const s = new Sheet(1120, 600), k = 13, cx = 560, cy = 290, gold = '#c9a24a', on = (a: boolean, c: string) => a ? c : '#7d6b3a'
  s.text(cx, 28, t(T('Motor controller, side with the 8-pin plug', 'Motorregler, Seite mit dem 8-poligen Stecker')), { bold: true, mid: true })
  s.add(`<path d="M${[[-16.5, -13], [-13, -16.5], [13, -16.5], [16.5, -13], [16.5, 13], [13.5, 16.5], [9.5, 16.5], [8, 20], [-8, 20], [-9.5, 16.5], [-13.5, 16.5], [-16.5, 13]].map(([x, y]) => `${cx + x * k} ${cy + y * k}`).join('L')}Z" fill="#20262a"/>`)
  for (const a of [-1, 1]) for (const b of [-1, 1]) s.add(`<circle cx="${cx + a * 12.75 * k}" cy="${cy + b * 12.75 * k}" r="${2.1 * k}" fill="#fff" stroke="${gold}" stroke-width="5"/>`)
  s.rect(cx - 5.6 * k, cy - 18 * k, 11.2 * k, 4.6 * k, '#e8e4d6'); [...'-+1234CT'].forEach((c, i) => s.text(cx + (i - 3.5) * 1.15 * k, cy - 11.9 * k, c, { size: 13, bold: true, mid: true, fill: '#fff' }))
  const pads: [number, number, number][] = [[-1, -1, 4], [-1, 1, 3], [1, -1, 2], [1, 1, 1]] // side, half, motor
  for (const [a, b, m] of pads) {
    for (let i = 0; i < 3; i++) s.rect(cx + a * 15.3 * k - 1.4 * k, cy + (b * (2 + i * 3.2) - 1.1) * k, 2.8 * k, 2.2 * k, on(show === 'motors', gold), 'rx="3"')
    s.text(cx + a * 11.2 * k, cy + b * 5.2 * k + 5, 'M' + m, { size: 20, bold: true, mid: true, fill: '#fff' })
    if (show === 'motors') {
      for (let i = 0; i < 3; i++) { const y = cy + b * (2 + i * 3.2) * k; s.add(`<path d="M${cx + a * 14.6 * k} ${y}H${cx + a * 17.2 * k}" stroke="#c3c9cc" stroke-width="6"/>`); wire(s, cx + a * 16.8 * k, y, cx + a * 330, cy + b * (52 + i * 34), '#343b41', 11) }
      const x = cx + a * 340, dir = [T('arm 1, right', 'Ausleger 1, rechts'), T('arm 2, left', 'Ausleger 2, links'), T('arm 3, front', 'Ausleger 3, vorn'), T('arm 4, back', 'Ausleger 4, hinten')][m - 1]
      s.text(x, cy + b * 86 - 4, `M${m}`, { size: 22, bold: true, end: a < 0 }).text(x, cy + b * 86 + 17, t(dir), { size: 13.5, end: a < 0, fill: SOFT })
    }
  }
  const p = show === 'power'
  for (const [a, sign, c] of [[-1, '-', INK], [1, '+', HOT]] as const) {
    s.rect(cx + a * 5 * k - 2.4 * k, cy + 15.2 * k, 4.8 * k, 4.4 * k, on(p, gold), 'rx="4"'); s.text(cx + a * 5 * k, cy + 14.2 * k, sign, { size: 24, bold: true, mid: true, fill: '#fff' })
    if (p) wire(s, cx + a * 5 * k, cy + 18 * k, cx + a * 330, cy + 17 * k + (a > 0 ? 0 : 0), c, 13)
  }
  if (p) {
    s.text(cx + 340, cy + 17 * k + 1, t(T('red, 12 AWG', 'rot, 12 AWG')), { bold: true, fill: HOT }).text(cx + 340, cy + 17 * k + 20, t(T('to + of the XT60 plug', 'zu + am XT60-Stecker')), { size: 13, fill: SOFT })
    s.text(cx - 340, cy + 17 * k + 1, t(T('black, 12 AWG', 'schwarz, 12 AWG')), { bold: true, end: true }).text(cx - 340, cy + 17 * k + 20, t(T('to - of the XT60 plug', 'zu - am XT60-Stecker')), { size: 13, end: true, fill: SOFT })
    // Capacitor below, its legs on the same pads
    s.add(`<path d="M${cx - 5 * k} ${cy + 19 * k}V${cy + 266}M${cx + 5 * k} ${cy + 19 * k}V${cy + 266}" stroke="${INK}" stroke-width="3" fill="none"/>`).rect(cx - 88, cy + 262, 176, 42, '#22303c', 'rx="6"').rect(cx - 80, cy + 262, 30, 42, '#dfe6e9').text(cx - 65, cy + 290, '-', { size: 24, bold: true, mid: true }).text(cx + 18, cy + 288, '1000 µF 35 V', { size: 13, bold: true, mid: true, fill: '#fff' })
    s.text(cx + 100, cy + 281, t(T('Stripe = minus. Long leg = plus.', 'Streifen = Minus. Langes Bein = Plus.')), { size: 13.5, bold: true }).text(cx + 100, cy + 299, t(T('Wrong way round it bursts.', 'Falsch herum platzt er.')), { size: 13.5, fill: HOT })
  }
  return s.svg()
}

/** The 8-pin cable: the same order on both sides, except that plus and minus are swapped */
function cross(t: L): string {
  const s = new Sheet(1120, 470), a = [...'-+1234CT'], b = [...'+-1234CR'], y = (i: number) => 96 + i * 42
  s.text(290, 36, t(T('Motor controller', 'Motorregler')), { bold: true, mid: true, size: 17 }).text(830, 36, t(T('Flight controller, underside', 'Flugregler, Unterseite')), { bold: true, mid: true, size: 17 })
  s.rect(250, 66, 80, 358, '#e8e4d6', `stroke="${INK}"`).rect(790, 66, 80, 358, '#e8e4d6', `stroke="${INK}"`)
  const say: Record<string, Text> = { '+': T('battery voltage', 'Akkuspannung'), '-': T('ground', 'Masse'), C: T('current sensor', 'Stromsensor'), T: T('telemetry', 'Telemetrie'), 1: T('motor 1', 'Motor 1'), 2: T('motor 2', 'Motor 2'), 3: T('motor 3', 'Motor 3'), 4: T('motor 4', 'Motor 4') }
  a.forEach((n, i) => {
    const j = b.indexOf(n === 'T' ? 'R' : n), c = n === '+' ? HOT : n === '-' ? INK : n === 'T' ? COLOURS.to.hex : COLOURS.signal.hex
    wire(s, 330, y(i), 790, y(j), c, i < 2 ? 9 : 5); s.text(290, y(i) + 7, n, { bold: true, mid: true, size: 20 }).text(830, y(j) + 7, b[j], { bold: true, mid: true, size: 20 }); s.text(236, y(i) + 5, t(say[n]), { end: true, size: 14, fill: SOFT })
  })
  s.add(`<circle cx="560" cy="${(y(0) + y(1)) / 2}" r="34" fill="none" stroke="${HOT}" stroke-width="3" stroke-dasharray="7 5"/>`).text(560, y(0) - 26, t(T('These two cross over', 'Diese beiden kreuzen sich')), { bold: true, mid: true, fill: HOT, size: 16 })
  return s.svg()
}

/** Plug between body and payload bay: which wire on which pin, both halves alike */
function plug(p: Payload, t: L): string {
  const pins = plugPins(p), half = Math.ceil(pins.length / 2), k = 78, x0 = 560 - ((half - 1) * k) / 2, s = new Sheet(1120, 380)
  s.text(560, 34, t(T('Lower half, seen from above', 'Untere Hälfte, von oben gesehen')), { bold: true, mid: true, size: 17 }).rect(x0 - 46, 112, (half - 1) * k + 92, 150, '#20262a', 'rx="6"')
  pins.forEach((q, i) => { const x = x0 + Math.floor(i / 2) * k, y = i % 2 ? 226 : 148, c = COLOURS[q.colour].hex; s.add(`<circle cx="${x}" cy="${y}" r="15" fill="${c}" stroke="#fff" stroke-width="3"/>`); s.text(x, i % 2 ? 292 : 94, q.pad, { bold: true, mid: true, size: 17, fill: c }); s.text(x, y + 5, String(i + 1), { mid: true, bold: true, size: 13, fill: '#fff' }) })
  s.rect(x0 - 46, 112, 16, 150, '#fe3a04').text(560, 336, t(T('Paint this end red on both halves. Turned round, 5 V would reach a data line.', 'Dieses Ende an beiden Hälften rot anmalen. Verdreht käme 5 V auf eine Datenleitung.')), { mid: true, fill: HOT, bold: true })
  return s.svg()
}

/** How a wire goes on a pad: four steps from the side, then what is right and wrong from above */
function solder(t: L): string {
  const s = new Sheet(1120, 640), TIN = '#c3c9cc', GOLD = '#c9a24a', SHELL = '#2f7de0', PCB = '#20262a', w = 255
  const say = [T('1. Strip 2 mm, twist', '1. 2 mm abisolieren, verdrillen'), T('2. Tin the wire', '2. Kabel verzinnen'), T('3. Tin the pad', '3. Pad verzinnen'), T('4. Heat both, 1 second', '4. Beides erhitzen, 1 Sekunde')]
  say.forEach((name, i) => {
    const x = 24 + i * 272, y = 190; s.rect(x, 52, w, 190, '#f1f3f4').text(x, 36, t(name), { bold: true, size: 15.5 })
    const board = () => s.rect(x + 20, y, w - 40, 14, PCB).rect(x + 60, y - 5, 76, 6, GOLD)
    const lead = (px: number, py: number, tinned: boolean) => { s.rect(px + 78, py - 26, x + w - px - 78, 52, SHELL); if (tinned) s.rect(px, py - 9, 80, 18, TIN, 'rx="8"'); else for (let k = 0; k < 4; k++) s.add(`<path d="M${px} ${py - 7.5 + k * 5}H${px + 80}" stroke="#c07a3a" stroke-width="4"/>`) }
    if (i === 0) { lead(x + 46, 150, false); s.add(`<path d="M${x + 46} 190V200M${x + 124} 190V200M${x + 46} 195H${x + 124}" stroke="${INK}" stroke-width="1.5" fill="none"/>`).text(x + 85, 218, '2 mm', { mid: true, bold: true }) }
    if (i === 1) { lead(x + 46, 150, true); s.text(x + 85, 218, t(T('silver all round', 'ringsum silbern')), { mid: true, size: 13.5, fill: SOFT }) }
    if (i === 2) { board(); s.add(`<path d="M${x + 60} ${y - 5}Q${x + 98} ${y - 32} ${x + 136} ${y - 5}Z" fill="${TIN}"/>`).text(x + 98, 226, t(T('a flat little hill', 'ein flacher kleiner Hügel')), { mid: true, size: 13.5, fill: SOFT }) }
    if (i === 3) { board(); lead(x + 58, y - 15, true); s.add(`<path d="M${x + 57} ${y - 5}Q${x + 66} ${y - 34} ${x + 98} ${y - 33}Q${x + 130} ${y - 34} ${x + 137} ${y - 5}Z" fill="${TIN}" fill-opacity=".9"/><path d="M${x + 88} ${y - 32}L${x + 40} 62H${x + 74}L${x + 104} ${y - 32}Z" fill="#8a9499"/>`).text(x + 82, 76, '350 °C', { size: 13, bold: true }) }
  })
  // From above: a piece of the board with 2 x 3 pads
  const cases: { name: Text; note: Text; ok: boolean }[] = [
    { ok: true, name: T('Right', 'Richtig'), note: T('insulation up to the pad', 'Isolierung bis ans Pad') }, { ok: false, name: T('Stripped too far', 'Zu weit abisoliert'), note: T('bare wire touches the next pad', 'blanker Draht berührt das nächste Pad') },
    { ok: false, name: T('Solder bridge', 'Lötbrücke'), note: T('too much solder joins two pads', 'zu viel Lot verbindet zwei Pads') }, { ok: false, name: T('Cold joint', 'Kalte Lötstelle'), note: T('dull ball, only sits on top', 'matte Kugel, liegt nur auf') }]
  cases.forEach((c, i) => {
    const x = 24 + i * 272, colour = c.ok ? '#1d7a3e' : HOT, px = [x + 34, x + 108], py = [352, 416, 480]
    s.rect(x, 316, w, 214, '#f1f3f4', `stroke="${colour}" stroke-width="3"`).rect(x + 2, 318, 160, 210, PCB); px.forEach(a => py.forEach(b => s.rect(a - 24, b - 20, 48, 40, GOLD, 'rx="6"')))
    const joint = (a: number, b: number, bare = 0, slope = 0) => { const from = a + 20 + bare; s.add(`<path d="M${a - 12} ${b}L${from} ${b + slope}" stroke="${bare ? '#c07a3a' : TIN}" stroke-width="13" stroke-linecap="round"/><path d="M${from} ${b + slope}L${x + w - 2} ${b + slope}" stroke="#fff" stroke-width="35"/><path d="M${from} ${b + slope}L${x + w - 2} ${b + slope}" stroke="${SHELL}" stroke-width="30"/><ellipse cx="${a - 2}" cy="${b}" rx="21" ry="17" fill="${TIN}"/>`) }
    if (i === 0) { joint(px[1], py[0]); joint(px[0], py[1]); joint(px[1], py[2]) }
    if (i === 1) { joint(px[0], py[1], 104, 0) }
    if (i === 2) { joint(px[1], py[0]); joint(px[1], py[1]); s.add(`<ellipse cx="${px[1]}" cy="${(py[0] + py[1]) / 2}" rx="17" ry="42" fill="${TIN}"/>`) }
    if (i === 3) { joint(px[1], py[1]); s.add(`<circle cx="${px[1] - 2}" cy="${py[1]}" r="23" fill="#8a9499"/><circle cx="${px[1] - 2}" cy="${py[1]}" r="23" fill="none" stroke="#5d676c" stroke-width="3"/>`) }
    s.text(x, 556, t(c.name), { bold: true, size: 15.5, fill: colour }).text(x, 577, t(c.note), { size: 13.5, fill: SOFT })
  })
  s.text(24, 298, t(T('From above', 'Von oben')), { bold: true, size: 15.5 }).text(24, 622, t(T('The pads on the flight controller are only 0.7 mm apart. Take a magnifying glass and look at every joint.', 'Zwischen den Pads am Flugregler liegen nur 0,7 mm. Jede Lötstelle mit der Lupe ansehen.')), { bold: true, fill: HOT })
  return s.svg()
}

/** Everything that hangs on the battery at the first power-up */
function chain(t: L): string {
  const s = new Sheet(1120, 420), cy = 210, box = (x: number, w: number, h: number, name: Text, sub: Text, fill = PCB8, ink = '#fff') => { s.rect(x, cy - h / 2, w, h, fill, 'rx="6"').text(x + w / 2, cy - 2, t(name), { bold: true, mid: true, size: 15, fill: ink }).text(x + w / 2, cy + 18, t(sub), { mid: true, size: 12.5, fill: ink }) }
  const pair = (x0: number, x1: number) => s.add(`<path d="M${x0} ${cy - 13}H${x1}" stroke="${HOT}" stroke-width="12"/><path d="M${x0} ${cy + 13}H${x1}" stroke="${INK}" stroke-width="12"/>`), xt = (x: number) => s.rect(x - 15, cy - 26, 30, 52, '#e2b600', `stroke="${INK}"`).text(x, cy + 48, 'XT60', { mid: true, size: 12.5, bold: true })
  pair(130, 420); box(20, 130, 150, T('Battery', 'Akku'), T('4 cells', '4 Zellen')); xt(182); box(218, 124, 90, T('Current limiter', 'Strombegrenzer'), T('"smoke stopper"', '„Smoke Stopper“'), '#fe3a04'); xt(378)
  s.rect(420, cy - 105, 210, 210, PCB8, 'rx="12"').text(518, cy - 2, t(T('Motor controller', 'Motorregler')), { bold: true, mid: true, size: 15, fill: '#fff' }).text(518, cy + 18, 'Taker E55', { mid: true, size: 12.5, fill: '#fff' }).rect(604, cy - 62, 26, 124, '#e8e4d6')
  const a = [...'-+1234CT'], b = [...'+-1234CR'], y = (i: number) => cy - 52.5 + i * 15, bus = ['#15191b', '#c8201a', '#e8b400', '#3a9a4a', '#2f7de0', '#e07a1f', '#b9b4a6', '#8a4fbf']
  a.forEach((n, i) => { const j = b.indexOf(n === 'T' ? 'R' : n); wire(s, 630, y(i), 812, y(j), bus[i], i < 2 ? 7 : 5); s.text(617, y(i) + 5, n, { bold: true, mid: true, size: 13 }) })
  s.rect(812, cy - 105, 230, 210, PCB8, 'rx="12"').rect(812, cy - 62, 26, 124, '#e8e4d6').text(940, cy - 2, t(T('Flight controller', 'Flugregler')), { bold: true, mid: true, size: 15, fill: '#fff' }).text(940, cy + 18, t(T('underside', 'Unterseite')), { mid: true, size: 12.5, fill: '#fff' }); b.forEach((n, i) => s.text(825, y(i) + 5, n, { bold: true, mid: true, size: 13 }))
  s.text(721, cy - 84, t(T('8-pin cable', '8-poliges Kabel')), { bold: true, mid: true, size: 15 }).text(721, cy + 92, t(T('+ and - crossed over', '+ und - gekreuzt')), { mid: true, bold: true, fill: HOT, size: 14 })
  s.text(20, 392, t(T('Only for the first time: later the battery goes straight to the XT60 of the motor controller.', 'Nur beim ersten Mal: Später kommt der Akku direkt an den XT60 des Motorreglers.')), { fill: SOFT })
  return s.svg()
}
const PCB8 = '#20262a'

export function draw(f: Figure, p: Payload, t: L): string {
  return f.show === 'device' ? device(p, f.id, t) : f.show === 'overview' ? overview(p, t) : f.show === 'cross' ? cross(t) : f.show === 'plug' ? plug(p, t) : f.show === 'solder' ? solder(t) : f.show === 'chain' ? chain(t) : motorController(f.show, t)
}
export type { Colour }
