// SPDX-License-Identifier: GPL-3.0-or-later
// A design from OpenRocket next to the rockets of HopLab that could do its job and land.
import { useEffect, useRef, useState } from 'react'
import { importDesign, importPart, type Imported, type Project } from './api'
import { useLang } from './lang'
import { HIGH, parse, variant } from './project'
import { Printing } from './Printing'
import { Dialog } from './Projects'
import { Where } from './Start'

export const isDesign = (f?: File) => /\.ork(\.gz)?$/i.test(f?.name ?? '')

export function OpenRocketDialog({ file, open, begin, replace, reload, close }: { file: File; open: string; begin: (p: Project) => void; replace: (p: Project) => void; reload: () => Promise<unknown>; close: () => void }) {
  const { L, N } = useLang(), [found, setFound] = useState<Imported | null>(null), [error, setError] = useState(''), [chosen, setChosen] = useState<Project | null>(null), [busy, setBusy] = useState(true)
  const last = useRef(0), curve = useRef<HTMLInputElement>(null)
  const ask = (q: Parameters<typeof importDesign>[1]) => {
    const n = ++last.current
    setBusy(true); setError('')
    return importDesign(file, q).then(async r => {
      if (n !== last.current) return
      if (r.project) { await reload(); setChosen(parse(JSON.stringify(r.project))) } else setFound(r)
      return r
    }).catch(e => { if (n === last.current) setError(e.message) }).finally(() => { if (n === last.current) setBusy(false) })
  }
  useEffect(() => { ask({}) }, [file]) // eslint-disable-line
  if (chosen) return <Where key="where" {...{ chosen, open, begin, replace, close }} back={() => setChosen(null)} />

  const d = found?.design, f = found?.fit, config = d?.config, masses = found?.masses ?? []
  const addCurve = async (c: File) => {
    try {
      const [part] = await importPart(c), r = await ask({ config, masses })
      if (r && r.fit.unknown.length === f?.unknown.length) setError(L(`${L(part.name)} liegt jetzt in deinen Teilen, ist aber nicht der Motor aus dem Entwurf.`, `${L(part.name)} is now among your parts, but it is not the motor of the design.`))
    } catch (x) { setError((x as Error).message) }
  }
  const names = (o: NonNullable<typeof f>['options'][number]) => o.id === 'height' ? L('Etwa gleiche Höhe', 'About the same height') : o.id === 'first' ? L('Zum Anfangen', 'To start with') : o.same ? L('Mit deinen Motoren', 'With your motors') : L('Mit deinem Motortyp', 'With your type of motor')
  const motors = d?.motors.map(m => (m.count > 1 ? m.count + ' x ' : '') + (m.maker + ' ' + m.name).trim()).join(', ')
  const notes = d && f ? [
    f.unfit.length > 0 && L(`${f.unfit.join(', ')}: Damit landet keine HopLab-Rakete zuverlässig. Der Motor hat die falsche Größe oder Stärke.`, `${f.unfit.join(', ')}: no HopLab rocket lands reliably with it. The motor has the wrong size or strength.`),
    !d.height && L('In der Datei ist kein berechneter Flug. Rechne ihn in OpenRocket und speichere neu, dann sucht HopLab auch nach der Höhe.', 'The file has no calculated flight. Run one in OpenRocket and save again, then HopLab also looks for the height.'),
    d.height > 0 && d.outdated && L('Der Flug in der Datei ist älter als der Entwurf.', 'The flight in the file is older than the design.'),
    f.dropped && L('Diese Nutzlast ist zu groß oder zu schwer. Die Vorschläge fliegen ohne sie.', 'This payload is too large or too heavy. The rockets below fly without it.'),
    (d.stages > 1 || d.pods) && L('HopLabs Raketen haben eine Stufe und keine Booster.', "HopLab's rockets have one stage and no boosters."),
  ].filter(Boolean) as string[] : []

  return <Dialog key="design" title={L('Aus OpenRocket', 'From OpenRocket')} close={close} wide>
    {error && <p className="problem" role="alert">{error}</p>}
    {!found && !error && <Printing text={L('Entwurf wird gelesen ...', 'Reading the design ...')} />}
    {d && f && <div className={'design' + (busy ? ' busy' : '')} aria-busy={busy}>
      {d.configs.length > 1 && <label className="field" htmlFor="ork-config">{L('Motoren', 'Motors')}<select id="ork-config" value={config} onChange={e => ask({ config: e.target.value, masses })}>{d.configs.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      {d.masses.length > 0 && <fieldset><legend>{L('Was fliegt als Nutzlast mit?', 'What flies along as payload?')}</legend>
        {d.masses.map((m, i) => <label key={i} className="switch"><input type="checkbox" checked={masses.includes(i)} onChange={e => ask({ config, masses: e.target.checked ? [...masses, i] : masses.filter(x => x !== i) })} /><span>{m.name || L('Ohne Namen', 'No name')} <small>{N(m.mass, m.mass < 10 ? 1 : 0)} g</small></span></label>)}</fieldset>}
      <div className="scroll"><table className="ready designs"><thead><tr><th>{L('Rakete', 'Rocket')}</th><th>{L('Gipfel', 'Peak')}</th><th>{L('Tempo', 'Top speed')}</th><th>{L('Startmasse', 'Launch mass')}</th><th /></tr></thead><tbody>
        <tr className="theirs"><th scope="row">{d.name || file.name}<small>OpenRocket{motors && ', ' + motors}, {N(d.length)} x {N(d.diameter)} mm</small></th>
          <td>{d.height ? N(d.height) + ' m' : '-'}</td><td>{d.speed ? N(d.speed) + ' m/s' : '-'}</td><td>{d.weight ? N(d.weight / 1000, 2) + ' kg' : '-'}</td><td /></tr>
        {f.options.map(o => <tr key={o.id}><th scope="row">{names(o)}<small>{variant(o.rocket) === HIGH ? L('Kilometer-Rakete', 'Kilometre rocket') : L('Standardrakete', 'Standard rocket')}, {o.motors}{o.rocket.finFlaps ? L(', Klappen', ', flaps') : o.rocket.largeFins ? L(', große Flossen', ', large fins') : ''}</small></th>
          <td>{N(o.height)} m</td><td>{N(o.speed)} m/s</td><td>{N(o.mass / 1000, 2)} kg</td>
          <td><button className="go" disabled={busy} onClick={() => ask({ config, masses, take: o.id })} aria-label={L('Übernehmen: ', 'Use: ') + names(o)}>{L('Übernehmen', 'Use')}</button></td></tr>)}
      </tbody></table></div>
      {f.unknown.length > 0 && <p className="curve">{L(`Für ${f.unknown.join(', ')} fehlt die Schubkurve. Du bekommst sie als .eng bei `, `The thrust curve for ${f.unknown.join(', ')} is missing. Get it as .eng from `)}<a href="https://www.thrustcurve.org/motors/search.html" target="_blank" rel="noreferrer">thrustcurve.org</a>. <button disabled={busy} onClick={() => curve.current?.click()}>{L('Schubkurve hinzufügen', 'Add thrust curve')}</button></p>}
      <input ref={curve} id="ork-curve" type="file" hidden accept=".eng" onChange={e => { const c = e.target.files?.[0]; e.target.value = ''; if (c) addCurve(c) }} />
      {notes.map(n => <p key={n}>{n}</p>)}
      <p className="quiet">{L('HopLab übernimmt den Auftrag: Motor, Nutzlast und Höhe. Der Rumpf ist ein eigener, denn Propeller, Akku und Beine brauchen Platz. Die Höhen sind grob gerechnet, genauer wird es unter „Testflug“.', 'HopLab takes over the job: motor, payload and height. The airframe is its own, because propellers, battery and legs need room. Heights are rough, Check is more accurate.')}</p>
    </div>}
  </Dialog>
}
