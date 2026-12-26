// SPDX-License-Identifier: GPL-3.0-or-later
// Choose the next step: first the module, then what it should do.
import { useMemo, useState } from 'react'
import type { Block } from '../api'
import { phaseName, useLang } from '../lang'
import { eventsOf, variant } from '../project'
import { Dialog } from '../Projects'
import { catalog, colorOf, eventOrigin, sensor, type Module, type Scope } from './catalog'
import { Icon, signOf } from './icons'

type Choice = { type: string; preset: Partial<Block>; name: string; about: string; from?: string }

export function Picker({ scope, first, pick, close }: { scope: Scope; first: boolean; pick: (type: string, preset: Partial<Block>) => void; close: () => void }) {
  const { L } = useLang(), [open, setOpen] = useState(''), [find, setFind] = useState('')
  const list = useMemo(() => {
    const steps = catalog().functions.filter(f => !f.old && (f.kind === 'trigger') === first)
    const sensors = (l: string[]) => l.map(s => L(sensor(s).name)).join(', ')
    // What usually comes next stands first
    const order = first ? [] : ['payload', 'output', 'tool'], rank = (m: Module) => { const i = order.indexOf(m.group); return i < 0 ? order.length : i }
    return [...scope.modules].sort((a, b) => rank(a) - rank(b)).map((m): [Module, Choice[]] => {
      const own: Choice[] = []
      if (first && m.id === 'flight') for (const e of eventsOf(scope.rocket)) {
        const o = eventOrigin(e, scope.rocket)
        if (o) own.push({ type: 'phase', preset: { phase: e }, name: L(phaseName(e, variant(scope.rocket))), about: L(o.rule), from: sensors(o.from) })
      }
      for (const v of scope.values.filter(v => v.module === m.id && !v.id.startsWith('var.'))) {
        const from = v.origin && sensors(v.origin.from), short = v.id.split('.').at(-1)!.replace(/[^a-z0-9_]/g, '').slice(0, 11)
        if (first) own.push({ type: 'value', preset: { signal: v.id, ...(v.id === 'height' ? {} : { value: 0 }) }, name: L(`${v.name}: Grenze erreicht`, `${v.name}: limit reached`), about: L('Startet, wenn der Messwert die Grenze überschreitet.', 'Starts when the value crosses the limit.'), from })
        else own.push({ type: 'set', preset: { expr: v.id, name: 'last_' + short }, name: L(`${v.name}: merken`, `${v.name}: remember`), about: L('Legt den Messwert in einer Variable ab.', 'Keeps the value in a variable.'), from },
          { type: 'aggregate', preset: { expr: v.id, name: ('mean_' + short).slice(0, 16) }, name: L(`${v.name}: auswerten`, `${v.name}: aggregate`), about: L('Mittelwert, Größter, Änderung und mehr über die letzten Sekunden.', 'Average, largest, change and more over the last seconds.'), from })
      }
      if (!first) for (const o of scope.outputs.filter(o => o.module === m.id)) own.push({ type: 'switch', preset: { output: o.id }, name: L(`${o.name}: schalten`, `${o.name}: switch`), about: L('An, aus, kurz an oder auf einen Wert.', 'On, off, on for a moment or to a level.') })
      for (const f of steps) if (f.module === m.id && f.type !== 'phase') own.push({ type: f.type, preset: {}, name: L(f.name), about: L(f.about) })
      return [m, own]
    }).filter(([, l]) => l.length)
  }, [scope, first]) // eslint-disable-line
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = list.map(([m, l]): [Module, Choice[]] => [m, words.length ? l.filter(c => words.every(w => (L(m.name) + ' ' + c.name + ' ' + c.about).toLowerCase().includes(w))) : l]).filter(([, l]) => l.length)

  return <Dialog title={first ? L('Womit soll es beginnen?', 'What should it start with?') : L('Was soll als Nächstes passieren?', 'What should happen next?')} close={close}>
    <input type="search" autoFocus value={find} onChange={e => setFind(e.target.value)} placeholder={L('Suchen, zum Beispiel Höhe', 'Search, for example height')} aria-label={L('Suchen', 'Search')} />
    <ul className="picker-list">{shown.map(([m, l]) => {
      const wide = open === m.id || words.length > 0 || shown.length === 1
      return <li key={m.id}><button className="mod" aria-expanded={wide} onClick={() => setOpen(open === m.id ? '' : m.id)}><i style={{ background: colorOf(m) }}><Icon name={signOf('', m)} size={20} /></i><span><b>{L(m.name)}</b><small>{L(m.about)}</small></span><em>{l.length}</em></button>
        {wide && <ul>{l.map((c, i) => <li key={i}><button onClick={() => pick(c.type, c.preset)}><i style={{ color: colorOf(m) }}><Icon name={signOf(c.type, m)} size={18} /></i><span><b>{c.name}</b><small>{c.about}</small>{c.from && <small className="src">{L('Quelle: ', 'Source: ')}{c.from}</small>}</span></button></li>)}</ul>}</li>
    })}</ul>
    {!shown.length && <p className="quiet">{L('Nichts gefunden.', 'Nothing found.')}</p>}
    {!first && !scope.outputs.length && <p className="quiet">{L('Kamera, Licht und Sensoren erscheinen hier, sobald sie unter Bauen im Nutzlastfach liegen.', 'Camera, light and sensors appear here as soon as they are in the payload bay, see Build.')}</p>}
  </Dialog>
}
