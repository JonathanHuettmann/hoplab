// SPDX-License-Identifier: GPL-3.0-or-later
// Every wire of the rocket as a list to tick off, for the check before the first power. The ticks stay in this browser.
import { useState } from 'react'
import { useLang } from '../lang'
import { COLOURS, devices, german, type Payload } from './wiring'

export function Lines({ payload, keep }: { payload: Payload; keep: string }) {
  const { L, lang } = useLang(), key = 'hoplab-wires-' + keep, all = devices(payload)
  const [done, setDone] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem(key) ?? '[]')) } catch { return new Set() } })
  const put = (n: Set<string>) => { setDone(n); try { localStorage.setItem(key, JSON.stringify([...n])) } catch { /* private mode */ } }
  const flip = (id: string) => { const n = new Set(done); if (!n.delete(id)) n.add(id); put(n) }
  // The module is part of the key: another module in the same place is another wire
  const rows = all.map(d => ({ d, wires: d.wires.map(w => ({ w, id: [d.name.en, w.pin, w.pad].join('|') })) })), total = rows.flatMap(r => r.wires), ok = total.filter(x => done.has(x.id)).length
  return <div className="lines">
    <p className="lines-head"><b>{L(`${ok} von ${total.length} Leitungen geprüft`, `${ok} of ${total.length} wires checked`)}</b>{ok > 0 && <button onClick={() => put(new Set())}>{L('Von vorn', 'Start again')}</button>}<a href="#make/electronics">{L('Als Zeichnung', 'As a drawing')}</a></p>
    <div className="lines-all">{rows.map(({ d, wires }) => <fieldset key={d.id}><legend>{L(d.name)}</legend>{d.note && d.id !== 'payload' && <small>{L(d.note)}</small>}
      {wires.map(({ w, id }) => <label key={id} className={done.has(id) ? 'done' : ''}><input type="checkbox" checked={done.has(id)} onChange={() => flip(id)} /><i style={{ background: COLOURS[w.colour].hex }} title={L(COLOURS[w.colour].name)} /><span>{lang === 'de' ? german(w.pin) : w.pin}</span><b>{w.pad}</b></label>)}</fieldset>)}</div>
  </div>
}
