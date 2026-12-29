// SPDX-License-Identifier: GPL-3.0-or-later
// Test board: all electronics of the rocket flat on the desk before they go into the body. Units: mm, z is up.
// Holes for M3 every 10 mm, the first one 5 mm from the edge, so the grid goes on over several boards.
import type { Manifold, ManifoldToplevel } from 'manifold-3d'
import type { Text } from '../api'
import { ESC, type Name } from './cad'

export const GRID = { side: 200, step: 10, thick: 5, hole: 2 }
/** Pocket for an ordinary M3 nut (5.5 mm across, 2.4 mm high) below every hole */
export const NUT = { across: 5.7, deep: 2.6 }
const FC = 30.5
/** Centre and hole spacing of the two boards that have holes of their own. Four holes of the grid move to fit them exactly */
export const FIELDS = [{ x: 100, y: 100, d: ESC }, { x: 100, y: 40, d: FC }]
type Spot = { name: Text; x: number; y: number; w: number; h: number; hx: number; hy: number; holder?: boolean; motor?: boolean }
const T = (en: string, de: string): Text => ({ en, de })
const small = (name: Text, x: number, y: number): Spot => ({ name, x, y, w: 50, h: 28, hx: 20, hy: 0, holder: true })
/** A proposal where everything goes, seen from above */
export const SPOTS: Spot[] = [
  { name: T('Motor controller', 'Motorregler'), x: 100, y: 100, w: 33, h: 38, hx: ESC / 2, hy: ESC / 2 }, { name: T('Flight controller', 'Flugregler'), x: 100, y: 40, w: 37, h: 38, hx: FC / 2, hy: FC / 2 },
  ...[30, 80, 120, 170].map((x, i): Spot => ({ name: T(`Motor ${i + 1}`, `Motor ${i + 1}`), x, y: 170, w: 40, h: 40, hx: 15, hy: 15, holder: true, motor: true })),
  small(T('GPS', 'GPS'), 35, 25), small(T('Receiver', 'Empfänger'), 35, 65), small(T('Live data', 'Livedaten'), 35, 105), small(T('Sensors', 'Sensoren'), 165, 25), small(T('free', 'frei'), 165, 65), small(T('XT60', 'XT60'), 165, 105),
]

