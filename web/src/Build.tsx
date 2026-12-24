// SPDX-License-Identifier: GPL-3.0-or-later
import { useRef, useState } from 'react'
import { importPart, post, type HopPart, type Info, type Plan, type Project } from './api'
import { useLang } from './lang'
import { freeId } from './project'
import { Choice, Figure, Issues, Mark, Panel, Slider } from './ui'
import { View } from './View'

export function Build({ project, change, info, plan, reload }: { project: Project; change: (p: Partial<Project>) => void; info: Info; plan: Plan | null; reload: () => void }) {
  const { L, N } = useLang()
  const [cutaway, setCutaway] = useState(true), [hover, setHover] = useState<number>()
  const c = project.rocket, r = plan?.report
  const set = (p: Partial<typeof c>) => change({ rocket: { ...c, ...p } })
  const payloads = info.parts.filter(p => p.kind === 'payload'), motors = info.parts.filter(p => p.motor)
  const motor = motors.find(m => m.id === c.motor)?.motor
  // A part that is not on this computer stays visible, so it can be imported or removed
  const mods = project.payload.map(p => payloads.find(m => m.id === p.module) ?? { kind: 'payload', id: p.module, version: '', name: { de: 'Fehlt: ' + p.module, en: 'Missing: ' + p.module }, about: { de: '', en: '' }, color: '#b3261e', mass: 0, height: 0, own: false, outputs: [], signals: [] } satisfies HopPart)
  const move = (i: number, d: number) => { const p = [...project.payload]; [p[i], p[i + d]] = [p[i + d], p[i]]; change({ payload: p }) }
  const usedH = mods.reduce((s, m) => s + m.height, 0), usedM = mods.reduce((s, m) => s + m.mass, 0)

  const [drag, setDrag] = useState(false), [news, setNews] = useState<{ ok: boolean; text: string }[]>([])
  const picker = useRef<HTMLInputElement>(null)
  const bring = async (files: File[]) => {
    const out: typeof news = []
    for (const f of files) try {
      for (const p of await importPart(f)) out.push({ ok: true, text: L(p.name) + ': ' + (p.kind === 'payload' ? L('liegt jetzt unter Module.', 'now listed under Modules.') : L('liegt jetzt unter Feststoffmotor.', 'now listed under Solid motor.')) })
    } catch (e) { out.push({ ok: false, text: f.name + ': ' + (e as Error).message }) }
    setNews(out); reload()
  }
  const drop = async (p: HopPart) => {
    if (!confirm(L(`${L(p.name)} aus deiner Teilesammlung löschen?`, `Delete ${L(p.name)} from your parts?`))) return
    try { await post('parts/remove', { id: p.id }); setNews([]) } catch (e) { setNews([{ ok: false, text: (e as Error).message }]) }
    reload()
  }
  const fuel = (m: HopPart) => `${N(m.motor!.propellant)} g ${L('Treibstoff', 'propellant')}`
  const own = info.parts.filter(p => p.own)

  return <div className={'build' + (drag ? ' dropping' : '')} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true) } }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false) }} onDrop={e => { e.preventDefault(); setDrag(false); bring([...e.dataTransfer.files]) }}>
    <View look={{ config: c, motor, modules: mods.filter(m => m.height > 0), cutaway, selected: hover }} />
    <div className="cut"><label className="switch"><input type="checkbox" checked={cutaway} onChange={e => setCutaway(e.target.checked)} /><span>{L('Hineinsehen', 'See inside')}</span></label></div>

    <Panel title={L('Antrieb', 'Propulsion')} className="left">
      {motors.length <= 2
        ? <Choice label={L('Feststoffmotor', 'Solid motor')} value={c.motor} onChange={motor => set({ motor })} options={motors.map(m => ({ value: m.id, label: L(m.name), note: fuel(m) }))} />
        : <label className="field" htmlFor="motor">{L('Feststoffmotor', 'Solid motor')}<select id="motor" value={motor ? c.motor : ''} onChange={e => set({ motor: e.target.value })}>
          {!motor && <option value="">{L('fehlt: ', 'missing: ') + c.motor}</option>}{motors.map(m => <option key={m.id} value={m.id}>{L(m.name)}, {fuel(m)}</option>)}</select></label>}
      <Choice label={L('Anzahl', 'Number')} value={c.count} onChange={count => set({ count })} options={[1, 2, 3].map(n => ({ value: n, label: String(n) }))} />
      <Slider id="assist" label={L('Propellerschub beim Start', 'Propeller thrust at launch')} min={0.8} max={1.9} step={0.1} value={c.assist} show={`${N(c.assist, 1)} × ${L('Gewicht', 'weight')}`} onChange={assist => set({ assist })} />
      <label className="switch"><input type="checkbox" checked={c.fins} onChange={e => set({ fins: e.target.checked })} /><span>{L('Heckflossen', 'Tail fins')}</span></label>
      {r && <details><summary>{L('Teileliste', 'Parts list')}</summary><table className="parts"><thead><tr><th>{L('Teil', 'Part')}</th><th>g</th></tr></thead>
        <tbody>{r.parts.map((p, i) => <tr key={i}><td>{L(p.name)}</td><td>{N(p.mass)}</td></tr>)}</tbody>
        <tfoot><tr><td>{L('Startmasse', 'Lift-off mass')}</td><td>{N(r.mass)}</td></tr></tfoot></table></details>}
    </Panel>

    <Panel title={L('Nutzlastfach', 'Payload bay')} className="right">
      <div className="bay-row">
        <div className={'bay' + (usedH > info.bay.height ? ' over' : '')} aria-hidden="true">
          {mods.map((m, i) => <div key={project.payload[i].uid} style={{ height: (m.height / Math.max(usedH, info.bay.height)) * 100 + '%', background: m.color }} />)}
        </div>
        <ol className="stack" reversed>
          {mods.map((m, i) => ({ m, i })).reverse().map(({ m, i }) => <li key={project.payload[i].uid} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(undefined)}>
            <i style={{ background: m.color }} /><span>{L(m.name)}<small>{N(m.mass)} g, {N(m.height)} mm</small></span>
            <button className="icon" disabled={i === mods.length - 1} onClick={() => move(i, 1)} aria-label={L('Nach oben', 'Move up') + ': ' + L(m.name)}>↑</button>
            <button className="icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label={L('Nach unten', 'Move down') + ': ' + L(m.name)}>↓</button>
            <button className="icon" onClick={() => { setHover(undefined); change({ payload: project.payload.filter((_, k) => k !== i) }) }} aria-label={L('Entfernen', 'Remove') + ': ' + L(m.name)}>×</button>
          </li>)}
          {!mods.length && <li className="none">{L('Das Fach ist leer. Füge unten ein Modul hinzu.', 'The bay is empty. Add a module below.')}</li>}
        </ol>
      </div>
      <p className="usage"><span className={usedM > info.bay.mass ? 'over' : ''}>{N(usedM)} {L('von', 'of')} {N(info.bay.mass)} g</span><span className={usedH > info.bay.height ? 'over' : ''}>{N(usedH)} {L('von', 'of')} {N(info.bay.height)} mm</span></p>
      <h3>{L('Module', 'Modules')}</h3>
      <ul className="library">{payloads.map(m => <li key={m.id}><button onClick={() => change({ payload: [...project.payload, { uid: freeId('m', project.payload.map(p => p.uid)), module: m.id }] })}>
        <i style={{ background: m.color }} /><span><b>{L(m.name)}</b><small>{L(m.about)}</small></span><em aria-hidden="true">+</em></button></li>)}</ul>
      <h3>{L('Teile importieren', 'Import parts')}</h3>
      <button className="import" onClick={() => picker.current?.click()}><b>{L('Datei wählen oder hier ablegen', 'Choose a file or drop it here')}</b><small>{L('Teil als .zip oder part.json, Feststoffmotor als .eng', 'Part as .zip or part.json, solid motor as .eng')}</small></button>
      <input ref={picker} id="import" type="file" multiple hidden accept=".zip,.json,.eng" onChange={e => { bring([...(e.target.files ?? [])]); e.target.value = '' }} />
      <div role="status">{news.map((n, i) => <p key={i} className={n.ok ? 'ok-line' : 'problem'}>{n.ok && <Mark kind="good" />}{n.text}</p>)}</div>
      {own.length > 0 && <ul className="own">{own.map(p => <li key={p.id}><span>{L(p.name)}<small>{[p.author, p.license].filter(Boolean).join(', ') || L('eigenes Teil', 'your part')}</small></span>
        <button className="icon" onClick={() => drop(p)} aria-label={L('Löschen', 'Delete') + ': ' + L(p.name)}>×</button></li>)}</ul>}
      {info.partProblems.map(p => <p key={p} className="problem">{p}</p>)}
      <details><summary>{L('Wo liegen meine Teile?', 'Where are my parts?')}</summary>
        <p>{L('Jedes Teil ist ein Ordner mit einer part.json. Motorkurven gibt es bei thrustcurve.org im Format RASP.', 'Every part is a folder with a part.json. Thrust curves in RASP format are available at thrustcurve.org.')}</p><code>{info.partDir}</code></details>
    </Panel>

    <div className="summary">
      {r && <dl className="figures">
        <Figure label={L('Startmasse', 'Lift-off mass')} value={N(r.mass)} unit="g" />
        <Figure label={L('Gipfelhöhe', 'Peak height')} value={'≈ ' + N(r.apogee)} unit="m" note={L('Überschlag ohne Wind. Genauer wird es unter Prüfen.', 'Estimate without wind. Check gives better numbers.')} />
        <Figure label={L('Höchsttempo', 'Top speed')} value={'≈ ' + N(r.topSpeed * 3.6)} unit="km/h" />
        <Figure label={L('Schwerpunkt', 'Centre of gravity')} value={N(r.cg)} unit={L('mm über Boden', 'mm above ground')} />
        <Figure label={L('Schubreserve', 'Thrust reserve')} value={N(r.thrustRatio, 1)} unit={'× ' + L('Gewicht', 'weight')} />
        <Figure label={L('Schwebezeit', 'Hover time')} value={'≈ ' + N(r.hoverTime / 60, 1)} unit="min" />
      </dl>}
      {r && <Issues list={r.issues} empty={L('Die Rakete ist flugfähig aufgebaut.', 'This rocket is ready to fly.')} />}
    </div>
  </div>
}
