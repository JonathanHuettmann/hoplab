// SPDX-License-Identifier: GPL-3.0-or-later
// Wiring plan for the flight controller of the shopping list (H743, firmware MatekH743) and its settings.
// Names of pads as printed on the boards, read from photos and manuals of the makers in December 2026. Nobody has built it yet.
import type { RocketConfig, Text } from '../api'

const T = (en: string, de: string): Text => ({ en, de })
export type Colour = 'plus' | 'minus' | 'battery' | 'to' | 'from' | 'bus' | 'signal'
export const COLOURS: Record<Colour, { hex: string; name: Text }> = {
  battery: { hex: '#b3140f', name: T('battery voltage, 14.8 V', 'Akkuspannung, 14,8 V') }, plus: { hex: '#fe3a04', name: T('5 V', '5 V') }, minus: { hex: '#15191b', name: T('ground (GND, G, -)', 'Masse (GND, G, -)') },
  to: { hex: '#1f6fb2', name: T('data to the flight controller', 'Daten zum Flugregler') }, from: { hex: '#1d7a3e', name: T('data from the flight controller', 'Daten vom Flugregler') },
  bus: { hex: '#7a3fa0', name: T('compass (I2C)', 'Kompass (I2C)') }, signal: { hex: '#a86400', name: T('switching and motor signals', 'Schalt- und Motorsignale') },
}
/** One wire: pin of the device, pad of the flight controller */
export type Wire = { pin: string; pad: string; colour: Colour }
export type Device = { id: string; name: Text; side: 'left' | 'right'; wires: Wire[]; note?: Text; plug?: boolean } // plug: comes apart when the parachute pushes the bay off
export type Output = { module: Text; output: Text; pin?: string }

/** Where the outputs of the program go on this board. It has 13, so 14 and 15 move to free pads. S5 and S6 share a timer with the motors
 * on S3 and S4 and cannot drive servos. The kilometre rocket needs S7 for its hatch and has three outputs for the payload instead of four. */
export const PADS: Record<number, { pad: string; channel: number }> = { 9: { pad: 'S9', channel: 9 }, 10: { pad: 'S10', channel: 10 }, 11: { pad: 'S11', channel: 11 }, 12: { pad: 'S12', channel: 12 }, 13: { pad: 'LED', channel: 13 }, 14: { pad: 'S7', channel: 7 }, 15: { pad: 'S8', channel: 8 } }

/** Moving flaps on the tail fins need four outputs: front, back, right, left. One is left for the payload, none if a second pair of motors needs it. */
export const FLAP_PADS = [{ pad: 'S7', channel: 7 }, { pad: 'S11', channel: 11 }, { pad: 'S12', channel: 12 }, { pad: 'LED', channel: 13 }]
export const hasFlaps = (r: RocketConfig) => !!(r.finFlaps && r.fins && r.largeFins && !r.engine && !r.airframe)
/** Switched outputs left for the payload, as in rocket.Outputs */
export const outputsLeft = (r: RocketConfig) => hasFlaps(r) ? (r.stages === 2 ? 0 : 1) : r.airframe && !r.engine ? 3 : 4
export const payloadPad = (i: number, flaps?: boolean) => flaps ? PADS[15] : PADS[11 + i]

export type Payload = { sensors: { name: string }[]; serial?: string; outputs: Output[]; cameras: boolean; flaps?: boolean; sensor?: number }

