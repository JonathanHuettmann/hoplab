// SPDX-License-Identifier: GPL-3.0-or-later
// Puts as many printed parts as possible on each print bed and writes the beds as 3MF files. Units: mm.
import { strToU8 } from 'fflate'

export type Outline = [number, number][][] // rings of the shadow a part throws on the bed, holes included
export type Piece = { id: string; name: string; count: number; size: number[]; outline: Outline; hot?: boolean; walls?: number; infill?: number; supports?: boolean; brim?: boolean; grams: number; test?: boolean; colour?: string }
export type Spot = { piece: number; x: number; y: number; turn: number } // centre of the part, turned about it by degrees
/** test: the few small parts to print first, to see whether everything fits */
export type Plate = { test?: boolean; colour?: string; hot: boolean; tower?: boolean; spots: Spot[]; grams: number; height: number; used: number }
export type Bed = { bed: [number, number, number]; blocked?: [number, number, number, number]; tower?: [number, number, number, number]; centre?: boolean }

const CELL = 2 // mm, size of the squares everything is compared in
export const EDGE = 5 // mm, kept free around the bed for the outline a slicer prints first
const TOWER = 60 // mm, room for the tower a printer needs to change colours. Bambu Studio made it 36 x 33 mm with three colours on a P3C.
/** Its place at the back left */
export const towerOn = ([, by]: [number, number, number]): [number, number, number, number] => [EDGE, by - EDGE - TOWER, EDGE + TOWER, by - EDGE]
const TURNS = [0, 90, 45, 135, 180, 270, 225, 315]

type Mask = { w: number; h: number; rows: Uint32Array; words: number; area: number; cx: number; cy: number }

/** Squares a part covers, with half the gap added on every side */
function mask(outline: Outline, turn: number, gap: number): Mask {
  const a = turn * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), rings = outline.map(r => r.map(([x, y]) => [x * c - y * s, x * s + y * c]))
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const r of rings) for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  const m = gap / 2, w = Math.ceil((x1 - x0 + 2 * m) / CELL), h = Math.ceil((y1 - y0 + 2 * m) / CELL), cx = w * CELL / 2 - (x0 + x1) / 2, cy = h * CELL / 2 - (y0 + y1) / 2
  // Fine picture first (half a square), then every square near a covered point counts
  const F = CELL / 2, fw = w * 2, fh = h * 2, fine = new Uint8Array(fw * fh)
  for (let j = 0; j < fh; j++) {
    const y = (j + 0.5) * F - cy, cut: number[] = []
    for (const r of rings) for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; if ((p[1] > y) !== (q[1] > y)) cut.push(p[0] + (y - p[1]) / (q[1] - p[1]) * (q[0] - p[0])) }
    cut.sort((p, q) => p - q)
    for (let k = 0; k + 1 < cut.length; k += 2) for (let i = Math.max(0, Math.floor((cut[k] + cx) / F)); i <= Math.min(fw - 1, Math.floor((cut[k + 1] + cx) / F)); i++) fine[j * fw + i] = 1
  }
  // Thin walls can slip between two lines: mark the outline itself as well
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / (F / 2)))
    for (let k = 0; k < n; k++) { const x = Math.floor((p[0] + (q[0] - p[0]) * k / n + cx) / F), y = Math.floor((p[1] + (q[1] - p[1]) * k / n + cy) / F); if (x >= 0 && y >= 0 && x < fw && y < fh) fine[y * fw + x] = 1 }
  }
  const words = (w >> 5) + 2, rows = new Uint32Array(words * h), reach = Math.ceil(m / F), disc: [number, number][] = []
  for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) if (Math.hypot(Math.max(0, Math.abs(i) - 1), Math.max(0, Math.abs(j) - 1)) * F < m) disc.push([i, j])
  let area = 0
  for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) if (fine[j * fw + i]) {
    area++
    const inside = i > 0 && j > 0 && i < fw - 1 && j < fh - 1 && fine[j * fw + i - 1] && fine[j * fw + i + 1] && fine[(j - 1) * fw + i] && fine[(j + 1) * fw + i]
    for (const [dx, dy] of inside ? [[0, 0]] : disc) { const x = (i + dx) >> 1, y = (j + dy) >> 1; if (x >= 0 && y >= 0 && x < w && y < h) rows[y * words + (x >> 5)] |= 1 << (x & 31) }
  }
  return { w, h, rows, words, area: area * F * F, cx, cy }
}

