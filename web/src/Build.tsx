// SPDX-License-Identifier: GPL-3.0-or-later
import { coloursOf, ROLES } from './colours'
import { useEffect, useRef, useState } from 'react'
import { importPart, post, type HopPart, type Info, type Plan, type Project, type Text } from './api'
import { Inspect, type Selection } from './Inspect'
import { useLang } from './lang'
import { isDesign } from './OpenRocket'
import { matches } from './PartPicker'
import { ENGINE, freeId, HIGH, highParts, kitOf, partOf, towerOf, moduleName, variant } from './project'
import { removeModule } from './rules'
import { Choice, Figure, Issues, Mark, Panel } from './ui'
import { View } from './View'

const PLACES: Record<HopPart['kind'], Text> = {
  payload: { de: 'liegt jetzt unter Module.', en: 'now listed under Modules.' }, 'solid-motor': { de: 'liegt jetzt unter Feststoffmotor.', en: 'now listed under Solid motor.' },
  battery: { de: 'liegt jetzt unter Akku.', en: 'now listed under Battery.' }, 'propeller-drive': { de: 'liegt jetzt unter Propeller.', en: 'now listed under Propellers.' }, legs: { de: 'liegt jetzt unter Landebeine.', en: 'now listed under Landing legs.' },
}

const CATEGORIES: Record<string, Text> = {
  air: { de: 'Luft und Wetter', en: 'Air and weather' }, motion: { de: 'Bewegung', en: 'Motion' }, light: { de: 'Licht und Wärmebild', en: 'Light and thermal' }, position: { de: 'Ort und Abstand', en: 'Position and distance' },
  measure: { de: 'Messtechnik', en: 'Measuring' }, camera: { de: 'Kameras', en: 'Cameras' }, signal: { de: 'Licht- und Tonsignal', en: 'Beacons and beepers' }, experiment: { de: 'Experimente', en: 'Experiments' }, satellite: { de: 'Kleinsatelliten', en: 'Small satellites' },
}