export function devices(p: Payload): Device[] {
  const power: Wire[] = [{ pin: '5V', pad: '5V', colour: 'plus' }, { pin: 'GND', pad: 'G', colour: 'minus' }]
  const out: Device[] = [
    { id: 'gps', side: 'left', plug: true, name: T('GPS with compass, HGLRC M100 Pro', 'GPS mit Kompass, HGLRC M100 Pro'), wires: [{ pin: 'V (5V)', pad: '5V', colour: 'plus' }, { pin: 'G (GND)', pad: 'G', colour: 'minus' }, { pin: 'T (TX)', pad: 'RX2', colour: 'to' }, { pin: 'R (RX)', pad: 'TX2', colour: 'from' }, { pin: 'C (SCL)', pad: 'CL1', colour: 'bus' }, { pin: 'D (SDA)', pad: 'DA1', colour: 'bus' }] },
    { id: 'receiver', side: 'left', name: T('Radio receiver, Radiomaster RP1/XR3', 'Funkempfänger, Radiomaster RP1/XR3'), wires: [...power, { pin: 'TX', pad: 'RX6', colour: 'to' }, { pin: 'RX', pad: 'TX6', colour: 'from' }] },
    { id: 'esp32', side: 'left', name: T('Live data, Seeed XIAO ESP32S3', 'Livedaten, Seeed XIAO ESP32S3'), note: T('In DroneBridge: UART TX = 5, RX = 6', 'In DroneBridge: UART TX = 5, RX = 6'), wires: [...power, { pin: 'D4 (GPIO5)', pad: 'RX1', colour: 'to' }, { pin: 'D5 (GPIO6)', pad: 'TX1', colour: 'from' }] },
    { id: 'range', side: 'left', name: T('Range sensor, MicoAir MTF-01', 'Abstandssensor, MicoAir MTF-01'), wires: [...power, { pin: 'TX', pad: 'RX4', colour: 'to' }, { pin: 'RX', pad: 'TX4', colour: 'from' }] },
    { id: 'esc', side: 'right', name: T('Motor controller, GEPRC Taker E55', 'Motorregler, GEPRC Taker E55'), note: T('8-pin plugs: + and - are swapped!', '8-polige Stecker: + und - sind vertauscht!'), wires: [{ pin: '+', pad: '+ (Vbat)', colour: 'battery' }, { pin: '-', pad: '- (G)', colour: 'minus' }, ...[1, 2, 3, 4].map(n => ({ pin: String(n), pad: `${n} (S${n})`, colour: 'signal' as const })), { pin: 'C', pad: 'C (Curr)', colour: 'signal' }, { pin: 'T', pad: 'R (RX8)', colour: 'to' }] },
    { id: 'servo', side: 'right', name: T('Servo for the parachute', 'Servo für den Fallschirm'), wires: [{ pin: 'red', pad: '5V', colour: 'plus' }, { pin: 'brown', pad: 'G', colour: 'minus' }, { pin: 'orange', pad: 'S10', colour: 'signal' }] },
  ]
  if (p.flaps) out.push({ id: 'flap-servos', side: 'right', name: T('Four servos for the tail flaps', 'Vier Servos für die Heckklappen'), note: T('red: to the 5 V supply (BEC), not here', 'rot: ans 5-V-Netzteil (BEC), nicht hier'),
    wires: [{ pin: 'brown', pad: 'G', colour: 'minus' }, ...['front', 'back', 'right', 'left'].map((n, i) => ({ pin: `orange, ${n}`, pad: FLAP_PADS[i].pad, colour: 'signal' as const }))] })
  if (p.sensors.length || p.serial) out.push({
    id: 'payload', side: 'right', plug: true, name: p.sensors.length ? T('Sensor board, Adafruit QT Py RP2040', 'Sensorplatine, Adafruit QT Py RP2040') : { en: p.serial!, de: p.serial! },
    note: p.sensors.length ? T('Sensors plug into it: ', 'Daran stecken: ') : undefined, wires: [...power, { pin: 'TX', pad: 'RX7', colour: 'to' }, { pin: 'RX', pad: 'TX7', colour: 'from' }],
  })
  // Everything switched: one device per module, in the order of the outputs
  const by = new Map<string, Device>()
  p.outputs.forEach((o, i) => {
    const key = o.module.en
    const d = by.get(key) ?? { id: 'switched-' + by.size, side: 'right' as const, plug: true, name: o.module, wires: [...power] }
    d.wires.push({ pin: o.pin ? `${o.pin} (${o.output.en})` : o.output.en, pad: payloadPad(i, p.flaps).pad, colour: 'signal' }); by.set(key, d)
  })
  out.push(...by.values())
  if (p.cameras && !p.outputs.some(o => o.module.en === 'Both cameras')) out.push({ id: 'cameras', side: 'right', plug: true, name: T('Both cameras', 'Beide Kameras'), wires: power })
  return out
}