/** First free place, from the front left. The squares of the bed are bits, so a whole row is compared at once. */
function place(bed: Uint32Array, words: number, W: number, H: number, m: Mask) {
  for (let y = 0; y + m.h <= H; y++) for (let x = 0; x + m.w <= W; x++) {
    const shift = x & 31, word = x >> 5
    let free = true
    for (let j = 0; free && j < m.h; j++) for (let k = 0; k < m.words; k++) {
      const v = m.rows[j * m.words + k]
      if (!v) continue
      const at = (y + j) * words + word + k
      if ((bed[at] & (v << shift)) || (shift && (bed[at + 1] & (v >>> (32 - shift))))) { free = false; break }
    }
    if (free) return [x, y]
  }
  return null
}
function mark(bed: Uint32Array, words: number, m: Mask, x: number, y: number) {
  const shift = x & 31, word = x >> 5
  for (let j = 0; j < m.h; j++) for (let k = 0; k < m.words; k++) {
    const v = m.rows[j * m.words + k]
    if (!v) continue
    const at = (y + j) * words + word + k
    bed[at] |= v << shift
    if (shift) bed[at + 1] |= v >>> (32 - shift)
  }
}

const ROOMY = 12 // mm, tried first: room for supports and brims
/** The parts of the test fit get a plate of their own, one copy each, then all others. split: a plate of its own for every colour.
    Parts move apart where that needs no further plate. */
export function arrange(pieces: Piece[], printer: Bed, gap: number, oneMaterial: boolean, split = false): { plates: Plate[]; tooLarge: number[] } {
  const spread = (p: Piece[], one: boolean) => { const tight = lay(p, printer, gap, one), wide = gap < ROOMY ? lay(p, printer, ROOMY, one) : tight; return wide.plates.length <= tight.plates.length && wide.tooLarge.length <= tight.tooLarge.length ? wide : tight }
  const first = lay(pieces.map(p => ({ ...p, count: p.test ? 1 : 0 })), { ...printer, tower: undefined }, gap, true), rest = pieces.map(p => p.test ? { ...p, count: p.count - 1 } : p)
  const groups = (split ? [...new Set(pieces.map(p => p.colour))] : [undefined]).map(colour => ({ colour, ...spread(split ? rest.map(p => p.colour === colour ? p : { ...p, count: 0 }) : rest, oneMaterial) }))
  return { plates: [...first.plates.map(p => ({ ...p, test: true })), ...groups.flatMap(g => g.plates.map(p => (split ? { ...p, colour: g.colour } : p)))], tooLarge: [...new Set([first, ...groups].flatMap(g => g.tooLarge))].sort((a, b) => a - b) }
}

/** Large parts first, each on the first plate with room. Small parts end up inside the rings of large ones. */
function lay(pieces: Piece[], printer: Bed, gap: number, oneMaterial: boolean): { plates: Plate[]; tooLarge: number[] } {
  const [bx, by, bz] = printer.bed, half = gap / 2, inset = EDGE - half
  const W = Math.floor((bx - 2 * inset) / CELL), H = Math.floor((by - 2 * inset) / CELL), words = (W >> 5) + 4
  type Laid = Plate & { grid: Uint32Array; full: Set<number> }
  const masks = pieces.map(p => TURNS.map(t => ({ t, m: mask(p.outline, t, gap) })).filter(q => q.m.w <= W && q.m.h <= H))
  // A few orders are tried, the one with the fewest plates wins. If two need the same number, the last plate should be nearly empty.
  const box = (i: number) => masks[i][0]?.m, sorts = [(i: number) => (box(i)?.w ?? 0) * (box(i)?.h ?? 0), (i: number) => Math.max(box(i)?.w ?? 0, box(i)?.h ?? 0), (i: number) => box(i)?.area ?? 0, (i: number) => (box(i)?.w ?? 0) + (box(i)?.h ?? 0)]
  const attempt = (first: (i: number) => number) => {
    const tooLarge: number[] = [], plates: Laid[] = []
    const fresh = (hot: boolean, tower = !hot && !!printer.tower) => {
      const grid = new Uint32Array(words * H)
      for (const zone of [printer.blocked, tower ? printer.tower : undefined]) if (zone) {
        const [x0, y0, x1, y1] = zone, lo = (v: number) => Math.max(0, Math.floor((v - half - inset) / CELL)), hi = (v: number, top: number) => Math.min(top, Math.ceil((v + half - inset) / CELL))
        for (let y = lo(y0); y < hi(y1, H); y++) for (let x = lo(x0); x < hi(x1, W); x++) grid[y * words + (x >> 5)] |= 1 << (x & 31)
      }
      const p = { hot, tower, spots: [], grams: 0, height: 0, used: 0, grid, full: new Set<number>() }
      plates.push(p); return p
    }
    const order = pieces.map((_, i) => i).filter(i => pieces[i].count > 0).sort((a, b) => first(b) - first(a) || pieces[b].size[2] - pieces[a].size[2])
    for (const i of order) {
      const p = pieces[i], hot = !oneMaterial && !!p.hot
      if (!masks[i].length || p.size[2] > bz) { tooLarge.push(i); continue }
      for (let n = 0; n < p.count; n++) {
        const put = (plate: (typeof plates)[number]) => {
          if (plate.hot !== hot || plate.full.has(i)) return false
          let best: { x: number; y: number; q: (typeof masks)[number][number]; top: number } | null = null
          for (const q of masks[i]) {
            const at = place(plate.grid, words, W, H, q.m)
            if (at && (!best || at[1] + q.m.h < best.top)) best = { x: at[0], y: at[1], q, top: at[1] + q.m.h }
          }
          if (!best) { plate.full.add(i); return false }
          const { x, y, q } = best
          mark(plate.grid, words, q.m, x, y)
          plate.spots.push({ piece: i, x: inset + x * CELL + q.m.cx, y: inset + y * CELL + q.m.cy, turn: q.t })
          plate.grams += p.grams; plate.height = Math.max(plate.height, p.size[2]); plate.used += q.m.area / (bx * by)
          return true
        }
        if (plates.some(put) || put(fresh(hot))) continue
        plates.pop()
        if (!hot && printer.tower && put(fresh(hot, false))) continue // too large beside the tower: a plate without one
        if (!hot && printer.tower) plates.pop()
        tooLarge.push(i); break
      }
    }
    return { tooLarge, plates }
  }
  const least = (l: ReturnType<typeof attempt>) => l.plates.length * 1000 + Math.min(999, ...l.plates.filter(p => !p.hot).map(p => p.spots.length))
  const { plates, tooLarge } = sorts.map(attempt).reduce((a, b) => least(b) < least(a) ? b : a)
  return { plates: plates.map(({ grid: _, full: __, ...p }) => p), tooLarge }
}

