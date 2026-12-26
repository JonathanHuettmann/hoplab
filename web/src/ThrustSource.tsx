// SPDX-License-Identifier: GPL-3.0-or-later
import type { HopPart } from './api'
import { useLang } from './lang'
import { Mark } from './ui'

/** How sure the thrust of the propellers is, and the way to measure it. Parts from the thrust stand are named measured-*. */
export function ThrustSource({ drive }: { drive: HopPart }) {
  const { L, N } = useLang(), d = drive.drive!, most = Math.max(...d.tests.flatMap(t => t.rows.map(r => r[1]))), own = drive.id.startsWith('measured-')
  return <p className="thrust-source"><Mark kind={own ? 'good' : 'info'} /><span>{L(`Bis ${N(most)} g Schub je Motor, `, `Up to ${N(most)} g of thrust per motor, `)}
    {own ? L('auf dem Prüfstand gemessen.', 'measured on the thrust stand.') : <>{d.estimate ? L('geschätzt.', 'an estimate.') : L('noch nicht selbst gemessen.', 'not measured by yourself yet.')} <a href="#stand">{L('Auf dem Prüfstand messen', 'Measure it on the thrust stand')}</a></>}</span></p>
}
