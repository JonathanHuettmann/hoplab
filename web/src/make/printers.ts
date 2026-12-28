// SPDX-License-Identifier: GPL-3.0-or-later
// 3D printers and slicers to choose from. Build volumes in mm, compared with the printer profiles of OrcaSlicer 2.5, P3C and H3C with those of Bambu Studio, December 2026.
import type { Text } from '../api'

/** blocked: rectangle the print head cannot use, from x, from y, to x, to y. centre: the zero point lies in the middle of the bed */
export type Printer = { id: string; maker: string; name: string; bed: [number, number, number]; blocked?: [number, number, number, number]; centre?: boolean }
const of = (maker: string, list: [string, number, number, number, Partial<Printer>?][]): Printer[] =>
  list.map(([name, x, y, z, more]) => ({ id: (maker + ' ' + name).toLowerCase().replace(/[^a-z0-9]+/g, '-'), maker, name, bed: [x, y, z], ...more }))

const CUTTER: Partial<Printer> = { blocked: [0, 0, 18, 28] }, RIGHT: Partial<Printer> = { blocked: [246, 0, 256, 20] }
export const PRINTERS: Printer[] = [
  ...of('Bambu Lab', [['A1 mini', 180, 180, 180], ['A1', 256, 256, 256], ['P1P', 256, 256, 250, CUTTER], ['P1S', 256, 256, 250, CUTTER], ['P2S', 256, 256, 256], ['P3C', 256, 256, 260], ['X1 Carbon', 256, 256, 250, CUTTER], ['X1E', 256, 256, 250, CUTTER],
    ['X2D', 256, 256, 256], ['A2L', 330, 320, 325], ['H2S', 340, 320, 340], ['H2D', 325, 320, 325], ['H2C', 325, 320, 325], ['H3C', 330, 320, 325]]),
  ...of('Prusa', [['MINI+', 180, 180, 180], ['MK3S+', 250, 210, 210], ['MK4S', 250, 210, 220], ['CORE One', 250, 220, 270], ['CORE One L', 300, 300, 330], ['XL', 360, 360, 360]]),
  ...of('Creality', [['Ender-3 V2', 220, 220, 250], ['Ender-3 V3', 220, 220, 250], ['Ender-3 V3 SE', 220, 220, 250], ['Ender-3 V3 Plus', 300, 300, 330], ['Ender-5 S1', 220, 220, 300], ['Hi', 260, 260, 300], ['K1C', 220, 220, 250], ['K1 Max', 300, 300, 300], ['K2', 260, 260, 260], ['K2 Pro', 300, 300, 300], ['K2 Plus', 350, 350, 350]]),
  ...of('Anycubic', [['Kobra 2', 220, 220, 250], ['Kobra 3', 250, 250, 260], ['Kobra S1', 250, 250, 250], ['Kobra X', 260, 260, 260], ['Kobra S1 Max', 350, 350, 350], ['Kobra 3 Max', 418, 418, 500]]),
  ...of('Elegoo', [['Neptune 4', 230, 230, 265], ['Neptune 4 Plus', 325, 325, 385], ['Neptune 4 Max', 426, 426, 480], ['Centauri Carbon', 256, 256, 256, RIGHT], ['Centauri Carbon 2', 256, 256, 256, RIGHT]]),
  ...of('Flashforge', [['Adventurer 5M', 220, 220, 220, { centre: true }], ['AD5X', 220, 220, 220], ['Creator 5', 256, 256, 256]]),
  ...of('Qidi', [['Q1 Pro', 245, 240, 240], ['Q2', 270, 270, 256, { blocked: [0, 0, 11, 16] }], ['X-Plus 4', 305, 302, 280], ['X-Max 3', 325, 325, 315]]),
  ...of('Sovol', [['SV06', 220, 220, 250], ['SV06 Plus', 300, 300, 340], ['SV08', 350, 350, 345], ['SV08 Max', 500, 500, 500]]),
  ...of('Snapmaker', [['U1', 270, 270, 270]]),
  ...of('Artillery', [['M1 Pro', 260, 260, 260], ['Sidewinder X4 Pro', 240, 250, 260], ['Sidewinder X4 Plus', 300, 310, 400]]),
  ...of('UltiMaker', [['S5', 330, 240, 300]]),
  ...of('AnkerMake', [['M5', 235, 235, 250], ['M5C', 220, 220, 250]]),
  ...of('Voron', [['0.1', 120, 120, 120], ['2.4 or Trident, 250', 250, 250, 225], ['2.4 or Trident, 300', 300, 300, 250], ['2.4 or Trident, 350', 350, 350, 250]]),
]

export type Slicer = { id: string; name: string; url: string; settings: boolean; open: Text }
const T = (en: string, de: string): Text => ({ en, de })
export const SLICERS: Slicer[] = [
  { id: 'bambu', name: 'Bambu Studio', url: 'https://bambulab.com/en/download/studio', settings: false, open: T('Open the file and confirm that only the shapes are loaded. The parts keep their places. Set the parts with a star by hand.', 'Datei öffnen und bestätigen, dass nur die Formen geladen werden. Die Teile behalten ihren Platz. Teile mit Stern von Hand einstellen.') },
  { id: 'orca', name: 'OrcaSlicer', url: 'https://www.orcaslicer.com', settings: false, open: T('Open the file and confirm that only the shapes are loaded. The parts keep their places. Set the parts with a star by hand.', 'Datei öffnen und bestätigen, dass nur die Formen geladen werden. Die Teile behalten ihren Platz. Teile mit Stern von Hand einstellen.') },
  { id: 'prusa', name: 'PrusaSlicer', url: 'https://www.prusa3d.com/prusaslicer/', settings: true, open: T('Open the file. Walls, infill, supports and brims of the parts with a star are already set.', 'Datei öffnen. Wände, Füllung, Stützen und Ränder der Teile mit Stern sind schon eingestellt.') },
  { id: 'cura', name: 'UltiMaker Cura', url: 'https://ultimaker.com/software/ultimaker-cura/', settings: false, open: T('Not tested by us. Open the file as models. Set the parts with a star by hand with "Per model settings".', 'Von uns nicht getestet. Datei als Modelle öffnen. Teile mit Stern von Hand unter "Einstellungen pro Objekt" einstellen.') },
]