const xml = (s: string) => s.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!)
const n3 = (v: number) => String(Math.round(v * 1000) / 1000)

/** The files inside a 3MF: one plate with all its parts in place. Settings of single parts are understood by PrusaSlicer. */
export function threeMF(title: string, plate: Plate, pieces: Piece[], shapes: { positions: Float32Array; index: Uint32Array }[], printer: Bed): Record<string, Uint8Array> {
  const ids = [...new Set(plate.spots.map(s => s.piece))], out: string[] = [], ox = printer.centre ? printer.bed[0] / 2 : 0, oy = printer.centre ? printer.bed[1] / 2 : 0
  out.push('<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06">\n',
    '<metadata name="slic3rpe:Version3mf">1</metadata>\n', `<metadata name="Title">${xml(title)}</metadata>\n<metadata name="Application">HopLab</metadata>\n<metadata name="LicenseTerms">CERN-OHL-S-2.0</metadata>\n<resources>\n`)
  ids.forEach((i, k) => {
    const { positions: v, index: t } = shapes[i]
    out.push(`<object id="${k + 1}" name="${xml(pieces[i].name)}" type="model"><mesh><vertices>\n`)
    for (let a = 0; a < v.length; a += 3) out.push(`<vertex x="${n3(v[a])}" y="${n3(v[a + 1])}" z="${n3(v[a + 2])}"/>\n`)
    out.push('</vertices><triangles>\n')
    for (let a = 0; a < t.length; a += 3) out.push(`<triangle v1="${t[a]}" v2="${t[a + 1]}" v3="${t[a + 2]}"/>\n`)
    out.push('</triangles></mesh></object>\n')
  })
  out.push('</resources>\n<build>\n')
  for (const s of plate.spots) {
    const a = s.turn * Math.PI / 180, c = +Math.cos(a).toFixed(9), d = +Math.sin(a).toFixed(9)
    out.push(`<item objectid="${ids.indexOf(s.piece) + 1}" transform="${c} ${d} 0 ${-d} ${c} 0 0 0 1 ${n3(s.x - ox)} ${n3(s.y - oy)} 0" printable="1"/>\n`)
  }
  out.push('</build>\n</model>\n')
  const config = ids.map((i, k) => {
    const p = pieces[i], set = (key: string, value: string | number) => `  <metadata type="object" key="${key}" value="${value}"/>\n`
    return ` <object id="${k + 1}" instances_count="${plate.spots.filter(s => s.piece === i).length}">\n${set('name', xml(p.name))}${p.walls ? set('perimeters', p.walls) : ''}${p.infill ? set('fill_density', p.infill + '%') : ''}${p.supports ? set('support_material', 1) : ''}${p.brim ? set('brim_type', 'outer_only') + set('brim_width', 3) : ''}  <volume firstid="0" lastid="${shapes[i].index.length / 3 - 1}">\n   <metadata type="volume" key="name" value="${xml(p.name)}"/>\n   <metadata type="volume" key="volume_type" value="ModelPart"/>\n  </volume>\n </object>\n`
  }).join('')
  return {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(out.join('')),
    'Metadata/Slic3r_PE_model.config': strToU8(`<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${config}</config>\n`),
  }
}