/** Pins of the plug between body and payload bay. Power once, then every line of the devices behind it */
export function plugPins(p: Payload): { pad: string; colour: Colour }[] {
  const lines = devices(p).filter(d => d.plug).flatMap(d => d.wires).filter(w => w.pad !== '5V' && w.pad !== 'G')
  return [{ pad: '5V', colour: 'plus' }, { pad: 'G', colour: 'minus' }, ...lines.map(w => ({ pad: w.pad, colour: w.colour }))]
}

/** Every wire to cut, in mm. The guide names the same lengths, test/guide.test.mjs compares them with the way through the rocket. */
export type Cut = { name: Text; count: number; length: number; awg: 12 | 20 | 26; strip: Text; note?: Text }
export const LENGTH = { motor: 170, battery: 230, bus: 300, near: 120, plug: 300, range: 450, rangeLeg: 700, flaps: 400, camera: 150, cameraTrunk: 300 }
export function cuts(p: Payload): Cut[] {
  const all = devices(p), two = T('2 mm at both ends', '2 mm an beiden Enden'), out: Cut[] = [
    { name: T('Motor controller to the motors', 'Motorregler zu den Motoren'), count: 12, length: LENGTH.motor, awg: 20, strip: T('3 mm and 8 mm', '3 mm und 8 mm') },
    { name: T('Battery plug XT60, red and black', 'Akkustecker XT60, rot und schwarz'), count: 2, length: LENGTH.battery, awg: 12, strip: T('5 mm at both ends', '5 mm an beiden Enden') },
    { name: T('8-pin cable, finished length', '8-poliges Kabel, fertige Länge'), count: 8, length: LENGTH.bus, awg: 26, strip: T('8 mm', '8 mm'), note: T('from the bag, extended', 'aus der Tüte, verlängert') },
  ]
  const wires = (id: string) => all.find(d => d.id === id)?.wires ?? []
  if (wires('receiver').length) out.push({ name: T('Radio receiver', 'Funkempfänger'), count: 4, length: LENGTH.near, awg: 26, strip: two })
  if (wires('esp32').length) out.push({ name: T('Live data, XIAO ESP32S3', 'Livedaten, XIAO ESP32S3'), count: 4, length: LENGTH.near, awg: 26, strip: two })
  out.push({ name: T('Servo for the parachute', 'Servo für den Fallschirm'), count: 3, length: LENGTH.near, awg: 26, strip: T('2 mm at one end', '2 mm an einem Ende'), note: T('its own cable, shortened', 'eigenes Kabel, gekürzt') })
  out.push({ name: T('Flight controller to the loose plug', 'Flugregler zum Trennstecker'), count: plugPins(p).length, length: LENGTH.plug, awg: 26, strip: two })
  if (wires('range').length) out.push({ name: p.flaps ? T('Range sensor at the leg', 'Abstandssensor am Bein') : T('Range sensor', 'Abstandssensor'), count: 4, length: p.flaps ? LENGTH.rangeLeg : LENGTH.range, awg: 26, strip: two })
  const eye = all.find(d => d.name.en === 'Both cameras')?.wires.length
  if (eye) out.push({ name: T('Cameras to their joints', 'Kameras bis zur Verzweigung'), count: 2 * eye, length: LENGTH.camera, awg: 26, strip: T('2 mm and 8 mm', '2 mm und 8 mm') }, { name: T('Camera joints to the loose plug', 'Kamera-Verzweigung zum Trennstecker'), count: eye, length: LENGTH.cameraTrunk, awg: 26, strip: T('8 mm and 2 mm', '8 mm und 2 mm') })
  if (p.flaps) out.push({ name: T('Servos of the tail flaps', 'Servos der Heckklappen'), count: 12, length: LENGTH.flaps, awg: 26, strip: two })
  return out
}
/** Metres of wire to buy, with a fifth to spare. Cables that come with a part do not count, except the longer half of the 8-pin one */
export const metres = (p: Payload, awg: Cut['awg']) => Math.ceil(cuts(p).filter(c => c.awg === awg && c.count && !/shortened/.test(c.note?.en ?? '')).reduce((s, c) => s + c.count * c.length, 0) * 1.2 / 500) / 2

