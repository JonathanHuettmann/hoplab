// SPDX-License-Identifier: GPL-3.0-or-later
// Start a project from a rocket that has been flown in simulation, chosen by purpose and height.
import { useEffect, useState } from 'react'
import { get, type Project, type ReadyMade, type Text } from './api'
import { useLang } from './lang'
import { example } from './project'
import { Dialog } from './Projects'
import { Choice, Mark } from './ui'

const PURPOSES: Record<string, Text> = {
  learn: { de: 'Kennenlernen', en: 'Learn' }, film: { de: 'Filmen', en: 'Film' }, measure: { de: 'Luft messen', en: 'Measure air' },
  satellite: { de: 'CanSat fliegen', en: 'Fly a CanSat' }, research: { de: 'Antrieb erforschen', en: 'Propulsion research' },
}
const HEIGHTS = { '': [0, Infinity], low: [0, 60], middle: [60, 300], high: [300, Infinity] } as const

export function StartDialog({ begin, close }: { begin: (p: Project) => void; close: () => void }) {
  const { L, N, lang } = useLang(), [list, setList] = useState<ReadyMade[]>([]), [error, setError] = useState('')
  const [purpose, setPurpose] = useState(''), [height, setHeight] = useState<keyof typeof HEIGHTS>('')
  useEffect(() => { get<ReadyMade[]>('rockets').then(l => setList(l.sort((a, b) => top(a) - top(b)))).catch(e => setError(e.message)) }, [])
  const top = (r: ReadyMade) => r.tested?.height[1] ?? r.apogee
  const fits = (r: ReadyMade, p: string, h: keyof typeof HEIGHTS) => (!p || r.purpose.includes(p)) && top(r) >= HEIGHTS[h][0] && top(r) < HEIGHTS[h][1]
  const shown = list.filter(r => fits(r, purpose, height))
  return <Dialog title={L('Neues Projekt', 'New project')} close={close} wide>
    {error && <p className="problem" role="alert">{error}</p>}
    <div className="filters">
      <Choice label={L('Zweck', 'Purpose')} value={purpose} onChange={setPurpose} options={[{ value: '', label: L('Alle', 'All') }, ...Object.entries(PURPOSES).map(([value, t]) => ({ value, label: L(t) }))]} />
      <Choice label={L('Flughöhe', 'Flight height')} value={height} onChange={setHeight} options={[{ value: '', label: L('Alle', 'All') }, { value: 'low', label: L('bis 60 m', 'up to 60 m') }, { value: 'middle', label: '60-300 m' }, { value: 'high', label: L('ab 300 m', 'above 300 m') }]} />
    </div>
    <div className="scroll"><table className="ready"><thead><tr><th>{L('Rakete', 'Rocket')}</th><th>{L('Gipfel', 'Peak')}</th><th>{L('Landet', 'Lands')}</th><th>{L('Startmasse', 'Launch mass')}</th><th>{L('Motor', 'Motor')}</th><th /></tr></thead><tbody>
      {shown.map(r => <tr key={r.id}>
        <th scope="row">{L(r.name)}<small>{L(r.about)}</small></th>
        <td>{N(top(r))} m{r.tested && <small>{N(r.tested.height[0])}-{N(r.tested.height[2])} m</small>}</td>
        <td>{r.tested ? <span className="landed"><Mark kind={r.tested.landed === r.tested.flights ? 'good' : 'warn'} />{L(`${r.tested.landed} von ${r.tested.flights}`, `${r.tested.landed} of ${r.tested.flights}`)}</span> : '-'}</td>
        <td>{N(r.mass / 1000, 2)} kg</td>
        <td>{r.motor === 'hybrid' ? L('Hybrid, 80 N, regelbar', 'Hybrid, 80 N, throttled') : r.motor}</td>
        <td><button className="go" onClick={() => begin({ ...r.project, name: L(r.name) })} aria-label={L('Übernehmen: ', 'Use: ') + L(r.name)}>{L('Übernehmen', 'Use')}</button></td>
      </tr>)}
    </tbody></table></div>
    {list.length > 0 && !shown.length && <p>{L('Dafür gibt es noch keine fertige Rakete.', 'There is no ready-made rocket for this yet.')} <button onClick={() => { setPurpose(''); setHeight('') }}>{L('Filter löschen', 'Clear filters')}</button></p>}
    <p className="quiet">{L(`Höhe und Landungen stammen aus simulierten Flügen mit Wind bis ${N(list[0]?.tested?.wind ?? 4)} m/s. Keine davon ist schon echt geflogen.`, `Peak and landings come from simulated flights in wind up to ${N(list[0]?.tested?.wind ?? 4)} m/s. None of them has flown for real yet.`)}</p>
    <div className="actions"><button onClick={() => begin({ ...example(lang === 'de'), name: L('Neue Rakete', 'New rocket') })}>{L('Mit dem Beispielprojekt anfangen', 'Start with the example project')}</button></div>
  </Dialog>
}
