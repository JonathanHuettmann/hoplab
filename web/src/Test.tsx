// SPDX-License-Identifier: GPL-3.0-or-later
// Everything that flies in the computer: a single flight to watch, a series with failures, and the igniter circuit with a lamp.
import type { ReactNode } from 'react'
import { useLang } from './lang'

export type Part = '' | 'series' | 'lamp'
export function TestFlights({ part, children }: { part: Part; children: ReactNode }) {
  const { L } = useLang(), parts: [Part, string][] = [['', L('Einzelflug', 'Single flight')], ['series', L('Serie mit Pannen', 'Series with failures')], ['lamp', L('Zündkreis', 'Igniter circuit')]]
  return <div className="test"><nav className="test-tabs" aria-label={L('Testflug', 'Test flight')}>{parts.map(([p, name]) => <a key={p} href={'#test' + (p && '/' + p)} aria-current={p === part ? 'page' : undefined}>{name}</a>)}</nav>{children}</div>
}
