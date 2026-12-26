// SPDX-License-Identifier: GPL-3.0-or-later
// The steps of a flight from the launch pad: live while it flies, or later from its recording. The server sends only what is new.
import { useEffect, useState } from 'react'
import { ApiError, get, type FlightResult, type Project } from '../api'
import { same } from '../merge'
import { Clock } from '../playhead'
import type { Moment, Ran, Trial } from './replay'

export type Recorded = { id: string; project: Project; trial: Trial; clock: Clock }
type Part = { project?: Project; ran: Ran[]; curve: Moment[]; at: [number, number]; live: boolean; result: FlightResult | null }

export function useRecorded(flight: string): { flight: Recorded | null; error: string } {
  const [rec, setRec] = useState<{ flight: Recorded | null; error: string }>({ flight: null, error: '' })
  useEffect(() => {
    setRec({ flight: null, error: '' })
    if (!flight) return
    let alive = true, timer = 0, at = [0, 0], had: Recorded | null = null
    const ask = async () => {
      try {
        const d = await get<Part>(`flights/${flight}/steps?steps=${at[0]}&curve=${at[1]}`)
        if (!alive) return
        at = d.at
        if (!had || d.ran.length || d.curve.length || d.live !== !!had.trial.live) {
          const clock: Clock = had?.clock ?? new Clock(), ran: Ran[] = [...(had?.trial.ran ?? []), ...d.ran], old: Moment[] = had?.trial.curve ?? []
          if (d.curve.length) clock.add(old.at(-1)?.time ?? NaN, d.curve.at(-1)!.time)
          had = { id: flight, project: had?.project ?? d.project!, clock, trial: { result: d.result, ran, curve: [...old, ...d.curve], live: d.live, cut: ran.length >= 20000 } }
          setRec({ flight: had, error: '' })
        }
        if (d.live) timer = window.setTimeout(ask, 200)
      } catch (e) {
        if (!alive) return
        if (e instanceof ApiError && !had) setRec({ flight: null, error: e.message })
        else if (!(e instanceof ApiError)) timer = window.setTimeout(ask, 1500) // the network was away for a moment
      }
    }
    ask()
    return () => { alive = false; clearTimeout(timer) }
  }, [flight])
  return rec
}

/** What decides how a blueprint flies. Positions and notes do not. */
const logic = (p: Project) => ({ rocket: p.rocket, payload: p.payload, nodes: p.wiring.nodes.map(({ x, y, label, ...b }) => b), edges: p.wiring.edges.map(e => [e.from, e.to, e.else ? '' : e.filter?.trim() || '', !!e.else]) }) // eslint-disable-line
export const sameFlight = (a: Project, b: Project) => same(logic(a), logic(b))
