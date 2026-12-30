// SPDX-License-Identifier: GPL-3.0-or-later
// Make: from the project to a shopping list, files for the 3D printer, building guide and wiring plan.
import { coloursOf } from '../colours'
import { useEffect, useMemo, useState } from 'react'
import { strToU8 } from 'fflate'
import type { HopPart, Info, Plan, Project } from '../api'
import { useLang } from '../lang'
import { Num } from '../Inspect'
import { kitOf, moduleName, partOf } from '../project'
import { Printing } from '../Printing'
import { Issues } from '../ui'
import { defaults } from './cad'
import { antennas, csv, GROUPS, guideOf, payloadOf, shopping, template, type Group } from './plan'
import { booklet, GuideView, markdown, pictures } from './Guide'
import { ignition, parameters, plan as wiringPlan } from './wiring'
import { hatchGuide, hatchShopping } from './hatchGuide'
import { Outputs } from './outputs'
import { Plates } from './PrintPlates'
import { Solder } from './Solder'
import { Preview } from './Preview'
import { layout } from './testboard'
import { order, pack, prefer, useBoard, useJob } from './workshop'

const BOARD = ['sensor-board-qtpy.uf2', 'sensor-board-pico.uf2', 'THIRD-PARTY.txt']

function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
/** Prints a page of its own, so that only the booklet ends up on the paper */
function printBooklet(html: string) {
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; f.srcdoc = html
  f.onload = () => { f.contentWindow!.onafterprint = () => f.remove(); f.contentWindow!.focus(); f.contentWindow!.print() }
  document.body.append(f)
}
const HAVE = 'hoplab-have'
const loadHave = () => { try { return new Set<string>(JSON.parse(localStorage.getItem(HAVE) ?? '[]')) } catch { return new Set<string>() } }

/** One tab at a time. The address keeps it: #make/shop */
type Tab = 'guide' | 'print' | 'shop' | 'electronics'
const tabOf = (): Tab => (['print', 'shop', 'electronics'] as const).find(t => location.hash === '#make/' + t) ?? 'guide'

