// SPDX-License-Identifier: GPL-3.0-or-later
// Print plates: choose a printer and a slicer, see all parts laid out, download one file per plate.
import { useMemo, useState, useSyncExternalStore } from 'react'
import { useLang } from '../lang'
import { Num } from '../Inspect'
import { COLOURS, roleOf, ROLES, type Colours } from '../colours'
import { arrange, threeMF, towerOn, type Bed, type Outline, type Piece } from './plates'
import { PRINTERS, SLICERS } from './printers'
import { pack, type Made, type Part } from './workshop'

const KEY = 'hoplab-printer'
type Choice = { printer: string; size: [number, number, number]; slicer: string; gap: number; one: boolean; colours: 'split' | 'mixed' | 'one' }
const usual: Choice = { printer: 'bambu-lab-p2s', size: [220, 220, 250], slicer: 'bambu', gap: 4, one: false, colours: 'split' }
const recall = (): Choice => { try { return { ...usual, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return usual } }
// Rocket and test board share one choice
let choice = recall()
const watching = new Set<() => void>()
const useChoice = () => useSyncExternalStore(f => { watching.add(f); return () => { watching.delete(f) } }, () => choice)
const path = (o: Outline) => o.map(r => 'M' + r.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L') + 'Z').join('')
const save = (name: string, data: Uint8Array<ArrayBuffer>, type: string) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

/** small: without the settings, they are on the page already */
export function Plates({ parts, file, colours = COLOURS, chosen, choose = () => {}, small = false }: { parts: (Part & { made: Made })[]; file: string; colours?: Colours; chosen?: string; choose?: (id: string) => void; small?: boolean }) {
  const { L, N } = useLang(), picked = useChoice(), c = small ? { ...picked, one: false, colours: 'one' as const } : picked, [busy, setBusy] = useState(false), [error, setError] = useState('')
  const set = (p: Partial<Choice>) => { const n = { ...c, ...p }; choice = n; watching.forEach(f => f()); try { localStorage.setItem(KEY, JSON.stringify(n)) } catch { /* private mode */ } }
  const printer = PRINTERS.find(p => p.id === c.printer), frame: Bed = printer ?? { bed: c.size }, bed: Bed = c.colours === 'mixed' ? { ...frame, tower: towerOn(frame.bed) } : frame, slicer = SLICERS.find(s => s.id === c.slicer) ?? SLICERS[0]
  const pieces: Piece[] = useMemo(() => parts.map(p => ({ id: p.id, name: p.name.en, count: p.count, size: p.made.size, outline: p.made.outline, hot: p.hot, walls: p.walls, infill: p.infill, supports: p.supports, brim: p.brim, test: p.test, grams: p.made.grams, colour: colours[roleOf(p.id)] })), [parts, colours.body, colours.accent, colours.inner])
  const { plates, tooLarge } = useMemo(() => arrange(pieces, bed, c.gap, c.one, c.colours === 'split'), [pieces, c.printer, c.size, c.gap, c.one, c.colours])
  const [bx, by, bz] = bed.bed, special = (i: number) => !!(pieces[i].walls || pieces[i].supports || pieces[i].brim)
  // The test fit has a name, the others are numbered
  const tests = plates.filter(p => p.test).length, no = (i: number) => i - tests + 1, label = (i: number) => plates[i].test ? L('Passprobe', 'Test fit') : `${L('Platte', 'Plate')} ${no(i)}`, title = (i: number) => plates[i].test ? 'test fit' : `plate ${no(i)}${plates[i].colour ? ' ' + ROLES.filter(([r]) => colours[r] === plates[i].colour).map(([, t]) => t.en.toLowerCase()).join(' and ') : ''}`
  const plate = (i: number) => pack(threeMF(`${file}, ${title(i)}`, plates[i], pieces, parts.map(p => p.made.shape), bed))
  const run = async (job: () => Promise<void>) => { setBusy(true); setError(''); try { await job() } catch (e) { setError(String(e)) } finally { setBusy(false) } }
  const all = () => run(async () => { const out: Record<string, Uint8Array> = {}; for (let i = 0; i < plates.length; i++) out[plates[i].test ? '0-test-fit.3mf' : title(i).replace(/ /g, '-') + '.3mf'] = await plate(i); save(file + ' plates.zip', await pack(out), 'application/zip') })
  const makers = [...new Set(PRINTERS.map(p => p.maker))], total = plates.reduce((s, p) => s + p.spots.length, 0)

  return <div className="plates">
    <div className="section-head"><h3>{small && printer ? L(`Druckplatten für ${printer.maker} ${printer.name}`, `Print plates for ${printer.maker} ${printer.name}`) : L('Druckplatten', 'Print plates')}</h3><button disabled={busy || !plates.length} onClick={all}>{L('Alle Platten laden (ZIP)', 'Download all plates (ZIP)')}</button></div>
    {!small && <div className="plate-setup">
      <label className="field" htmlFor="printer">{L('Drucker', 'Printer')}<select id="printer" value={printer ? c.printer : ''} onChange={e => set({ printer: e.target.value })}>
        {makers.map(m => <optgroup key={m} label={m}>{PRINTERS.filter(p => p.maker === m).map(p => <option key={p.id} value={p.id}>{p.maker} {p.name}</option>)}</optgroup>)}
        <option value="">{L('Anderer Drucker', 'Another printer')}</option></select></label>
      {!printer && ([L('Breite', 'Width'), L('Tiefe', 'Depth'), L('Höhe', 'Height')]).map((t, k) => <Num key={k} id={'bed' + k} label={t} unit="mm" min={100} max={1000} step={5} value={c.size[k]} onChange={v => set({ size: c.size.map((o, i) => i === k ? v : o) as Choice['size'] })} />)}
      <label className="field" htmlFor="slicer">{L('Slicer', 'Slicer')}<select id="slicer" value={slicer.id} onChange={e => set({ slicer: e.target.value })}>{SLICERS.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <Num id="plate-gap" label={L('Abstand', 'Spacing')} unit="mm" min={2} max={15} step={1} value={c.gap} onChange={gap => set({ gap })} />
      <label className="switch"><input type="checkbox" checked={c.one} onChange={e => set({ one: e.target.checked })} /><span>{L('Alles aus ASA, ABS oder PC drucken', 'Print everything in ASA, ABS or PC')}</span></label>
      <label className="field" htmlFor="plate-colours">{L('Farben', 'Colours')}<select id="plate-colours" value={c.colours} onChange={e => set({ colours: e.target.value as Choice['colours'] })}>
        <option value="split">{L('Jede auf eigene Platten', 'Each on its own plates')}</option><option value="mixed">{L('Gemischt, mit Reinigungsturm', 'Mixed, with a prime tower')}</option><option value="one">{L('Alles in einer Farbe', 'Everything in one colour')}</option></select></label>
    </div>}
    <p>{plates.length === 1 ? L(`${total} Teile auf einer Platte.`, `${total} parts on one plate.`) : L(`${total} Teile auf ${plates.length} Platten.`, `${total} parts on ${plates.length} plates.`)} {L(slicer.open)} <a href={slicer.url} target="_blank" rel="noreferrer">{slicer.name}</a></p>
    {tooLarge.length > 0 && <p className="problem">{L(`Zu groß für diesen Drucker (${N(bx)} × ${N(by)} × ${N(bz)} mm): `, `Too large for this printer (${N(bx)} × ${N(by)} × ${N(bz)} mm): `)}{tooLarge.map(i => L(parts[i].name)).join(', ')}</p>}
    {error && <p className="problem">{error}</p>}
    <ol className="plate-list">{plates.map((p, i) => { const kinds = [...new Set(p.spots.map(s => s.piece))], odd = kinds.filter(special); return <li key={i}>
      <svg viewBox={`-2 -2 ${bx + 4} ${by + 4}`} role="img" aria-label={`${label(i)} ${L('von oben', 'from above')}`}>
        <rect className="bed" width={bx} height={by} />
        <g transform={`matrix(1 0 0 -1 0 ${by})`}>{bed.blocked && <rect className="blocked" x={bed.blocked[0]} y={bed.blocked[1]} width={bed.blocked[2] - bed.blocked[0]} height={bed.blocked[3] - bed.blocked[1]} />}{bed.tower && p.tower && <rect className="blocked" x={bed.tower[0]} y={bed.tower[1]} width={bed.tower[2] - bed.tower[0]} height={bed.tower[3] - bed.tower[1]}><title>{L('Reinigungsturm', 'Prime tower')}</title></rect>}
          {p.spots.map((s, k) => <path key={k} className={(special(s.piece) ? 'special' : '') + (pieces[s.piece].id === chosen ? ' on' : '')} fillRule="evenodd" d={path(pieces[s.piece].outline)} transform={`translate(${s.x} ${s.y}) rotate(${s.turn})`} onClick={() => choose(pieces[s.piece].id)}><title>{L(parts[s.piece].name)}</title></path>)}</g>
      </svg>
      <div className="plate-head"><b>{p.colour && <i style={{ background: p.colour }} />}{label(i)}{p.colour && <small>{ROLES.filter(([r]) => colours[r] === p.colour).map(([, t]) => L(t)).join(', ')}</small>}</b><button disabled={busy} onClick={() => run(async () => save(`${file} ${title(i)}.3mf`, await plate(i), 'model/3mf'))} aria-label={L(`${label(i)} laden`, `Download ${label(i)}`)}>3MF</button></div>
      {p.test && <p>{L('Zuerst drucken. Wenn alles passt, den Rest.', 'Print this first. If everything fits, print the rest.')}</p>}
      <small>{p.spots.length === 1 ? L('1 Teil', '1 part') : L(`${p.spots.length} Teile`, `${p.spots.length} parts`)}, {N(p.grams)} g, {L('bis', 'up to')} {N(p.height)} mm {L('hoch', 'high')}, {p.hot || c.one ? L('ASA, ABS oder PC', 'ASA, ABS or PC') : 'PETG'}</small>
      {odd.length > 0 && <ul className="odd">{odd.map(k => <li key={k}>* {L(parts[k].name)}: {[pieces[k].walls && L(`${pieces[k].walls} Wände, ${pieces[k].infill ?? 25} % Füllung`, `${pieces[k].walls} walls, ${pieces[k].infill ?? 25} % infill`), pieces[k].supports && L('mit Stützen', 'with supports'), pieces[k].brim && L('mit Rand (Brim) 3 mm', 'with a 3 mm brim')].filter(Boolean).join(', ')}</li>)}</ul>}
    </li> })}</ol>
    {c.colours === 'mixed' && <p className="quiet">{L('Die markierte Ecke bleibt frei. Den Turm im Slicer dorthin schieben. Eigene Platten je Farbe sind schneller und machen weniger Abfall.', 'The marked corner stays free. Move the tower there in your slicer. Plates of their own for every colour are faster and waste less.')}</p>}
    {!small && <p className="quiet">{L('Grundeinstellung: 0,2 mm Schichten, 3 Wände, 25 % Füllung. Eine volle Platte spart Zeit, aber ein Fehldruck kostet alle Teile darauf. Maße der Drucker ohne Gewähr.', 'Basic settings: 0.2 mm layers, 3 walls, 25 % infill. A full plate saves time, but a failed print costs every part on it. Printer sizes without guarantee.')}</p>}
  </div>
}