export function testboard(wasm: ManifoldToplevel): { id: string; name: Name; count: number; solid: Manifold; turn: [number, number, number]; test?: boolean }[] {
  const { Manifold: M, CrossSection: C } = wasm, S = GRID.side
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => M.cube([x1 - x0, y1 - y0, z1 - z0]).translate(x0, y0, z0)
  const cyl = (r: number, z0: number, z1: number, x = 0, y = 0, n = 32) => M.cylinder(z1 - z0, r, r, n).translate(x, y, z0)
  const plate = (w: number, h: number, t: number, r = 4) => C.hull([-1, 1].flatMap(a => [-1, 1].map(b => C.circle(r, 32).translate(a * (w / 2 - r), b * (h / 2 - r))))).extrude(t)
  const pairs = (x: number, y: number) => [-1, 1].flatMap(a => [-1, 1].map((b): [number, number] => [a * x, b * y]))

  const at = Array.from({ length: S / GRID.step }, (_, i) => GRID.step * (i + 0.5))
  const holes = at.flatMap(x => at.map((y): [number, number] => {
    const f = FIELDS.find(f => Math.abs(x - f.x) === 15 && Math.abs(y - f.y) === 15)
    return f ? [f.x + (Math.sign(x - f.x) * f.d) / 2, f.y + (Math.sign(y - f.y) * f.d) / 2] : [x, y]
  }))
  const lines = [50, 100, 150].flatMap(k => [box(k - 0.4, k + 0.4, 6, S - 6, GRID.thick - 0.4, 9), box(6, S - 6, k - 0.4, k + 0.4, GRID.thick - 0.4, 9)])
  const board = plate(S, S, GRID.thick).translate(S / 2, S / 2, 0).subtract(M.union([...holes.flatMap(([x, y]) => [cyl(GRID.hole, -1, 9, x, y, 24), cyl(NUT.across / Math.sqrt(3), -1, NUT.deep, x, y, 6)]), ...lines]))

  // For everything without holes of its own: two cable ties or a sticky pad on the block. The ties lie sunk in the underside
  const holder = plate(50, 28, 3).add(plate(22, 24, 5, 2)).subtract(M.union([...[-7, 7].flatMap(y => [box(-13.4, 13.4, y - 2, y + 2, -1, 1.6), box(-13.4, -11.4, y - 2, y + 2, -1, 9), box(11.4, 13.4, y - 2, y + 2, -1, 9)]), cyl(GRID.hole, -1, 9, -20), cyl(GRID.hole, -1, 9, 20)]))
  // Motor from below with M3 x 8: 4 mm of plastic, 4 mm of thread. Longer screws can hit the winding
  const slots = (r: number, z0: number, z1: number) => M.union([45, 135, 225, 315].map(a => M.hull([cyl(r, z0, z1, 6.4), cyl(r, z0, z1, 11.4)]).rotate(0, 0, a)))
  const motor = plate(40, 40, 7.4).subtract(M.union([slots(1.65, -1, 9), slots(3.3, -1, 3.4), cyl(4, -1, 9), ...pairs(15, 15).flatMap(([x, y]) => [cyl(GRID.hole, -1, 9, x, y), cyl(3.4, 3, 9, x, y)])]))
  const link = plate(39, 79, 4).subtract(M.union([-15, -5, 5, 15].flatMap(x => [-35, -25, -15, -5, 5, 15, 25, 35].map(y => cyl(GRID.hole, -1, 9, x, y)))))
  return [
    { id: 'test-piece', test: true, count: 1, name: { en: 'Test piece, print it first', de: 'Prüfstück, zuerst drucken' }, solid: board.intersect(box(80, 120, 80, 120, -1, 9)), turn: [180, 0, 0] },
    { id: 'test-board', count: 1, name: { en: 'Board', de: 'Brett' }, solid: board, turn: [180, 0, 0] },
    { id: 'test-board-holder', count: 6, name: { en: 'Holder for small boards', de: 'Halter für kleine Platinen' }, solid: holder, turn: [0, 0, 0] },
    { id: 'test-board-motor', count: 4, name: { en: 'Motor holder', de: 'Motorhalter' }, solid: motor, turn: [180, 0, 0] },
    { id: 'test-board-link', count: 0, name: { en: 'Link between two boards, if you need more room', de: 'Verbinder für zwei Bretter, falls der Platz nicht reicht' }, solid: link, turn: [0, 0, 0] },
  ]
}

/** Where everything goes, as a drawing */
export function layout(L: (t: Text) => string): string {
  const S = GRID.side, o: string[] = [`<rect width="${S}" height="${S}" rx="4" fill="#e6e9ea" stroke="#15191b" stroke-width=".6"/>`]
  for (const k of [50, 100, 150]) o.push(`<path d="M${k} 6V194M6 ${k}H194" stroke="#aeb6b9" stroke-width=".8"/>`)
  for (let x = 5; x < S; x += 10) for (let y = 5; y < S; y += 10) o.push(`<circle cx="${x}" cy="${y}" r="1.8" fill="#fff" stroke="#aeb6b9" stroke-width=".3"/>`)
  for (const s of SPOTS) {
    const y = S - s.y, words = L(s.name).split(/(?= )/), size = Math.min(5, (s.w - 3) / (0.56 * Math.max(...words.map(w => w.trim().length))))
    o.push(`<rect x="${s.x - s.w / 2}" y="${y - s.h / 2}" width="${s.w}" height="${s.h}" fill="${s.holder ? '#fe3a04' : '#15191b'}"/>`)
    if (s.motor) o.push(`<circle cx="${s.x}" cy="${y}" r="14" fill="#15191b"/>`)
    for (const a of [-1, 1]) for (const b of s.hy ? [-1, 1] : [0]) o.push(`<circle cx="${s.x + a * s.hx}" cy="${y + b * s.hy}" r="1.5" fill="#fff"/>`)
    const lines = s.motor || words.length < 2 ? [L(s.name)] : words.map(w => w.trim())
    lines.forEach((t, i) => o.push(`<text x="${s.x}" y="${(y + 1.8 + (i - (lines.length - 1) / 2) * 6).toFixed(1)}" font-size="${(lines.length > 1 ? size : Math.min(5, size)).toFixed(1)}" font-weight="700" fill="#fff" text-anchor="middle">${t}</text>`))
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${S + 4} ${S + 4}" font-family="Archivo Variable, Archivo, Helvetica, Arial, sans-serif" role="img" aria-label="${L(T('Test board with all parts, seen from above', 'Lochbrett mit allen Teilen, von oben'))}">${o.join('')}</svg>`
}
