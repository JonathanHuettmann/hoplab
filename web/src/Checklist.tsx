// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import { get, post, type Point, type Status } from './api'
import { useLang } from './lang'
import { useLive } from './live'

const PARTS = {
  site: { de: 'Startplatz', en: 'Launch site' }, rocket: { de: 'Rakete', en: 'Rocket' },
  last: { de: 'Zuletzt', en: 'Last' }, after: { de: 'Nach der Landung', en: 'After landing' },
} as const

/** Points a person has to tick off, the same list for everybody in the project. after: the part for the time after the landing */
export function Checklist({ status, after = false }: { status: Status; after?: boolean }) {
  const { L } = useLang(), session = useLive(l => l.session)
  const [points, setPoints] = useState<Point[]>([]), [error, setError] = useState(''), [asked, setAsked] = useState<Record<string, boolean>>({})
  useEffect(() => { setAsked({}); get<Point[]>('session/list').then(setPoints).catch(() => setPoints([])) }, [session])
  const ticks = status.ticks ?? {}
  useEffect(() => setAsked({}), [JSON.stringify(ticks)]) // eslint-disable-line
  const done = (p: Point) => asked[p.id] ?? !!ticks[p.id]
  const before = points.filter(p => p.part !== 'after'), mine = after ? points.filter(p => p.part === 'after') : before
  if (!mine.length) return null
  const open = mine.filter(p => !done(p)).length, early = before.some(p => p.part !== 'last' && !done(p))
  const tick = async (p: Point, on: boolean) => {
    setError(''); setAsked(a => ({ ...a, [p.id]: on }))
    try { await post('session/list', { id: p.id, on }) } catch (e) { setAsked({}); setError((e as Error).message) }
  }
  return <details className="checklist" open>
    <summary>{after ? L('Nach der Landung', 'After landing') : L('Checkliste', 'Checklist')} <output>{L(`${mine.length - open} von ${mine.length}`, `${mine.length - open} of ${mine.length}`)}</output></summary>
    {(after ? ['after'] as const : ['site', 'rocket', 'last'] as const).map(part => <fieldset key={part}>
      {!after && <legend>{L(PARTS[part])}</legend>}
      {part === 'last' && early && <p className="quiet">{L('Erst, wenn alles darüber abgehakt ist.', 'Only when everything above is ticked.')}</p>}
      {mine.filter(p => p.part === part).map(p => <label key={p.id} className={done(p) ? 'done' : ''}>
        <input type="checkbox" id={'point-' + p.id} checked={done(p)} disabled={part === 'last' && early && !done(p)} onChange={e => tick(p, e.target.checked)} />
        <span>{L(p.name)}<small>{done(p) && ticks[p.id]?.by ? L(`Geprüft von ${ticks[p.id].by}`, `Checked by ${ticks[p.id].by}`) : L(p.why)}</small></span></label>)}
    </fieldset>)}
    {Object.keys(ticks).length > 0 && status.kind === 'real' && <button onClick={() => { if (confirm(L('Alle Haken entfernen und für den nächsten Flug neu beginnen?', 'Remove all ticks and start again for the next flight?'))) post('session/list', { clear: true }).catch(e => setError(e.message)) }}>{L('Für den nächsten Flug neu beginnen', 'Start again for the next flight')}</button>}
    {error && <p className="problem">{error}</p>}
  </details>
}
