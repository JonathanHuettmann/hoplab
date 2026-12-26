// SPDX-License-Identifier: GPL-3.0-or-later
// Make: from the project to a shopping list, files for the 3D printer and building steps.
import { useState } from 'react'
import { strToU8 } from 'fflate'
import type { HopPart, Info, Plan, Project, Text } from '../api'
import { useLang } from '../lang'
import { Num } from '../Inspect'
import { kitOf, moduleName } from '../project'
import { Printing } from '../Printing'
import { Issues } from '../ui'
import { defaults } from './cad'
import { antennas, csv, GROUPS, shopping, steps, template, type Group } from './plan'
import { Preview } from './Preview'
import { order, pack, prefer, useJob } from './workshop'

const BOARD = ['sensor-board-qtpy.uf2', 'sensor-board-pico.uf2', 'THIRD-PARTY.txt']

function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
const HAVE = 'hoplab-have'
const loadHave = () => { try { return new Set<string>(JSON.parse(localStorage.getItem(HAVE) ?? '[]')) } catch { return new Set<string>() } }

export function Make({ project, change, info, plan }: { project: Project; change: (p: Partial<Project>) => void; info: Info; plan: Plan | null }) {
  const { L, N, lang } = useLang()
  const settings = { ...defaults, ...project.make }, set = (p: Partial<typeof settings>) => change({ make: { ...settings, ...p } })
  const [error, setError] = useState(''), [chosen, setChosenId] = useState('nose'), setChosen = (id: string) => { setChosenId(id); prefer(id) }, [have, setHave] = useState(loadHave), [busy, setBusy] = useState(false)
  const job = useJob()

  const kit = kitOf(info.parts, project.rocket)
  const modules = project.payload.map((p, i) => ({ part: info.parts.find(x => x.kind === 'payload' && x.id === p.module), i })).filter((m): m is { part: HopPart; i: number } => !!m.part)
  const wanted = order(project, info), ready = !!job?.design && job.key === wanted?.key && job.done === job.design.parts.length
  if (project.rocket.airframe && !project.rocket.engine) return <div className="concept">
    <p className="tag-experiment">{L('Nur Simulation', 'Simulation only')}</p>
    <h1>{L('Für diese Rakete gibt es noch keinen Bauplan', 'There is no build plan for this rocket yet')}</h1>
    <p>{L('Die Kilometer-Rakete ist ein Entwurf mit geschätzten Massen. Zuerst muss die kleine Rakete echt fliegen und landen.', 'The kilometre rocket is a design with estimated masses. The small rocket has to fly and land for real first.')}</p>
    <p className="quiet">{L('Druckteile gibt es für die Standard-Rakete. Wechseln kannst du unter ', 'Printed parts exist for the standard rocket. Switch to it in ')}<a href="#build">{L('Bauen', 'Build')}</a>.</p></div>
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
  const items = ok ? shopping(project, kit, modules.map(m => ({ part: m.part, name: moduleName(project.payload, m.i, m.part, L) })), settings, ok.parts, ok.rods, grams) : []
  // Outputs are numbered through the payload like in wiring.Compile, four at most
  const outputs = modules.flatMap(m => m.part.outputs.map(o => ({ module: { en: moduleName(project.payload, m.i, m.part, L), de: moduleName(project.payload, m.i, m.part, L) }, output: o.name })))
    .concat(kit.camera?.outputs.map(o => ({ module: { en: 'Both cameras', de: 'Beide Kameras' }, output: o.name })) ?? []).slice(0, 4)
  const sensors = modules.filter(m => m.part.driver).map(m => ({ name: moduleName(project.payload, m.i, m.part, L), driver: m.part.driver! }))
  const guide = ok ? steps(project, settings, ok.parts, outputs, ok.drill, sensors) : []
  const own = modules.filter((m, i) => m.part.model && modules.findIndex(x => x.part.id === m.part.id) === i)
  const missing = items.filter(i => !have.has(i.id) && i.group !== 'launch'), sums = new Map<string, number>()
  for (const i of missing) if (i.price) sums.set(i.price.currency, (sums.get(i.price.currency) ?? 0) + i.price.amount * i.count)
  const open = missing.filter(i => !i.price).length
  const toggle = (id: string) => { const n = new Set(have); n.has(id) ? n.delete(id) : n.add(id); setHave(n); try { localStorage.setItem(HAVE, JSON.stringify([...n])) } catch { /* private mode */ } }
  const money = (v: number, c: string) => v.toLocaleString(lang, { style: 'currency', currency: c })
  const current = ok?.parts.find(p => p.id === chosen) ?? ok?.parts[0]
  const file = (project.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'hoplab')

  const all = async () => {
    if (!ok || !ready) return
    setBusy(true)
    try {
      const files: Record<string, Uint8Array> = {}
      for (const p of ok.parts) files[`print/${p.count}x ${p.id}.stl`] = p.made!.file
      for (const m of own) { const r = await fetch(`/api/parts/${m.part.id}/model`); if (r.ok) files[`print/${m.part.id}.stl`] = new Uint8Array(await r.arrayBuffer()) }
      if (sensors.length) for (const f of BOARD) { const r = await fetch('/api/firmware/' + f); if (!r.ok) throw new Error(f); files['sensor-board/' + f] = new Uint8Array(await r.arrayBuffer()) }
      files['shopping-list.csv'] = strToU8(csv(items, have, L))
      files['drill-template.svg'] = strToU8(template(settings, ok.drill))
      if (settings.antenna) files['antennas.svg'] = strToU8(antennas(settings))
      files['building-steps.md'] = strToU8(`# ${project.name}\n\n${guide.map((s, i) => `## ${i + 1}. ${L(s.title)}\n\n${s.text.map(t => L(t)).join('\n\n')}`).join('\n\n')}\n\n## ${L('Druckteile', 'Printed parts')}\n\n${ok.parts.map(p => `- ${p.count} x ${p.id}.stl: ${L(p.name)}${p.note ? '. ' + L(p.note) : ''}`).join('\n')}\n`)
      files['LICENCE.txt'] = strToU8(`Printed parts, drill template and building steps were made with HopLab, https://github.com/JonathanHuettmann/hoplab

Copyright the HopLab contributors. This source describes Open Hardware and is licensed under the CERN-OHL-S v2.
You may redistribute and modify it and make products using it under the terms of the CERN-OHL-S v2 (https://cern.ch/cern-ohl).
It is distributed WITHOUT ANY EXPRESS OR IMPLIED WARRANTY, INCLUDING OF MERCHANTABILITY, SATISFACTORY QUALITY AND FITNESS FOR A PARTICULAR PURPOSE.
Source location: https://github.com/JonathanHuettmann/hoplab (web/src/make)

Not included: your project file, which is yours, 3D models of imported parts, which keep their own licence, and the sensor board program, which is GPL-3.0-or-later.
`)
      files[file + '.hoplab.json'] = strToU8(JSON.stringify(project, null, 2))
      download(file + ' build plan.zip', await pack(files), 'application/zip')
    } catch (e) { setError(String(e)) } finally { setBusy(false) }
  }

  const errors = plan?.report.issues.filter(i => i.level === 'error') ?? []
  return <div className="make">
    <header className="make-head">
      <div><h1>{L('Bauplan', 'Build plan')}</h1>
        {ok && <p>{grams === undefined ? L(`${N(pieces)} Druckteile. Noch zu kaufen: `, `${N(pieces)} printed pieces. Still to buy: `) : L(`${N(pieces)} Druckteile, zusammen etwa ${N(grams)} g. Noch zu kaufen: `, `${N(pieces)} printed pieces, about ${N(grams)} g together. Still to buy: `)}<b>{[...sums].map(([c, v]) => money(v, c)).join(' + ') || money(0, 'EUR')}</b>{open > 0 && L(`, dazu ${open} Posten ohne Preis`, `, plus ${open} items without a price`)}.</p>}</div>
      <div className="make-actions"><button className="primary" disabled={!ready || busy} onClick={all}>{busy ? L('Wird gepackt ...', 'Packing ...') : ready || failed ? L('Alles herunterladen (ZIP)', 'Download everything (ZIP)') : ok ? L(`Druckdateien: ${done} von ${total}`, `Print files: ${done} of ${total}`) : L('Wird vorbereitet ...', 'Preparing ...')}</button><button onClick={() => print()}>{L('Drucken', 'Print')}</button></div>
    </header>
    <p className="note"><b>{L('Entwurf 0.1: ', 'Draft 0.1: ')}</b>{L('Die Druckteile sind am Rechner auf Passung geprüft, aber noch nie gedruckt oder belastet worden. Druckt zuerst eine Platte zur Probe. Preise vom 24.12.2026.', 'The printed parts have been checked for fit on the computer, but nobody has printed or loaded them yet. Print one deck first as a test. Prices from 24 December 2026.')}</p>
    {errors.length > 0 && <Issues list={errors} />}
    {failed && <p className="problem">{L('Das hat nicht geklappt: ', 'That did not work: ')}{failed}</p>}
    {!ok && !failed && <Printing text={L('Bauplan wird vorbereitet ...', 'Preparing the build plan ...')} />}

    {ok && <>
      <section className="make-print"><h2>{L('3D-Druck', '3D printing')}</h2>
        <div className="print-grid">
          <ul className="print-list">{ok.parts.map(p => <li key={p.id}><button aria-pressed={p === current} onClick={() => setChosen(p.id)}><b>{p.count} × {L(p.name)}</b><small>{p.made ? `${p.made.size.map(v => N(v)).join(' × ')} mm, ${N(p.made.grams, p.made.grams < 10 ? 1 : 0)} g` : L('wird berechnet ...', 'being computed ...')}</small></button>
            <button className="icon" disabled={!p.made} onClick={() => download(p.id + '.stl', p.made!.file as Uint8Array<ArrayBuffer>, 'model/stl')} aria-label={L('STL laden: ', 'Download STL: ') + L(p.name)}>STL</button></li>)}
            {own.map(m => <li key={m.part.id}><span><b>{L(m.part.name)}</b><small>{L('Modell aus dem Teil', 'model that comes with the part')}</small></span><a className="icon" href={`/api/parts/${m.part.id}/model`} download={m.part.id + '.stl'}>STL</a></li>)}</ul>
          <div className="print-show"><div className="part-stage"><Preview shape={current?.made?.shape} name={current ? L(current.name) : ''} />
            {current && !current.made && !failed && <Printing text={L('Druckdateien werden berechnet', 'Computing the print files')} done={done} of={total} />}</div>{current?.note && <p>{L(current.note)}</p>}</div>
          <div className="fit"><h3>{L('Maße des Rumpfrohrs', 'Size of the body tube')}</h3>
            <Num id="tube" label={L('Außen', 'Outside')} unit="mm" min={68} max={76} step={0.1} value={settings.tube} onChange={tube => set({ tube })} />
            <Num id="wall" label={L('Wand', 'Wall')} unit="mm" min={0.5} max={2} step={0.1} value={settings.wall} onChange={wall => set({ wall })} />
            <Num id="gap" label={L('Spiel', 'Play')} unit="mm" min={0} max={0.6} step={0.05} value={settings.gap} onChange={gap => set({ gap })} />
            <label className="switch"><input type="checkbox" checked={settings.printTube} onChange={e => set({ printTube: e.target.checked })} /><span>{L('Rohr auch drucken', 'Print the tube too')}</span></label>
            <label className="field" htmlFor="antenna">{L('Antennen auf dem Rohr', 'Antennas on the tube')}<select id="antenna" value={settings.antenna ?? ''} onChange={e => set({ antenna: (e.target.value || undefined) as typeof settings.antenna })}><option value="">{L('keine', 'none')}</option><option value="868">868 MHz</option><option value="2440">2.4 GHz</option></select></label>
            <p className="quiet">{L('Miss dein Rohr nach, alle Teile passen sich an. Ein gedrucktes Rohr ist rund doppelt so schwer wie Pappe.', 'Measure your tube, all parts follow. A printed tube is about twice as heavy as cardboard.')}</p>
            <button disabled={job?.key !== wanted.key} onClick={() => download('drill-template.svg', template(settings, ok.drill), 'image/svg+xml')}>{L('Bohrschablone laden', 'Download drill template')}</button>
            {settings.antenna && <button onClick={() => download('antennas.svg', antennas(settings), 'image/svg+xml')}>{L('Antennenschablone laden', 'Download antenna template')}</button>}</div>
        </div></section>

      <section><h2>{L('Einkaufsliste', 'Shopping list')}</h2>
        <button className="csv" onClick={() => download(file + ' shopping list.csv', csv(items, have, L), 'text/csv')}>{L('Als Tabelle (CSV)', 'As a table (CSV)')}</button>
        <table className="shop"><thead><tr><th>{L('Da', 'Have')}</th><th>{L('Menge', 'Number')}</th><th>{L('Teil', 'Item')}</th><th>{L('Preis', 'Price')}</th></tr></thead>
          {(Object.keys(GROUPS) as Group[]).map(g => { const list = items.filter(i => i.group === g); return list.length > 0 && <tbody key={g}><tr className="group"><th colSpan={4}>{L(GROUPS[g])}</th></tr>
            {list.map(i => <tr key={i.id} className={have.has(i.id) ? 'done' : ''}><td><input type="checkbox" checked={have.has(i.id)} onChange={() => toggle(i.id)} aria-label={L('schon da: ', 'already have: ') + L(i.name)} /></td><td>{i.count}</td>
              <td>{i.url ? <a href={i.url} target="_blank" rel="noreferrer">{L(i.name)}</a> : L(i.name)}{i.note && <small>{L(i.note)}</small>}</td><td>{i.price ? money(i.price.amount * i.count, i.price.currency) : ''}</td></tr>)}</tbody> })}
        </table></section>

      <section><h2>{L('Zusammenbau', 'Building steps')}</h2>
        <ol className="steps">{guide.map((s, i) => <li key={i}><h3>{L(s.title)}</h3>{s.text.map((t: Text, k) => <p key={k}>{L(t)}</p>)}
          {s.title.en === 'Sensor board' && <p className="files">{BOARD.slice(0, 2).map(f => <a key={f} href={'/api/firmware/' + f} download={f}>{f}</a>)}</p>}</li>)}</ol></section>
    </>}
  </div>
}
