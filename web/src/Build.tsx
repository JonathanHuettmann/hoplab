// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react'
import type { Info, Plan, Project } from './api'
import { useLang } from './lang'
import { freeId } from './project'
import { Choice, Figure, Issues, Panel, Slider } from './ui'
import { View } from './View'

export function Build({ project, change, info, plan }: { project: Project; change: (p: Partial<Project>) => void; info: Info; plan: Plan | null }) {
  const { L, N } = useLang()
  const [cutaway, setCutaway] = useState(true), [hover, setHover] = useState<number>()
  const c = project.rocket, r = plan?.report
  const set = (p: Partial<typeof c>) => change({ rocket: { ...c, ...p } })
  const mods = project.payload.map(p => info.modules.find(m => m.id === p.module)).filter(m => !!m)
  const move = (i: number, d: number) => { const p = [...project.payload]; [p[i], p[i + d]] = [p[i + d], p[i]]; change({ payload: p }) }
  const usedH = mods.reduce((s, m) => s + m.height, 0), usedM = mods.reduce((s, m) => s + m.mass, 0)

  return <div className="build">
    <View look={{ config: c, modules: mods, cutaway, selected: hover }} />
    <div className="cut"><label className="switch"><input type="checkbox" checked={cutaway} onChange={e => setCutaway(e.target.checked)} /><span>{L('Hineinsehen', 'See inside')}</span></label></div>

    <Panel title={L('Antrieb', 'Propulsion')} className="left">
      <Choice label={L('Feststoffmotor', 'Solid motor')} value={c.motor} onChange={motor => set({ motor })}
        options={info.motors.map(m => ({ value: m.id, label: m.name, note: `${N(m.propellant)} g ${L('Treibstoff', 'propellant')}` }))} />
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
      <ul className="library">{info.modules.map(m => <li key={m.id}><button onClick={() => change({ payload: [...project.payload, { uid: freeId('m', project.payload.map(p => p.uid)), module: m.id }] })}>
        <i style={{ background: m.color }} /><span><b>{L(m.name)}</b><small>{L(m.about)}</small></span><em aria-hidden="true">+</em></button></li>)}</ul>
      <details><summary>{L('Eigenes Modul anlegen', 'Create your own module')}</summary>
        <p>{L('Lege einen Ordner mit einer Datei module.json hier ab und lade die Seite neu:', 'Put a folder with a module.json file here and reload the page:')}</p><code>{info.moduleDir}</code>
        {info.moduleProblems.map(p => <p key={p} className="problem">{p}</p>)}</details>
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