const WORDS: Record<string, string> = { red: 'rot', brown: 'braun', orange: 'orange', front: 'vorn', back: 'hinten', right: 'rechts', left: 'links', Shutter: 'Auslöser', Light: 'Licht', 'Switched output': 'Schaltausgang' }
export const german = (pin: string) => pin.replace(/red|brown|orange|front|back|right|left|Shutter|Light|Switched output/g, m => WORDS[m])
const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** The plan as a drawing. Every wire is a straight line from the device to a pad, so nothing crosses. */
export function plan(p: Payload, twoPairs: boolean, L: (t: Text) => string, de: boolean): string {
  const ROW = 22, HEAD = 40, GAP = 22, W = 1120, BOX = 270, FC0 = 430, FC1 = 690, all = devices(p), o: string[] = []
  const txt = (x: number, y: number, t: string, a: { size?: number; bold?: boolean; end?: boolean; mid?: boolean; fill?: string } = {}) => o.push(`<text x="${x}" y="${y}" font-size="${a.size ?? 13}"${a.bold ? ' font-weight="700"' : ''}${a.end ? ' text-anchor="end"' : a.mid ? ' text-anchor="middle"' : ''} fill="${a.fill ?? '#15191b'}">${esc(t)}</text>`)
  const word = (pin: string) => de ? german(pin) : pin
  const top = 96, y = { left: top, right: top }, body: { d: Device; y: number; h: number }[] = []
  for (const d of all) { const h = HEAD + (d.note ? 16 : 0) + d.wires.length * ROW + 6; body.push({ d, y: y[d.side], h }); y[d.side] += h + GAP }
  // Pads that stay empty
  const rows = [{ pad: 'S9', what: L(T('igniter: leave it open', 'Zünder: bleibt frei')) }, ...(twoPairs ? [{ pad: 'S8', what: L(T('second pair: leave it open', 'zweites Paar: bleibt frei')) }] : [])]
  const free = y.right; y.right += rows.length * ROW + GAP
  const bottom = Math.max(y.left, y.right), H = bottom + 262
  txt(24, 36, L(T('Wiring plan', 'Verkabelungsplan')), { size: 24, bold: true })
  txt(24, 58, L(T('Names of the pins as printed on the boards. Compare every one with your board before you solder: makers change them.', 'Namen der Anschlüsse wie auf den Platinen aufgedruckt. Vor dem Löten jeden mit deiner Platine vergleichen, Hersteller ändern sie.')), { fill: '#566065' })
  o.push(`<rect x="${FC0}" y="${top}" width="${FC1 - FC0}" height="${bottom - top - GAP + 4}" fill="#15191b"/>`)
  const mid = (FC0 + FC1) / 2
  L(T('Flight controller', 'Flugregler')).split('\n').forEach(t => txt(mid, top + 24, t, { mid: true, bold: true, size: 15, fill: '#fff' }))
  txt(mid, top + 42, 'OddityRC H743', { mid: true, fill: '#fff' }); txt(mid, top + 58, L(T('Firmware: MatekH743', 'Firmware: MatekH743')), { mid: true, size: 11.5, fill: '#cfd6d9' })
  for (const { d, y: y0, h } of body) {
    const left = d.side === 'left', x = left ? 24 : W - 24 - BOX, edge = left ? x + BOX : x, fc = left ? FC0 : FC1
    o.push(`<rect x="${x}" y="${y0}" width="${BOX}" height="${h}" fill="#f0f2f3" stroke="#aeb6b9"/>`)
    txt(x + 12, y0 + 22, L(d.name), { bold: true, size: 12.5 })
    if (d.note) { const list = d.id === 'payload' ? p.sensors.map(s => s.name).join(', ') : ''; txt(x + 12, y0 + 39, (L(d.note) + list).slice(0, 48) + ((L(d.note) + list).length > 48 ? '...' : ''), { size: 11.5, bold: d.id === 'esc', fill: d.id === 'esc' ? '#b3140f' : '#566065' }) }
    d.wires.forEach((w, i) => {
      const wy = y0 + HEAD + (d.note ? 16 : 0) + i * ROW + 6, c = COLOURS[w.colour].hex
      o.push(`<path d="M${edge} ${wy}H${fc}" stroke="${c}" stroke-width="${w.colour === 'battery' ? 4 : 2.5}"/><circle cx="${edge}" cy="${wy}" r="4" fill="${c}"/><circle cx="${fc}" cy="${wy}" r="4" fill="${c}" stroke="#fff"/>`)
      txt(left ? edge - 12 : edge + 12, wy + 4.5, word(w.pin), { end: left })
      txt(left ? fc + 12 : fc - 12, wy + 4.5, w.pad, { end: !left, bold: true, fill: '#fff' })
    })
    if (d.plug) { const px = (edge + fc) / 2, y1 = y0 + HEAD + (d.note ? 16 : 0) - 6, y2 = y0 + h - 4; o.push(`<rect x="${px - 7}" y="${y1}" width="14" height="${y2 - y1}" fill="#fff" stroke="#566065" stroke-dasharray="3 2"/>`); txt(px, y1 - 4, 'P', { mid: true, bold: true, size: 11.5, fill: '#566065' }) }
  }
  rows.forEach((r, i) => { const wy = free + i * ROW + 6; o.push(`<circle cx="${FC1}" cy="${wy}" r="4" fill="#fff" stroke="#15191b"/>`); txt(FC1 - 12, wy + 4.5, r.pad, { end: true, bold: true, fill: '#fff' }); txt(FC1 + 14, wy + 4.5, r.what, { fill: '#b3140f' }) })
  // Power: battery, motor controller, motors
  const py = bottom + 8, box = (x: number, w: number, h: number, a: string, b = '') => { o.push(`<rect x="${x}" y="${py + 28}" width="${w}" height="${h}" fill="#f0f2f3" stroke="#aeb6b9"/>`); txt(x + 12, py + 50, a, { bold: true, size: 12.5 }); if (b) txt(x + 12, py + 67, b, { size: 11.5, fill: '#566065' }) }
  txt(24, py + 14, L(T('Power', 'Antrieb und Akku')), { bold: true, size: 15 })
  box(24, 170, 84, L(T('Battery, 4 cells', 'Akku, 4 Zellen')), L(T('plug XT60', 'Stecker XT60')))
  box(430, 200, 84, L(T('Motor controller', 'Motorregler')), L(T('large pads + and -', 'große Pads + und -')))
  for (const [dy, c, s] of [[58, '#b3140f', '+'], [76, '#15191b', '-']] as const) { o.push(`<path d="M194 ${py + dy + 14}H430" stroke="${c}" stroke-width="5"/>`); txt(206, py + dy + 10, s, { bold: true }); txt(418, py + dy + 10, s, { bold: true, end: true }) }
  txt(312, py + 52, L(T('12 AWG, as short as possible', '12 AWG, so kurz wie möglich')), { mid: true, size: 11.5, fill: '#566065' })
  o.push(`<path d="M346 ${py + 72}V${py + 124}M366 ${py + 90}V${py + 124}" stroke="#566065" stroke-width="2"/><rect x="334" y="${py + 124}" width="44" height="26" fill="#fff" stroke="#566065"/>`)
  txt(390, py + 134, L(T('Capacitor 1000 µF, 35 V, right at the pads', 'Kondensator 1000 µF, 35 V, direkt an den Pads')), { size: 11.5 }); txt(390, py + 149, L(T('Stripe = minus. Wrong way round it bursts.', 'Streifen = Minus. Falsch herum platzt er.')), { size: 11.5, fill: '#b3140f' })
  const motors = [T('Motor 1, right, anticlockwise', 'Motor 1, rechts, gegen den Uhrzeigersinn'), T('Motor 2, left, anticlockwise', 'Motor 2, links, gegen den Uhrzeigersinn'), T('Motor 3, front, clockwise', 'Motor 3, vorn, im Uhrzeigersinn'), T('Motor 4, back, clockwise', 'Motor 4, hinten, im Uhrzeigersinn')]
  motors.forEach((m, i) => { const my = py + 38 + i * 21; for (const k of [-3, 0, 3]) o.push(`<path d="M630 ${my + k}H700" stroke="#a86400" stroke-width="1.6"/>`); txt(618, my + 4, 'M' + (i + 1), { end: true, bold: true, size: 12 }); txt(712, my + 4, L(m), { size: 12.5 }) })
  txt(712, py + 122, L(T('Three wires each, 20 AWG, any order. If one turns the wrong way:', 'Je drei Kabel, 20 AWG, Reihenfolge egal. Dreht einer falsch herum:')), { size: 11.5, fill: '#566065' }); txt(712, py + 137, L(T('swap two of its three wires. Seen from above.', 'zwei seiner drei Kabel tauschen. Von oben gesehen.')), { size: 11.5, fill: '#566065' })
  // Legend
  let lx = 24, ly = py + 186
  for (const c of Object.values(COLOURS)) { const t = L(c.name), w = 34 + t.length * 6.3; if (lx + w > W - 24) { lx = 24; ly += 20 } o.push(`<path d="M${lx} ${ly - 4}h20" stroke="${c.hex}" stroke-width="4"/>`); txt(lx + 26, ly, t, { size: 11.5 }); lx += w + 14 }
  txt(24, ly + 24, L(T('P = plug that comes apart when the parachute pushes the payload bay off. All 5 V together: 2 A at most.', 'P = Stecker, der sich trennt, wenn der Fallschirm das Nutzlastfach abwirft. Alles an 5 V zusammen: höchstens 2 A.')), { size: 11.5 })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Archivo Variable, Archivo, Helvetica, Arial, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/><g fill="none">${o.filter(t => t.startsWith('<path')).join('')}</g>${o.filter(t => !t.startsWith('<path')).join('')}</svg>`
}

/** Settings of ArduPilot that belong to this wiring, to load in Mission Planner or QGroundControl. */
export function parameters(p: Payload, twoPairs: boolean): string {
  const functions: [number, number][] = [[10, 95], ...p.outputs.map((_, i): [number, number] => [payloadPad(i, p.flaps).channel, 96 + i])], used = new Set(functions.map(f => f[0]))
  return `# HopLab: settings for the wiring plan. ArduPilot Copter, firmware MatekH743, on the H743 board of the shopping list.
# Loaded on one real board so far (OddityRC H743, ArduPilot 4.7.3), without the devices. Read every line, check each device
# on its own, propellers off. Some lines only exist after a restart: load the file, restart, load it again.
# Pads: ${p.flaps ? ['output 10 = S10', ...p.outputs.map((_, i) => `output ${11 + i} = ${payloadPad(i, true).pad}`), ...FLAP_PADS.map((x, i) => `output ${5 + i} = ${x.pad}`)].join(', ') : Object.entries(PADS).filter(([, v]) => used.has(v.channel)).map(([n, v]) => `output ${n} = ${v.pad}`).join(', ')}
FRAME_CLASS,1
FRAME_TYPE,0
# Motors 1 to 4 on S1 to S4, DShot300
SERVO1_FUNCTION,33
SERVO2_FUNCTION,34
SERVO3_FUNCTION,35
SERVO4_FUNCTION,36
MOT_PWM_TYPE,5
# Igniter outputs stay off: HopLab does not launch real rockets with a solid motor yet
SERVO9_FUNCTION,0
${twoPairs ? 'SERVO8_FUNCTION,0\n' : ''}# Parachute and payload, switched by the program on board
SCR_ENABLE,1
${functions.map(([c, f]) => `SERVO${c}_FUNCTION,${f}\nSERVO${c}_MIN,1000\nSERVO${c}_TRIM,1000\nSERVO${c}_MAX,2000`).join('\n')}
${p.flaps ? `# Flaps on the tail fins: front, back, right, left. The middle is 1500, they move by 270 at most
${FLAP_PADS.map((x, i) => `SERVO${x.channel}_FUNCTION,${101 + i}\nSERVO${x.channel}_MIN,1000\nSERVO${x.channel}_TRIM,1500\nSERVO${x.channel}_MAX,2000`).join('\n')}
` : ''}# Lost radio: do nothing, the program on board lands the rocket. These are the values of our test flights. The defaults of
# ArduPilot switch to flying home or landing, and the program has to take the control back first.
FS_THR_ENABLE,0
FS_GCS_ENABLE,0
FS_EKF_ACTION,0
# Record on the memory card from the moment the battery is connected, a new file for every flight
LOG_BACKEND_TYPE,1
LOG_DISARMED,1
LOG_FILE_DSRMROT,1
# UART7: payload board, read by the program
SERIAL1_PROTOCOL,28
SERIAL1_BAUD,115
BRD_SER1_RTSCTS,0
# UART1: ESP32, live data
SERIAL2_PROTOCOL,2
SERIAL2_BAUD,115
# UART2: GPS
SERIAL3_PROTOCOL,5
SERIAL3_BAUD,115
# UART8: telemetry of the motor controller
SERIAL5_PROTOCOL,16
SERIAL5_BAUD,115
# UART4: range and flow sensor. It has to be set to "mav_apm" with MicoAssistant first.
SERIAL6_PROTOCOL,1
SERIAL6_BAUD,115
FLOW_TYPE,5
FLOW_ORIENT_YAW,${p.flaps ? -4500 : -15750}
RNGFND1_TYPE,10
RNGFND1_ORIENT,25
RNGFND1_MIN,0.02
RNGFND1_MAX,8
# What it reads while the rocket stands, in m: ${p.flaps ? 'on the leg' : 'in its housing on the tube'}
RNGFND1_GNDCLR,${(p.sensor ?? 0.1).toFixed(3)}
# UART6: radio receiver (CRSF from ELRS)
BRD_ALT_CONFIG,1
SERIAL7_PROTOCOL,23
SERIAL7_OPTIONS,0
RC_OPTIONS,8224
# Not in this file because they have to be measured: BATT_VOLT_MULT, BATT_AMP_PERVLT, compass and accelerometer calibration, AHRS_ORIENTATION
`
}

/** The igniter circuit as a drawing. Five things have to be true at the same moment, two of them in the hands of people. */
export function ignition(L: (t: Text) => string): string {
  const W = 1120, H = 520, o: string[] = [], INK = '#15191b', SOFT = '#566065', HOT = '#b3140f', SIG = '#a86400'
  const txt = (x: number, y: number, t: string, a: { size?: number; bold?: boolean; mid?: boolean; fill?: string } = {}) => o.push(`<text x="${x}" y="${y}" font-size="${a.size ?? 12.5}"${a.bold ? ' font-weight="700"' : ''}${a.mid ? ' text-anchor="middle"' : ''} fill="${a.fill ?? INK}">${esc(t)}</text>`)
  const box = (x: number, y: number, w: number, h: number, name: Text, lines: Text[] = []) => { o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="${INK}" stroke-width="1.5"/>`); txt(x + 12, y + 22, L(name), { bold: true, size: 13 }); lines.forEach((t, i) => txt(x + 12, y + 40 + i * 16, L(t), { size: 11.5, fill: SOFT })) }
  const line = (d: string, c = HOT, w = 3) => o.push(`<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none"/>`)
  const dot = (x: number, y: number, c = HOT) => o.push(`<circle cx="${x}" cy="${y}" r="4.5" fill="${c}"/>`)
  /** open contact in a line, numbered */
  const gap = (x: number, y: number, n: number) => { line(`M${x - 16} ${y}L${x + 13} ${y - 13}`); dot(x - 16, y); dot(x + 16, y); o.push(`<circle cx="${x}" cy="${y - 32}" r="11" fill="${INK}"/>`); txt(x, y - 27.5, String(n), { mid: true, bold: true, size: 13, fill: '#fff' }) }
  txt(24, 34, L(T('Igniter circuit', 'Zündkreis')), { size: 24, bold: true })
  txt(24, 56, L(T('Design, never built. HopLab gives no ignition signal on a real rocket yet. Have it checked by somebody with experience.', 'Entwurf, nie gebaut. HopLab gibt auf einer echten Rakete noch kein Zündsignal. Von jemandem mit Erfahrung prüfen lassen.')), { fill: HOT })
  o.push(`<rect x="24" y="80" width="330" height="262" fill="#f0f2f3"/><rect x="470" y="80" width="626" height="262" fill="#f0f2f3"/>`)
  txt(38, 102, L(T('ON THE GROUND, at a safe distance', 'AM BODEN, in sicherem Abstand')), { bold: true, size: 12, fill: SOFT }); txt(484, 102, L(T('IN THE ROCKET', 'IN DER RAKETE')), { bold: true, size: 12, fill: SOFT })
  // The loop: battery, safety plug, button, cable, pull-off plug, relay, safety plug, igniter, back
  line('M80 176H134M166 176H234M266 176H394M426 176H556M588 176H716M748 176H930V210M930 262V300H426M394 300H80V262M80 210V176')
  o.push(`<rect x="56" y="210" width="48" height="52" fill="#fff" stroke="${INK}" stroke-width="1.5"/>`); txt(80, 232, '+', { mid: true, bold: true, size: 15 }); txt(80, 254, '-', { mid: true, bold: true, size: 15 }); txt(114, 240, L(T('Battery of the launch box', 'Batterie im Zündgerät')), { size: 11.5, fill: SOFT })
  gap(150, 176, 1); gap(250, 176, 2); gap(410, 176, 3); gap(572, 176, 4); gap(732, 176, 5)
  line('M394 300L424 288'); dot(394, 300); dot(426, 300)
  txt(150, 200, L(T('Safety plug', 'Sicherung')), { mid: true, size: 11.5 }); txt(250, 200, L(T('Button, held', 'Knopf, gehalten')), { mid: true, size: 11.5 })
  txt(410, 200, L(T('Pull-off plug', 'Abreißstecker')), { mid: true, size: 11.5 }); txt(572, 200, L(T('Relay switch', 'Relaisschalter')), { mid: true, size: 11.5 }); txt(732, 200, L(T('Safety plug', 'Sicherungsstecker')), { mid: true, size: 11.5 })
  o.push(`<rect x="904" y="210" width="52" height="52" fill="#fff" stroke="${HOT}" stroke-width="2"/><path d="M912 236l7-10 8 20 8-20 7 10" stroke="${HOT}" stroke-width="2" fill="none"/>`); txt(968, 232, L(T('Igniter', 'Zünder')), { bold: true }); txt(968, 248, L(T('in the solid motor', 'im Feststoffmotor')), { size: 11.5, fill: SOFT })
  // Control
  box(484, 232, 176, 54, T('Flight controller', 'Flugregler'), [T('S9, 5V, G', 'S9, 5V, G')]); line('M572 232V206', SIG, 2.5)
  const rows: [string, Text, Text][] = [
    ['1', T('Safety plug of the launch box', 'Sicherung am Zündgerät'), T('In the pocket of the person responsible until everybody is back.', 'In der Tasche der verantwortlichen Person, bis alle zurück sind.')],
    ['2', T('Button of the launch box', 'Knopf am Zündgerät'), T('Held during the whole final check. Let go: no ignition.', 'Während der ganzen letzten Prüfung gehalten. Loslassen: keine Zündung.')],
    ['3', T('Cable to the rocket', 'Kabel zur Rakete'), T('The current comes from the ground. It pulls off at lift-off, then nothing on board can ignite.', 'Der Strom kommt vom Boden. Es reißt beim Start ab, danach kann an Bord nichts mehr zünden.')],
    ['4', T('Relay switch on output S9', 'Relaisschalter an Ausgang S9'), T('Closed by the flight program for 1.5 s at most, only after its own check.', 'Schließt das Flugprogramm höchstens 1,5 s lang, nur nach seiner eigenen Prüfung.')],
    ['5', T('Safety plug in the rocket', 'Sicherungsstecker an der Rakete'), T('Goes in last, comes out first. Reachable from outside.', 'Kommt als Letztes hinein und als Erstes heraus. Von außen erreichbar.')],
  ]
  rows.forEach(([n, a, b], i) => { const y = 374 + i * 27; o.push(`<circle cx="36" cy="${y - 4}" r="11" fill="${INK}"/>`); txt(36, y + 0.5, n, { mid: true, bold: true, size: 13, fill: '#fff' }); txt(58, y, L(a), { bold: true }); txt(320, y, L(b), { fill: SOFT }) })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Archivo Variable, Archivo, Helvetica, Arial, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>${o.join('')}</svg>`
}
