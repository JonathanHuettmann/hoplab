// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState, type ReactNode } from 'react'
import { get, post, type Point, type Status } from './api'
import { useLang } from './lang'
import { useLive } from './live'
import { Mark } from './ui'

const PARTS = {
  site: { de: 'Startplatz', en: 'Launch site' }, rocket: { de: 'Rakete', en: 'Rocket' },
  last: { de: 'Zuletzt', en: 'Last' }, after: { de: 'Nach der Landung', en: 'After landing' },
} as const

const FOLD = 'hoplab-checklist'
const kept = () => { try { return localStorage.getItem(FOLD) === 'open' } catch { return false } }

/** Points a person has to tick off, the same list for everybody in the project. Required with a real rocket, for practice in a
 *  simulation. after: the part for the time after the landing */
export function Checklist({ status, after = false, children }: { status: Status; after?: boolean; children?: ReactNode }) {
  const { L } = useLang(), session = useLive(l => l.session)
  const [points, setPoints] = useState<Point[]>([]), [error, setError] = useState(''), real = status.kind === 'real', [asked, setAsked] = useState<Record<string, boolean>>({})
  useEffect(() => { setAsked({}); get<Point[]>('session/list').then(setPoints).catch(() => setPoints([])) }, [session])
  // Folded at first, then the way this browser left it
  const [unfolded, setUnfolded] = useState(kept)
  const fold = () => { const o = !unfolded; setUnfolded(o); try { localStorage.setItem(FOLD, o ? 'open' : 'closed') } catch { /* private mode */ } }
  const ticks = status.ticks ?? {}
  useEffect(() => setAsked({}), [JSON.stringify(ticks)]) // eslint-disable-line
  const done = (p: Point) => asked[p.id] ?? !!ticks[p.id]
  const before = points.filter(p => p.part !== 'after'), mine = after ? points.filter(p => p.part === 'after') : before
  if (!mine.length) return null
  const open = mine.filter(p => !done(p)).length, early = real && before.some(p => p.part !== 'last' && !done(p))
  const tick = async (p: Point, on: boolean) => {
    setError(''); setAsked(a => ({ ...a, [p.id]: on }))
    try { await post('session/list', { id: p.id, on }) } catch (e) { setAsked({}); setError((e as Error).message) }
  }
  const id = after ? 'checklist-after' : 'checklist'
  return <section className={'checklist' + (real && !after && open ? ' required' : '')}>
    <h2><button id={id} aria-expanded={unfolded} aria-controls={id + '-points'} onClick={fold}><span aria-hidden="true">{unfolded ? '-' : '+'}</span>{after ? L('Nach der Landung', 'After landing') : L('Checkliste', 'Checklist')}
      <output>{real || open < mine.length ? L(`${mine.length - open} von ${mine.length}`, `${mine.length - open} of ${mine.length}`) : L('freiwillig', 'optional')}</output></button></h2>
    {real && !after && <p className="state"><Mark kind={open ? 'warn' : 'good'} />{open ? L(`Pflicht vor dem Start: noch ${open} offen`, `Required before launch: ${open} still open`) : L('Alles abgehakt', 'Everything is ticked')}</p>}
    {unfolded && <div id={id + '-points'}>
    {!real && !after && <p className="quiet">{L('Bei Testflügen freiwillig, gut zum Üben. Mit einer echten Rakete ist sie Pflicht.', 'Optional for test flights, good for practice. Required with a real rocket.')}</p>}
    {(after ? ['after'] as const : ['site', 'rocket', 'last'] as const).map(part => <fieldset key={part}>
      {!after && <legend>{L(PARTS[part])}</legend>}
      {part === 'last' && early && <p className="quiet">{L('Erst, wenn alles darüber abgehakt ist.', 'Only when everything above is ticked.')}</p>}
      {mine.filter(p => p.part === part).map(p => <label key={p.id} className={done(p) ? 'done' : ''}>
        <input type="checkbox" id={'point-' + p.id} checked={done(p)} disabled={part === 'last' && early && !done(p)} onChange={e => tick(p, e.target.checked)} />
        <span>{L(p.name)}<small>{done(p) && ticks[p.id]?.by ? L(`Geprüft von ${ticks[p.id].by}`, `Checked by ${ticks[p.id].by}`) : L(p.why)}</small></span></label>)}
      {part === 'site' && children}
    </fieldset>)}
    {Object.keys(ticks).length > 0 && real && <button onClick={() => { if (confirm(L('Alle Haken entfernen und für den nächsten Flug neu beginnen?', 'Remove all ticks and start again for the next flight?'))) post('session/list', { clear: true }).catch(e => setError(e.message)) }}>{L('Für den nächsten Flug neu beginnen', 'Start again for the next flight')}</button>}
    {error && <p className="problem">{error}</p>}
    </div>}
  </section>
}