export function Make({ id, project, change, info, plan }: { id: string; project: Project; change: (p: Partial<Project>) => void; info: Info; plan: Plan | null }) {
  const { L, N, lang } = useLang()
  const settings = { ...defaults, ...project.make }, set = (p: Partial<typeof settings>) => change({ make: { ...settings, ...p } })
  const [error, setError] = useState(''), [chosen, setChosenId] = useState('nose'), setChosen = (id: string) => { setChosenId(id); prefer(id) }, [have, setHave] = useState(loadHave), [busy, setBusy] = useState('')
  const job = useJob(), [tab, setTab] = useState(tabOf), board = useBoard(tab === 'print')
  useEffect(() => { const f = () => setTab(tabOf()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])

  const kit = kitOf(info.parts, project.rocket)
  const modules = project.payload.map((p, i) => ({ part: partOf(info.parts, p), i })).filter((m): m is { part: HopPart; i: number } => !!m.part)
  const wanted = order(project, info), ready = !!job?.design && job.key === wanted?.key && job.done === job.design.parts.length
  if (project.rocket.engine) return <div className="concept">
    <p className="tag-experiment">{L('Experiment, nur Simulation', 'Experiment, simulation only')}</p>
    <h1>{L('Für diese Rakete gibt es noch keinen Bauplan', 'There is no build plan for this rocket yet')}</h1>
    <p>{L('Das regelbare Triebwerk ist ein Konzept, niemand hat es gebaut. Deshalb gibt es weder Druckteile noch eine Einkaufsliste.', 'The throttled engine is a concept, nobody has built it. So there are no printed parts and no shopping list.')}</p>
    <p>{L('Lachgas unter Druck kann explodieren. Gebaut und getestet wird so etwas nur mit Fachleuten auf einem richtigen Prüfstand.', 'Nitrous oxide under pressure can explode. Something like this is only built and tested with experts on a proper test stand.')}</p>
    <p><a className="button" href="https://github.com/JonathanHuettmann/hoplab/tree/main/engines/hybrid-80n" target="_blank" rel="noreferrer">{L('Zeichnung und offene Fragen', 'Drawing and open questions')}</a></p>
    <p className="quiet">{L('Druckteile gibt es für die Rakete mit Feststoffmotor. Den Antrieb wechselst du unter ', 'Printed parts exist for the rocket with a solid motor. Change the drive in ')}<a href="#build">{L('Bauen', 'Build')}</a>.</p></div>
  if (!wanted) return <div className="make"><p className="problem">{L('Der Rakete fehlt ein Teil. Wähle es unter Bauen aus.', 'The rocket lacks a part. Choose it in Build.')}</p></div>
  // While a change is computed, the last design stays on the page
  const ok = job?.design && { ...job.design, parts: job.design.parts.map((p, i) => ({ ...p, made: job.key === wanted.key ? job.made[i] : undefined })) }
  const total = ok?.parts.length ?? 0, done = job?.key === wanted.key ? job.done : 0, failed = error || job?.failed
  const grams = ready ? ok!.parts.reduce((s, p) => s + p.made!.grams * p.count, 0) : undefined, pieces = ok?.parts.reduce((s, p) => s + p.count, 0) ?? 0
  const bay = !!wanted.rocket.hatch // of the kilometre rocket only the payload bay can be built
  const items = !ok ? [] : bay ? hatchShopping(ok.rods, grams) : shopping(project, kit, modules.map(m => ({ part: m.part, name: moduleName(project.payload, m.i, m.part, L) })), settings, ok.parts, ok.rods, grams)
  const built = job?.design, named = modules.map(m => ({ part: m.part, name: moduleName(project.payload, m.i, m.part, L) })), sensors = bay ? [] : modules.filter(m => m.part.driver)
  // The guide starts over only when the rocket or the payload changes, not with every part that is computed
  const guideKey = built ? JSON.stringify([job.key, project.rocket, named.map(n => [n.part.id, n.name]), settings, lang]) : ''
  const made = useMemo(() => !built || !wanted ? null : bay ? { guide: hatchGuide(built.parts, built.rods), payload: payloadOf(kit, named, project.rocket), twoPairs: false } : guideOf(project, kit, wanted.rocket, settings, built, named), [guideKey, built])
  const printed = useMemo(() => ready ? job!.design!.parts.map((p, i) => ({ ...p, made: job!.made[i]! })) : [], [job, ready])
  const circuit = made && !bay ? wiringPlan(made.payload, made.twoPairs, L, lang === 'de') : ''
  const spark = ignition(L), outputs = payloadOf(kit, named, project.rocket).outputs
  const own = bay ? [] : modules.filter((m, i) => m.part.model && modules.findIndex(x => x.part.id === m.part.id) === i)
  const missing = items.filter(i => !have.has(i.id) && i.group !== 'launch'), sums = new Map<string, number>()
  for (const i of missing) if (i.price) sums.set(i.price.currency, (sums.get(i.price.currency) ?? 0) + i.price.amount * i.count)
  const open = missing.filter(i => !i.price).length
  const toggle = (id: string) => { const n = new Set(have); n.has(id) ? n.delete(id) : n.add(id); setHave(n); try { localStorage.setItem(HAVE, JSON.stringify([...n])) } catch { /* private mode */ } }
  const money = (v: number, c: string) => v.toLocaleString(lang, { style: 'currency', currency: c })
  const current = ok?.parts.find(p => p.id === chosen) ?? ok?.parts[0]
  const file = (project.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'hoplab')

  const all = async () => {
    if (!ok || !ready) return
    setBusy(L('Wird gepackt ...', 'Packing ...'))
    try {
      const files: Record<string, Uint8Array> = {}
      for (const p of ok.parts) files[`print/${p.count}x ${p.id}.stl`] = p.made!.file
      for (const m of own) { const r = await fetch(`/api/parts/${m.part.id}/model`); if (r.ok) files[`print/${m.part.id}.stl`] = new Uint8Array(await r.arrayBuffer()) }
      if (sensors.length) for (const f of BOARD) { const r = await fetch('/api/firmware/' + f); if (!r.ok) throw new Error(f); files['sensor-board/' + f] = new Uint8Array(await r.arrayBuffer()) }
      files['shopping-list.csv'] = strToU8(csv(items, have, L))
      if (!bay) files['drill-template.svg'] = strToU8(template(settings, ok.drill, ok.door))
      files['igniter-circuit.svg'] = strToU8(spark)
      if (settings.antenna && !bay) files['antennas.svg'] = strToU8(antennas(settings))
      if (made) {
        files['building-guide.html'] = strToU8(booklet(project.name, made.guide, await pictures(made.guide, job!.design!, job!.made, drawing), circuit, made.payload, L, lang))
        files['building-guide.md'] = strToU8(markdown(project.name, made.guide, L) + `\n## ${L('Druckteile', 'Printed parts')}\n\n${ok.parts.map(p => `- ${p.count} x ${p.id}.stl: ${L(p.name)}${p.note ? '. ' + L(p.note) : ''}`).join('\n')}\n`)
        if (!bay) { files['wiring-plan.svg'] = strToU8(circuit); files['flight-controller.parm'] = strToU8(parameters(made.payload, made.twoPairs)) }
      }
      files['LICENCE.txt'] = strToU8(`Printed parts, drill template, building guide and wiring plan were made with HopLab, https://github.com/JonathanHuettmann/hoplab

Copyright the HopLab contributors. This source describes Open Hardware and is licensed under the CERN-OHL-S v2.
You may redistribute and modify it and make products using it under the terms of the CERN-OHL-S v2 (https://cern.ch/cern-ohl).
It is distributed WITHOUT ANY EXPRESS OR IMPLIED WARRANTY, INCLUDING OF MERCHANTABILITY, SATISFACTORY QUALITY AND FITNESS FOR A PARTICULAR PURPOSE.
Source location: https://github.com/JonathanHuettmann/hoplab (web/src/make)

Not included: your project file, which is yours, 3D models of imported parts, which keep their own licence, and the sensor board program, which is GPL-3.0-or-later.
`)
      files[file + '.hoplab.json'] = strToU8(JSON.stringify(project, null, 2))
      download(file + ' build plan.zip', await pack(files), 'application/zip')
    } catch (e) { setError(String(e)) } finally { setBusy('') }
  }
  const drawing = (n: number, of: number) => setBusy(L(`Bilder, ${n} von ${of}`, `Pictures, ${n} of ${of}`))
  const paper = async () => {
    if (!made || !job?.design || !ready) return
    setBusy(L('Wird vorbereitet ...', 'Preparing ...'))
    try { printBooklet(booklet(project.name, made.guide, await pictures(made.guide, job.design, job.made, drawing), circuit, made.payload, L, lang)) } catch (e) { setError(String(e)) } finally { setBusy('') }
  }

  const errors = plan?.report.issues.filter(i => i.level === 'error') ?? []
  return <div className="make">
    <header className="make-head">
      <div><h1>{bay ? L('Nutzlastfach mit Seitenklappe', 'Payload bay with side hatch') : L('Bauplan', 'Build plan')}</h1>
        {ok && <p>{grams === undefined ? L(`${N(pieces)} Druckteile. Noch zu kaufen: `, `${N(pieces)} printed pieces. Still to buy: `) : L(`${N(pieces)} Druckteile, zusammen etwa ${N(grams)} g. Noch zu kaufen: `, `${N(pieces)} printed pieces, about ${N(grams)} g together. Still to buy: `)}<b>{[...sums].map(([c, v]) => money(v, c)).join(' + ') || money(0, 'EUR')}</b>{open > 0 && L(`, dazu ${open} Posten ohne Preis`, `, plus ${open} items without a price`)}.</p>}</div>
      <div className="make-actions">{tab === 'guide' && made && job?.design && <button disabled={!ready || !!busy} onClick={paper}>{L('Als PDF oder auf Papier', 'As PDF or on paper')}</button>}<button className="primary" disabled={!ready || !!busy} onClick={all}>{busy ? busy : ready || failed ? L('Alles herunterladen (ZIP)', 'Download everything (ZIP)') : ok ? L(`Druckdateien: ${done} von ${total}`, `Print files: ${done} of ${total}`) : L('Wird vorbereitet ...', 'Preparing ...')}</button></div>
    </header>
    {bay && <p className="note"><b>{L('Von der Kilometer-Rakete gibt es bisher nur dieses Fach zum Bauen. ', 'Of the kilometre rocket only this bay can be built so far. ')}</b>{L('So kannst du das Aussetzen am Boden testen. Der Rest ist ein Entwurf mit geschätzten Massen: Zuerst muss die kleine Rakete echt fliegen und landen.', 'It lets you test the release on the ground. The rest is a design with estimated masses: the small rocket has to fly and land for real first.')}</p>}
    <nav className="make-tabs" aria-label={L('Fertigen', 'Make')}>{([['guide', L('Bauanleitung', 'Building guide')], ['print', L('3D-Druck', '3D printing')], ['shop', L('Einkaufsliste', 'Shopping list')], ['electronics', L('Löten und Elektronik', 'Soldering and electronics')]] as const).map(([t, name]) => <a key={t} href={'#make/' + t} aria-current={t === tab ? 'page' : undefined}>{name}{t === 'shop' && missing.length > 0 && <small>{L(`${missing.length} offen`, `${missing.length} open`)}</small>}</a>)}</nav>
    {errors.length > 0 && <Issues list={errors} />}
    {failed && <p className="problem">{L('Das hat nicht geklappt: ', 'That did not work: ')}{failed}</p>}
    {!ok && !failed && <Printing text={L('Bauplan wird vorbereitet ...', 'Preparing the build plan ...')} />}

    {ok && <>
      {tab === 'print' && <><section className="make-print" id="print">
        <p className="note"><b>{L('Entwurf 0.1: ', 'Draft 0.1: ')}</b>{L('Die Druckteile sind am Rechner auf Passung geprüft, aber noch nie gedruckt oder belastet worden. Druckt zuerst ein kleines Teil zur Probe. Preise vom Dezember 2026.', 'The printed parts have been checked for fit on the computer, but nobody has printed or loaded them yet. Print a small part first as a test. Prices from December 2026.')}</p>
        <div className="print-grid">
          <ul className="print-list">{ok.parts.map(p => <li key={p.id}><button aria-pressed={p === current} onClick={() => setChosen(p.id)}><b>{p.count} × {L(p.name)}</b><small>{p.made ? `${p.made.size.map(v => N(v)).join(' × ')} mm, ${N(p.made.grams, p.made.grams < 10 ? 1 : 0)} g` : L('wird berechnet ...', 'being computed ...')}</small></button>
            <button className="icon" disabled={!p.made} onClick={() => download(p.id + '.stl', p.made!.file as Uint8Array<ArrayBuffer>, 'model/stl')} aria-label={L('STL laden: ', 'Download STL: ') + L(p.name)}>STL</button></li>)}
            {own.map(m => <li key={m.part.id}><span><b>{L(m.part.name)}</b><small>{L('Modell aus dem Teil', 'model that comes with the part')}</small></span><a className="icon" href={`/api/parts/${m.part.id}/model`} download={m.part.id + '.stl'}>STL</a></li>)}</ul>
          <div className="print-show"><div className="part-stage"><Preview shape={current?.made?.shape} name={current ? L(current.name) : ''} />
            {current && !current.made && !failed && <Printing text={L('Druckdateien werden berechnet', 'Computing the print files')} done={done} of={total} />}</div>{current?.note && <p>{L(current.note)}</p>}</div>
          <div className="fit"><h3>{L('Maße des Rumpfrohrs', 'Size of the body tube')}</h3>
            {bay && <p className="quiet">{L('Außen 98 mm.', '98 mm outside.')}</p>}
            {!bay && <Num id="tube" label={L('Außen', 'Outside')} unit="mm" min={68} max={76} step={0.1} value={settings.tube} onChange={tube => set({ tube })} />}
            <Num id="wall" label={L('Wand', 'Wall')} unit="mm" min={0.5} max={2} step={0.1} value={settings.wall} onChange={wall => set({ wall })} />
            <Num id="gap" label={L('Spiel', 'Play')} unit="mm" min={0} max={0.6} step={0.05} value={settings.gap} onChange={gap => set({ gap })} />
            {!bay && <>
            <label className="switch"><input type="checkbox" checked={settings.printTube} onChange={e => set({ printTube: e.target.checked })} /><span>{L('Rohr auch drucken', 'Print the tube too')}</span></label>
            <label className="field" htmlFor="antenna">{L('Antennen auf dem Rohr', 'Antennas on the tube')}<select id="antenna" value={settings.antenna ?? ''} onChange={e => set({ antenna: (e.target.value || undefined) as typeof settings.antenna })}><option value="">{L('keine', 'none')}</option><option value="868">868 MHz</option><option value="2440">2.4 GHz</option></select></label>
            <p className="quiet">{L('Miss dein Rohr nach, alle Teile passen sich an. Ein gedrucktes Rohr ist rund doppelt so schwer wie Pappe.', 'Measure your tube, all parts follow. A printed tube is about twice as heavy as cardboard.')}</p>
            <button disabled={job?.key !== wanted.key} onClick={() => download('drill-template.svg', template(settings, ok.drill, ok.door), 'image/svg+xml')}>{L('Bohrschablone laden', 'Download drill template')}</button>
            {settings.antenna && <button onClick={() => download('antennas.svg', antennas(settings), 'image/svg+xml')}>{L('Antennenschablone laden', 'Download antenna template')}</button>}</>}</div>
        </div>
        {ready ? <Plates parts={printed} file={file} colours={coloursOf(project)} chosen={current?.id} choose={setChosen} /> : null}
      </section>

      {!bay && <section id="desk"><div className="section-head"><h2>{L('Lochbrett', 'Test board')}</h2><a className="button" href="/test-board.zip" download>{L('Einzelne Teile laden (STL)', 'Download single parts (STL)')}</a></div>
        <div className="desk"><div className="desk-plan" dangerouslySetInnerHTML={{ __html: layout(L) }} />
          <div><p>{L('Erst auf dem Tisch, dann in der Rakete: Hier liegt die ganze Elektronik offen, fest verschraubt und gut erreichbar.', 'First on the desk, then in the rocket: all electronics lie open here, screwed down and easy to reach.')}</p>
            <ul><li>{L('200 x 200 mm, Löcher für M3 alle 10 mm, unten Taschen für Muttern.', '200 x 200 mm, holes for M3 every 10 mm, pockets for nuts below.')}</li>
              <li>{L('Zuerst das kleine Prüfstück drucken: Mutter und Motorregler probieren.', 'Print the small test piece first: try a nut and the motor controller.')}</li>
              <li>{L('PETG, 0,2 mm Schichten, ohne Stützen. Für das Brett reichen 2 Wände und 15 % Füllung. Kein Filament mit Carbon, es leitet Strom.', 'PETG, 0.2 mm layers, no supports. 2 walls and 15 % infill are enough for the board. No filament with carbon, it conducts.')}</li>
              <li>{L('Der Akku liegt daneben, nicht darauf.', 'The battery lies beside it, not on it.')}</li></ul>
            <p className="warning"><b>{L('Nie mit Propellern. ', 'Never with propellers. ')}</b>{L('Dafür gibt es den Prüfstand unter Messen.', 'That is what the thrust stand in Measure is for.')}</p>
            <p><a href="https://github.com/JonathanHuettmann/hoplab/blob/main/docs/test-board.md" target="_blank" rel="noreferrer">{L('Anleitung (Englisch)', 'Guide')}</a></p></div></div>
        {board && <Plates small parts={board.filter(p => p.count > 0)} file="Test board" />}</section>}
      </>}

      {tab === 'shop' && <section id="shop"><p className="quiet">{L('Hake ab, was du schon hast. Preise vom Dezember 2026.', 'Tick off what you already have. Prices from December 2026.')}</p>
        <button className="csv" onClick={() => download(file + ' shopping list.csv', csv(items, have, L), 'text/csv')}>{L('Als Tabelle (CSV)', 'As a table (CSV)')}</button> <button className="csv" onClick={() => print()}>{L('Auf Papier', 'On paper')}</button>
        <table className="shop"><thead><tr><th>{L('Da', 'Have')}</th><th>{L('Menge', 'Number')}</th><th>{L('Teil', 'Item')}</th><th>{L('Preis', 'Price')}</th></tr></thead>
          {(Object.keys(GROUPS) as Group[]).map(g => { const list = items.filter(i => i.group === g); return list.length > 0 && <tbody key={g}><tr className="group"><th colSpan={4}>{L(GROUPS[g])}</th></tr>
            {list.map(i => <tr key={i.id} className={have.has(i.id) ? 'done' : ''}><td><input type="checkbox" checked={have.has(i.id)} onChange={() => toggle(i.id)} aria-label={L('schon da: ', 'already have: ') + L(i.name)} /></td><td>{i.count}</td>
              <td>{i.url ? <a href={i.url} target="_blank" rel="noreferrer">{L(i.name)}</a> : L(i.name)}{i.note && <small>{L(i.note)}</small>}</td><td>{i.price ? money(i.price.amount * i.count, i.price.currency) : ''}</td></tr>)}</tbody> })}
        </table></section>}

      {tab === 'guide' && made && job?.design && <section id="guide">
        {ready ? <GuideView key={guideKey} keep={id} guide={made.guide} design={job.design} made={job.made} payload={made.payload} /> : <div className="guide-wait"><Printing text={L('Die Bilder entstehen mit den Druckteilen', 'The pictures are made with the printed parts')} done={done} of={total} /></div>}</section>}

      {tab === 'electronics' && <>
      {made && !bay && <details className="fold" id="wiring" open><summary>{L('Verkabelungsplan', 'Wiring plan')}</summary><p className="actions"><span><button onClick={() => download('wiring-plan.svg', circuit, 'image/svg+xml')}>{L('Zeichnung laden (SVG)', 'Download drawing (SVG)')}</button> <button onClick={() => download('flight-controller.parm', parameters(made.payload, made.twoPairs), 'text/plain')}>{L('Einstellungen für ArduPilot', 'Settings for ArduPilot')}</button></span></p>
        <p className="warning"><b>{L('Achtung: ', 'Careful: ')}</b>{L('Bei den 8-poligen Steckern von Motorregler und Flugregler sind Plus und Minus vertauscht. Nie mit einem geraden Kabel verbinden.', 'On the 8-pin plugs of motor controller and flight controller plus and minus are swapped. Never join them with a straight cable.')}</p>
        <div className="circuit" dangerouslySetInnerHTML={{ __html: circuit }} />
        <p className="quiet">{L('Gelesen aus Fotos und Anleitungen der Hersteller, noch nicht nachgebaut. Vor dem ersten Strom jede Leitung mit dem Multimeter prüfen.', 'Read from photos and manuals of the makers, not built yet. Check every line with a multimeter before the first power-up.')}</p></details>}
      {made && <details className="fold" id="solder" open={bay}><summary>{L('So lötest du', 'How to solder')}</summary><Solder payload={made.payload} /></details>}
      <details className="fold" id="outputs"><summary>{L('Was schaltet was', 'What switches what')}</summary>
        <p className="quiet">{L('Alles, was die Software auf der Rakete auslöst. Grün: konstruiert. Gelb: noch nicht konstruiert. Rot: gesperrt.', 'Everything the software sets off on the rocket. Green: designed. Yellow: not designed yet. Red: locked.')}</p>
        <Outputs project={project} outputs={outputs} /></details>
      <details className="fold" id="ignition"><summary>{L('Zündkreis', 'Igniter circuit')}</summary><p className="actions"><button onClick={() => download('igniter-circuit.svg', spark, 'image/svg+xml')}>{L('Zeichnung laden (SVG)', 'Download drawing (SVG)')}</button></p>
        <div className="circuit" dangerouslySetInnerHTML={{ __html: spark }} />
        <p className="quiet"><a href="https://github.com/JonathanHuettmann/hoplab/blob/main/docs/ignition.md" target="_blank" rel="noreferrer">{L('Erklärung und Testplan (Englisch)', 'Explanation and test plan')}</a></p></details>
      {sensors.length > 0 && <details className="fold" id="board"><summary>{L('Programm für die Sensorplatine', 'Program for the sensor board')}</summary><p>{L('Boot-Taste halten, USB einstecken, Datei auf das neue Laufwerk ziehen.', 'Hold the boot button, plug in USB, drag the file onto the new drive.')}</p><p className="files">{BOARD.slice(0, 2).map(f => <a key={f} href={'/api/firmware/' + f} download={f}>{f}</a>)}</p></details>}
      </>}
    </>}
  </div>
}
