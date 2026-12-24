// SPDX-License-Identifier: GPL-3.0-or-later
// Choosing one part out of many: a list with key figures and, once it gets long, a search field.
import { useEffect, useRef, useState } from 'react'
import type { HopPart } from './api'
import { useLang } from './lang'

/** Every word has to appear somewhere in the name, the description or the figures. */
export const matches = (query: string, ...texts: string[]) => {
  const all = texts.join(' ').toLowerCase().replaceAll(',', '.')
  return query.toLowerCase().replaceAll(',', '.').split(/\s+/).every(w => all.includes(w))
}

export function PartPicker({ id, label, parts, value, missing, onPick, figures, clash }: { id: string; label: string; parts: HopPart[]; value?: HopPart; missing: string; onPick: (id: string) => void; figures: (p: HopPart) => string; clash?: (p: HopPart) => string }) {
  const { L } = useLang(), [query, setQuery] = useState(''), list = useRef<HTMLUListElement>(null)
  // What does not go with the other parts comes last and says why
  const found = parts.filter(p => matches(query, L(p.name), L(p.about), figures(p))).map(p => ({ p, why: clash?.(p) ?? '' }))
  const shown = [...found.filter(f => !f.why), ...found.filter(f => f.why)]
  useEffect(() => { list.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }) }, [])
  return <div className="picker">
    {parts.length > 6 && <label className="field" htmlFor={id + '-search'}>{label}<input id={id + '-search'} type="search" value={query} placeholder={L(`${parts.length} Teile durchsuchen`, `Search ${parts.length} parts`)} onChange={e => setQuery(e.target.value)} /></label>}
    {!value && <p className="problem">{L('fehlt: ', 'missing: ')}{missing}</p>}
    <ul ref={list} aria-label={label}>{shown.map(({ p, why }) => <li key={p.id}><button aria-pressed={p === value} onClick={() => onPick(p.id)}>
      <i style={{ background: p.color }} /><span><b>{L(p.name)}</b><small>{figures(p)}</small>{why && <small className="clash">{why}</small>}</span></button></li>)}
      {!shown.length && <li className="none">{L('Nichts gefunden.', 'Nothing found.')}</li>}</ul>
  </div>
}

/** What is known about a part, with a link to where it comes from. */
export function About({ part }: { part?: HopPart }) {
  const { L, N } = useLang()
  if (!part) return null
  const p = part.price
  return <>{L(part.about) && <p className="quiet">{L(part.about)}</p>}
    {part.source && <p className="quiet"><a href={part.source} target="_blank" rel="noreferrer">{L('Quelle: ', 'Source: ') + new URL(part.source).hostname.replace('www.', '')}</a>{p && `, ${N(p.amount, 2)} ${p.currency}${p.date ? L(' am ', ' on ') + p.date : ''}`}</p>}</>
}
