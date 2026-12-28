// SPDX-License-Identifier: GPL-3.0-or-later
// How good the data is, always in view: do the messages arrive, how old are they, does the rocket hear us?
import { silent } from '../announce'
import { useLang } from '../lang'
import { useStation } from './data'

/** 4 good, 3 with gaps, 2 poor, 0 nothing. Everything else in the station is only as true as this. */
const level = (arrived: number) => (arrived >= 95 ? 4 : arrived >= 80 ? 3 : arrived > 0 ? 2 : 0)

export function Quality() {
  const { L, N } = useLang(), s = useStation(), st = s.state
  if (!s.id) return null
  const seen = s.values.get('LINK.arrived'), gone = s.live && !!st && (silent(st) || !st.connected), notes: string[] = []
  let arrived: number
  if (s.live) {
    if (!st) return null
    arrived = gone ? 0 : 100 - st.loss
    if (gone) notes.push(st.age >= 0 ? L(`letzte vor ${N(st.age)} s`, `last ${N(st.age)} s ago`) : L('noch keine', 'none yet'))
    else {
      notes.push(L(`${N(arrived)} % kommen an`, `${N(arrived)} % arrive`))
      if (s.real) notes.push(st.echo >= 0 && st.echo < 3.5 ? L(`Antwort nach ${N(st.delay * 1000)} ms`, `answer after ${N(st.delay * 1000)} ms`) : L('Rakete hört euch nicht', 'rocket does not hear you'))
    }
  } else {
    if (!s.recorded) return null
    if (s.recorded.meta.board) return <span className="quality" id="quality"><b>{L('Von der Speicherkarte', 'From the memory card')}</b><small>{L('ohne Funk, also ohne Lücken durch Funk', 'no radio, so no gaps from radio')}</small></span>
    if (!seen) return null // the first second has not been counted yet
    arrived = seen.value
    notes.push(arrived > 0 ? L(`${N(arrived)} % kamen an`, `${N(arrived)} % arrived`) : L('in diesem Moment kam nichts an', 'nothing arrived at this moment'))
  }
  const deaf = s.live && s.real && !gone && !(st!.echo >= 0 && st!.echo < 3.5), n = Math.min(level(arrived), deaf ? 2 : 4)
  const word = n === 4 ? L('gut', 'good') : n === 3 ? L('mit Lücken', 'with gaps') : n === 2 ? L('schlecht', 'poor') : s.live ? L('kein Signal', 'no signal') : L('Funkpause', 'radio silent')
  return <span className={'quality q' + n} id="quality" role="status" aria-label={L('Datenqualität', 'Data quality')}>
    <svg viewBox="0 0 20 16" width="20" height="16" aria-hidden="true">{[1, 2, 3, 4].map(i => <rect key={i} x={(i - 1) * 5} y={16 - i * 4} width="4" height={i * 4} className={i <= n ? 'on' : ''} />)}{n === 0 && <path d="M2 2 L10 10 M10 2 L2 10" />}</svg>
    <b>{L('Daten', 'Data')}: {word}</b><small>{notes.join(', ')}</small></span>
}
