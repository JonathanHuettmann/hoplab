// SPDX-License-Identifier: GPL-3.0-or-later
// All recorded flights: of this computer, from files and from the memory card of the flight controller.
import { useEffect, useRef, useState } from 'react'
import { get, importFlight, post } from '../api'
import { useLang } from '../lang'
import { Dialog } from '../Projects'
import { clock } from '../TimeChart'
import { useBench } from './bench'
import { useStation, type FlightMeta } from './data'

const mega = (b: number) => b / 1e6
export function FlightsDialog({ project, current, open, close }: { project: string; current: string; open: (id: string) => void; close: () => void }) {
  const { L, N, lang } = useLang(), s = useStation(), [list, setList] = useState<FlightMeta[] | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [all, setAll] = useState(false), [edit, setEdit] = useState<FlightMeta | null>(null)
  const file = useRef<HTMLInputElement>(null), bench = useBench(s.live && s.real), [card, setCard] = useState<{ id: number; size: number; time: string }[] | null>(null)
  const load = () => get<FlightMeta[] | null>('flights').then(l => setList(l ?? [])).catch(e => setError(e.message))
  const run = async (f: () => Promise<unknown>) => { setError(''); setBusy(true); try { await f() } catch (e) { setError((e as Error).message) } setBusy(false) }
  const got = bench?.fetch, fetching = !!got && !got.done
  useEffect(() => { load() }, [got?.done])
  const mine = list?.filter(f => all || f.project === project || !f.project) ?? [], rest = (list?.length ?? 0) - mine.length
  const kinds = { sim: L('simuliert', 'simulated'), real: L('echte Rakete', 'real rocket'), file: L('importiert', 'imported') }
  return <Dialog title={L('Aufgezeichnete Flüge', 'Recorded flights')} close={close} wide>
    {error && <p className="problem" role="alert">{error}</p>}
    <div className="actions"><button onClick={() => file.current?.click()} disabled={busy}>{busy ? L('Liest ...', 'Reading ...') : L('Datei öffnen (.tlog, .bin)', 'Open a file (.tlog, .bin)')}</button>
      {s.live && s.real && <button disabled={busy || !!bench?.problem || fetching} onClick={() => run(async () => setCard(await get('controller/logs')))}>{L('Von der Speicherkarte der Rakete', 'From the memory card of the rocket')}</button>}
      <input ref={file} type="file" accept=".tlog,.bin" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(async () => { const m = await importFlight<FlightMeta>(f); await load(); open(m.id) }) }} /></div>
    {(card || got) && <section className="card-list"><h3>{L('Speicherkarte', 'Memory card')}</h3>
      {got && <p>{fetching ? <>{L(`Aufzeichnung ${got.id}: ${N(mega(got.have), 1)} von ${N(mega(got.size), 1)} MB`, `Recording ${got.id}: ${N(mega(got.have), 1)} of ${N(mega(got.size), 1)} MB`)}{got.rate > 0 && L(`, noch etwa ${clock((got.size - got.have) / got.rate, 999)} min`, `, about ${clock((got.size - got.have) / got.rate, 999)} min left`)} <progress max={got.size} value={got.have} /> <button onClick={() => run(() => post('controller/stop'))}>{L('Abbrechen', 'Cancel')}</button></>
        : got.problem ? <span className="problem">{got.problem}</span> : L(`Aufzeichnung ${got.id} ist geladen und steht unten.`, `Recording ${got.id} has arrived, see below.`)}</p>}
      {card?.length === 0 && <p>{L('Die Karte ist leer.', 'The card is empty.')}</p>}
      <ul className="projects">{card?.map(c => <li key={c.id}><span className="pick"><b>{L('Aufzeichnung', 'Recording')} {c.id}</b><small>{c.time.startsWith('0001') ? '' : new Date(c.time).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' }) + ', '}{N(mega(c.size), 1)} MB</small></span><button disabled={fetching || !s.mine || c.size <= 0} onClick={() => run(() => post('controller/fetch', c))}>{L('Laden', 'Load')}</button></li>)}</ul></section>}
    <ul className="projects">{mine.map(f => <li key={f.id} className={f.id === current ? 'current' : ''}>
      <button className="pick" disabled={f.open} onClick={() => open(f.id)}><b>{f.name || L('Ohne Namen', 'No name')}</b><small>{new Date(f.started).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}, {kinds[f.kind]}{f.by && ', ' + f.by}{f.open ? ', ' + L('läuft gerade', 'going on now') : `, ${clock(f.seconds, 999)} min, ${N(f.height)} m, ${N(mega(f.size), 1)} MB`}</small>{f.note && <small>{f.note}</small>}</button>
      {!f.open && <><button onClick={() => setEdit(edit?.id === f.id ? null : f)} aria-expanded={edit?.id === f.id}>{L('Notiz', 'Note')}</button>{f.steps && f.project === project && <a className="button" href={'#program/' + f.id}>{L('Nutzlast', 'Payload')}</a>}<a className="button" href={`/api/flights/${f.id}/file`} download>{L('Datei', 'File')}</a>
        <button className="icon" aria-label={L('Löschen', 'Delete') + ': ' + f.name} onClick={() => { if (confirm(L(`Den Flug „${f.name}“ für alle löschen?`, `Delete the flight "${f.name}" for everybody?`))) run(async () => { await post('flights/remove', { id: f.id }); if (f.id === current) open(''); await load() }) }}>×</button></>}
      {edit?.id === f.id && <form className="versions" onSubmit={e => { e.preventDefault(); run(async () => { await post('flights/change', { id: f.id, name: edit.name, note: edit.note }); setEdit(null); await load() }) }}><label className="field">{L('Name', 'Name')}<input value={edit.name} maxLength={80} onChange={e => setEdit({ ...edit, name: e.target.value })} /></label><label className="field">{L('Notiz', 'Note')}<textarea rows={2} value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} /></label><button>{L('Speichern', 'Save')}</button></form>}
    </li>)}</ul>
    {list && !mine.length && <p className="quiet">{L('Noch keine. Jeder Flug wird von selbst aufgezeichnet, simuliert und echt.', 'None yet. Every flight is recorded by itself, simulated and real.')}</p>}
    {(rest > 0 || all) && <label><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> {L('Auch Flüge anderer Projekte zeigen', 'Show flights of other projects too')}{rest > 0 && ` (${rest})`}</label>}
    <p className="quiet">{L('Simulierte Flüge ohne Notiz: Die letzten 20 bleiben. Echte Flüge bleiben immer.', 'Simulated flights without a note: the last 20 stay. Real flights always stay.')}</p>
  </Dialog>
}