export function Build({ readyMade, design, project, change, info, plan, reload, flown }: { flown: { done: number; passed: number; running: boolean } | null; readyMade: () => void; design: (f: File) => void; project: Project; change: (p: Partial<Project>) => void; info: Info; plan: Plan | null; reload: () => void }) {
  const { L, N } = useLang()
  const [cutaway, setCutaway] = useState(true), [selected, setSelected] = useState<Selection>('bay'), [open, setOpen] = useState(false)
  const c = project.rocket, r = plan?.report, kind = variant(c), high = kind === HIGH, bay = high ? info.highBay : c.tallBay ? info.tallBay : info.bay
  const payloads = info.parts.filter(p => p.kind === 'payload'), modules = payloads.filter(p => p.category !== 'camera' || c.engine) // cameras have a ring of their own
  // A part that is not on this computer stays visible, so it can be imported or removed
  const paint = coloursOf(project)
  const mods = project.payload.map(p => partOf(payloads, p) ?? { kind: 'payload', id: p.module, version: '', name: { de: 'Fehlt: ' + p.module, en: 'Missing: ' + p.module }, about: { de: '', en: '' }, color: '#b3261e', mass: 0, height: 0, own: false, library: false, outputs: [], signals: [], settings: [] } satisfies HopPart)
  const [query, setQuery] = useState(''), [category, setCategory] = useState('')
  const offered = modules.filter(p => (!category || p.category === category) && matches(query, L(p.name), L(p.about), ...p.signals.map(s => L(s.name))))
  const move = (i: number, d: number) => { const p = [...project.payload]; [p[i], p[i + d]] = [p[i + d], p[i]]; change({ payload: p }) }
  const usedH = mods.reduce((s, m) => s + m.height, 0), usedM = mods.reduce((s, m, i) => s + (project.payload[i].mass ?? m.mass), 0)

  const [drag, setDrag] = useState(false), [news, setNews] = useState<{ ok: boolean; text: string }[]>([])
  const picker = useRef<HTMLInputElement>(null), small = useRef<Partial<typeof c>>(undefined)
  const bring = async (files: File[]) => {
    const drawn = files.find(isDesign)
    if (drawn) return design(drawn)
    const out: typeof news = []
    for (const f of files) try {
      for (const p of await importPart(f)) out.push({ ok: true, text: L(p.name) + ': ' + L(PLACES[p.kind]) })
    } catch (e) { out.push({ ok: false, text: f.name + ': ' + (e as Error).message }) }
    setNews(out); reload()
  }
  const drop = async (p: HopPart) => {
    if (!confirm(L(`${L(p.name)} aus deiner Teilesammlung löschen?`, `Delete ${L(p.name)} from your parts?`))) return
    try { await post('parts/remove', { id: p.id }); setNews([]) } catch (e) { setNews([{ ok: false, text: (e as Error).message }]) }
    reload()
  }
  const add = (m: HopPart) => { const uid = freeId('m', project.payload.map(p => p.uid)); change({ payload: [...project.payload, { uid, module: m.id }], ...(m.category === 'satellite' && !high && { rocket: { ...c, tallBay: true } }) }); setSelected('m:' + uid) }
  const title = (i: number) => moduleName(project.payload, i, mods[i], L), mass = (...places: string[]) => N(r?.parts.filter(p => places.includes(p.place)).reduce((s, p) => s + p.mass, 0) ?? 0)
  // Keep the selected part in view in the list, wherever it was selected
  const tree = useRef<HTMLUListElement>(null)
  useEffect(() => { tree.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }) }, [selected])
  const row = (id: Selection, name: string, m: string, color?: string) => <button aria-current={selected === id || undefined} onClick={() => setSelected(id)}>{color && <i style={{ background: color }} />}<span>{name}</span><small>{m} g</small></button>
  const own = info.parts.filter(p => p.own)
  const kit = kitOf(info.parts, c), folds = !!kind && (kit.legs?.legs?.folds ?? 0) > 0
  // Each rocket needs parts of its own size. Those of the standard one come back when you return to it.
  const drive = (to: string) => {
    if (to === kind) return
    if (!high) small.current = { motor: c.motor, count: c.count, stages: c.stages, battery: c.battery, drive: c.drive, legs: folds ? undefined : c.legs }
    const parts = to === HIGH ? { ...highParts, count: 1, stages: undefined, fins: true } : high ? small.current ?? { motor: 'd9', count: 1, battery: undefined, drive: undefined, legs: undefined } : !to && folds ? { legs: undefined } : {}
    change({ rocket: { ...c, ...parts, engine: to === ENGINE ? ENGINE : undefined, airframe: to === HIGH ? HIGH : undefined } })
    setSelected(to === ENGINE ? 'engine' : to === HIGH ? 'body' : 'motor')
  }

  return <div className={'build' + (drag ? ' dropping' : '')} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true) } }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false) }} onDrop={e => { e.preventDefault(); setDrag(false); bring([...e.dataTransfer.files]) }}>
    <View project={project} info={info} look={{ config: c, kit, modules: mods.filter(m => m.height > 0), ids: project.payload.filter((_, i) => mods[i].height > 0).map(p => 'm:' + p.uid), cutaway }} guides={r && { cg: r.cg }} selected={selected} pick={setSelected} legs={folds && !open ? 0 : 1} arms={high && !open ? 0 : 1} />
    <div className="cut"><label className="switch"><input type="checkbox" checked={cutaway} onChange={e => setCutaway(e.target.checked)} /><span>{L('Hineinsehen', 'See inside')}</span></label>
      {(folds || high) && <label className="switch"><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} /><span>{high ? L('Ausgeklappt', 'Unfolded') : L('Beine ausgeklappt', 'Legs open')}</span></label>}</div>

    <Panel title={L('Aufbau', 'Structure')} className="left">
      <button className="ready-made" onClick={readyMade}>{L('Fertige Raketen', 'Ready-made rockets')}</button>
      <Choice label={L('Bauart', 'Airframe')} value={kind} onChange={drive} options={[{ value: '', label: L('Standard', 'Standard'), note: '30-200 m' }, { value: HIGH, label: L('Kilometer', 'Kilometre'), note: '1 km' }, { value: ENGINE, label: L('Regelbar', 'Throttled'), note: '10-100 m' }]} />
      <ul className="tree" ref={tree}>
        <li>{row('body', L('Rumpf und Spitze', 'Body and nose'), mass('body'))}</li>
        {!c.engine && <li>{row('cameras', L('Kameras', 'Cameras'), mass('cameras'))}</li>}
        <li>{row('bay', L('Nutzlastfach', 'Payload bay'), mass('bay', 'module'))}
          {mods.length > 0 && <ul>{mods.map((m, i) => ({ m, i })).reverse().map(({ m, i }) => <li key={project.payload[i].uid}>{row('m:' + project.payload[i].uid, title(i), N(project.payload[i].mass ?? m.mass), m.color)}</li>)}</ul>}</li>
        <li>{row('parachute', L('Notfallschirm', 'Emergency parachute'), mass('parachute'))}</li>
        <li>{row('electronics', L('Bordelektronik', 'Electronics'), mass('electronics'))}</li>
        <li>{row('battery', L('Akku', 'Battery'), mass('battery'))}</li>
        {c.engine ? <>
          <li>{row('tank', L('Tank und Ventile', 'Tank and valves'), mass('tank'))}</li>
          <li>{row('engine', L('Triebwerk', 'Engine'), mass('engine'))}</li>
        </> : <>
          <li>{row('propellers', L('Propeller', 'Propellers'), mass('propellers'))}</li>
          <li>{row('motor', L('Feststoffmotor', 'Solid motor'), mass('motor'))}</li>
          <li>{row('fins', L('Heckflossen', 'Tail fins'), mass('fins'))}</li>
        </>}
        <li>{row('legs', L('Landebeine', 'Landing legs'), mass('legs'))}</li>
        {high && <li><button aria-current={selected === 'pad' || undefined} onClick={() => setSelected('pad')}><span>{L('Startturm', 'Launch tower')}</span><small>{N(towerOf(c).rail, 1)} m</small></button></li>}
      </ul>
      <fieldset className="paint"><legend>{L('Farben', 'Colours')}</legend>{ROLES.map(([r, t]) => <label key={r}><input type="color" value={paint[r]} onChange={e => change({ colours: { ...paint, [r]: e.target.value } })} />{L(t)}</label>)}</fieldset>
      <details open={news.length > 0 || info.partProblems.length > 0 || undefined}><summary>{L('Eigene Teile importieren', 'Import your own parts')}{own.length > 0 && ` (${own.length})`}</summary><div className="more">
      <button className="import" onClick={() => picker.current?.click()}><b>{L('Datei wählen oder hier ablegen', 'Choose a file or drop it here')}</b><small>{L('Teil als .zip oder part.json, Motor als .eng, Entwurf aus OpenRocket als .ork', 'Part as .zip or part.json, motor as .eng, design from OpenRocket as .ork')}</small></button>
      <input ref={picker} id="import" type="file" multiple hidden accept=".zip,.json,.eng,.ork" onChange={e => { bring([...(e.target.files ?? [])]); e.target.value = '' }} />
      <div role="status">{news.map((n, i) => <p key={i} className={n.ok ? 'ok-line' : 'problem'}>{n.ok && <Mark kind="good" />}{n.text}</p>)}</div>
      {own.length > 0 && <ul className="own">{own.map(p => <li key={p.id}><span>{L(p.name)}<small>{[p.author, p.license].filter(Boolean).join(', ') || L('eigenes Teil', 'your part')}</small></span>
        <button className="icon" onClick={() => drop(p)} aria-label={L('Löschen', 'Delete') + ': ' + L(p.name)}>×</button></li>)}</ul>}
      {info.partProblems.map(p => <p key={p} className="problem">{p}</p>)}
        <p className="quiet">{L('Jedes Teil ist ein Ordner mit einer part.json. Motorkurven gibt es bei thrustcurve.org im Format RASP.', 'Every part is a folder with a part.json. Thrust curves in RASP format are available at thrustcurve.org.')}</p><code>{info.partDir}</code></div></details>
    </Panel>

    <Inspect {...{ project, change, info, plan, mods, selected }} select={setSelected} bay={<>
      <div className="bay-row">
        <div className={'bay' + (usedH > bay.height ? ' over' : '')} aria-hidden="true">
          {mods.map((m, i) => <div key={project.payload[i].uid} style={{ height: (m.height / Math.max(usedH, bay.height)) * 100 + '%', background: m.color }} />)}
        </div>
        <ol className="stack" reversed>
          {mods.map((m, i) => ({ m, i })).reverse().map(({ m, i }) => <li key={project.payload[i].uid}>
            <i style={{ background: m.color }} /><button className="link" onClick={() => setSelected('m:' + project.payload[i].uid)}>{title(i)}<small>{N(project.payload[i].mass ?? m.mass)} g, {N(m.height)} mm</small></button>
            <button className="icon" disabled={i === mods.length - 1} onClick={() => move(i, 1)} aria-label={L('Nach oben', 'Move up') + ': ' + title(i)}>↑</button>
            <button className="icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label={L('Nach unten', 'Move down') + ': ' + title(i)}>↓</button>
            <button className="icon" onClick={() => change(removeModule(project, project.payload[i].uid))} aria-label={L('Entfernen', 'Remove') + ': ' + title(i)}>×</button>
          </li>)}
          {!mods.length && <li className="none">{L('Leer. Module stehen darunter.', 'Empty. Modules are listed below.')}</li>}
        </ol>
      </div>
      <p className="usage"><span className={usedM > bay.mass ? 'over' : ''}>{N(usedM)} {L('von', 'of')} {N(bay.mass)} g</span><span className={usedH > bay.height ? 'over' : ''}>{N(usedH)} {L('von', 'of')} {N(bay.height)} mm</span></p>
      {high ? <p>{L('Ein Kleinsatellit (CanSat) verlässt das Fach kurz vor dem Gipfel durch die Seitenklappe. Die Spitze bleibt an der Rakete.', 'A small satellite (CanSat) leaves the bay through the side hatch just before the top. The nose stays on the rocket.')}</p> : <label className="switch"><input type="checkbox" checked={!!project.rocket.tallBay} onChange={e => change({ rocket: { ...project.rocket, tallBay: e.target.checked } })} /><span>{L(`Hohes Fach für Kleinsatelliten (CanSat), bis ${N(info.tallBay.mass)} g`, `Tall bay for small satellites (CanSat), up to ${N(info.tallBay.mass)} g`)}</span></label>}
      {!kind && <label className="switch"><input type="checkbox" checked={!!c.clearBay} onChange={e => change({ rocket: { ...c, clearBay: e.target.checked || undefined } })} /><span>{L('Fenster aus klarer Folie, die Nutzlast bleibt sichtbar', 'Windows of clear film, the payload stays visible')}</span></label>}
      <h3>{L('Modul hinzufügen', 'Add a module')}</h3>
      <div className="find">
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} aria-label={L('Module durchsuchen', 'Search modules')} placeholder={L(`${modules.length} Module durchsuchen`, `Search ${modules.length} modules`)} />
        <select value={category} onChange={e => setCategory(e.target.value)} aria-label={L('Art', 'Kind')}><option value="">{L('Alle Arten', 'All kinds')}</option>{Object.entries(CATEGORIES).filter(([k]) => modules.some(m => m.category === k)).map(([k, t]) => <option key={k} value={k}>{L(t)}</option>)}</select>
      </div>
      <ul className="library">{offered.map(m => <li key={m.id}><button onClick={() => add(m)}>
        <i style={{ background: m.color }} /><span><b>{L(m.name)}</b><small>{L(m.about)}</small></span><em aria-hidden="true">+</em></button></li>)}
        {!offered.length && <li className="none">{L('Nichts gefunden.', 'Nothing found.')}</li>}</ul>
    </>} />

    <div className="summary">
      {r && <dl className="figures">
        <Figure label={L('Startmasse', 'Lift-off mass')} value={N(r.mass)} unit="g" />
        <Figure label={L('Gipfelhöhe, berechnet', 'Apogee, calculated')} value={N(r.apogee)} unit="m" note={L('Senkrechter Flug ohne Wind. Die Testflüge rechnen genauer.', 'Vertical flight without wind. Test flights are more accurate.')} />
        <Figure label={L('Höchstgeschwindigkeit', 'Top speed')} value={N(r.topSpeed, 1)} unit="m/s" />
        <Figure label={L('Schwerpunkt über Boden', 'Centre of gravity above ground')} value={N(r.cg)} unit="mm" />
        <Figure label={r.engine ? L('Schub / Gewicht', 'Thrust / weight') : L('Propellerschub / Gewicht', 'Propeller thrust / weight')} value={N(r.thrustRatio, 1)} />
        {r.engine ? <Figure label={L('Brenndauer / Bedarf', 'Burn time / needed')} value={N(r.engine.burn) + ' / ' + N(r.engine.need)} unit="s" />
          : r.high ? <Figure label={L('Fall: Dauer, Geschwindigkeit', 'Fall: time, speed')} value={N(r.high.fallTime) + ' s, ' + N(r.high.fall)} unit="m/s" />
          : <Figure label={L('Schwebezeit, 80 % Akku', 'Hover time, 80 % battery')} value={N(r.hoverTime / 60, 1)} unit="min" />}
      </dl>}
      {r && <div className="status"><p className="ok-line"><Mark kind={r.issues.some(i => i.level === 'error') ? 'bad' : r.issues.some(i => i.level === 'warning') ? 'warn' : 'good'} /><b>{r.issues.some(i => i.level === 'error') ? L('Konstruktionsregeln verletzt', 'Design rules violated') : r.issues.some(i => i.level === 'warning') ? L('Konstruktionsregeln eingehalten, mit Hinweisen', 'Design rules met, with cautions') : L('Konstruktionsregeln eingehalten', 'Design rules met')}</b></p>
        <p className="ok-line"><Mark kind={!flown ? 'wait' : flown.running ? 'busy' : flown.passed === flown.done ? 'good' : 'bad'} /><span>{!flown ? L('Noch keine Testflüge mit diesem Stand', 'No test flights with this version yet') : L(`Testflüge: ${N(flown.passed)} von ${N(flown.done)} bestanden`, `Test flights: ${N(flown.passed)} of ${N(flown.done)} passed`)}. <a href="#test/series">{L('Zu den Testflügen', 'Go to the test flights')}</a></span></p>
        <Issues list={r.issues} fix={rocket => change({ rocket })} /></div>}
    </div>
  </div>
}
