// SPDX-License-Identifier: GPL-3.0-or-later
// One flight for all windows: the one going on now or a recorded one.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { get, type Channel, type FlightEvent, type Info, type Plan, type Project, type Sample, type State } from '../api'
import { useLive } from '../live'
import { Clock } from '../playhead'
import { resolve, type Latest } from './quantities'

export type FlightMeta = { id: string; name: string; project: string; kind: 'sim' | 'real' | 'file'; by: string; note: string; started: string; seconds: number; height: number; open: boolean; size: number; board: boolean; hoplab: string; steps?: boolean }
export type Recorded = { meta: FlightMeta; track: Sample[]; events: FlightEvent[]; seconds: number; settings: Record<string, number>; origin: [number, number] | null; project: Project | null }

export type Station = {
  id: string            // of the flight, '' without one
  live: boolean
  real: boolean
  now: number           // s since the start of the recording
  at: number | null     // moment being looked at, null for live
  setAt: (t: number) => void
  seconds: number
  values: Map<string, Latest>
  events: FlightEvent[]
  channels: Channel[]
  recorded: Recorded | null
  origin: [number, number] | null
  state: State | null
  project: Project      // the rocket that flies or flew
  info: Info
  plan: Plan | null
  mine: boolean         // may change something on the rocket
}
export const StationContext = createContext<Station>(null!)
export const useStation = () => useContext(StationContext)

/** Values of the moment, asked for once for all windows. */
export function useValues(id: string, live: boolean, at: number | null) {
  const [data, setData] = useState<{ id: string; now: number; values: Map<string, Latest> }>({ id: '', now: 0, values: new Map() }), want = useRef(at)
  want.current = at
  useEffect(() => {
    if (!id) return
    let alive = true, timer = 0, asked: number | null | undefined
    const ask = async () => {
      if (live || asked !== want.current) {
        asked = want.current
        try {
          const d = await get<{ now: number; values: Latest[] }>(`flights/${id}/values${asked === null ? '' : '?at=' + asked}`)
          if (alive) setData({ id, now: d.now, values: new Map(d.values.map(v => [v.key, v])) })
        } catch { /* the page says when HopLab is gone */ }
      }
      if (alive) timer = window.setTimeout(ask, live ? 250 : 80)
    }
    ask()
    return () => { alive = false; clearTimeout(timer) }
  }, [id, live])
  return data.id === id ? data : { id, now: 0, values: new Map<string, Latest>() }
}

export type Curves = { from: number; to: number; curves: Record<string, [number, number][]>; clock?: Clock }

/** Curves of some values. Live ones show the last `span` seconds, recorded ones the section from-to. */
export function useCurves(ids: string[], span: number, section: [number, number] | null, steps: number) {
  const s = useStation(), [data, setData] = useState<Curves | null>(null)
  const list = ids.map(i => resolve(i, s.values, s.channels)), keys = list.map(r => r.key).join('\n')
  const from = section?.[0], to = section?.[1]
  useEffect(() => {
    if (!s.id || !keys) { setData(null); return }
    let alive = true, timer = 0, newest = NaN
    const clock = new Clock()
    const q = keys.split('\n').map(k => 'key=' + encodeURIComponent(k)).join('&')
    const ask = async () => {
      const part = s.live ? (span ? `&last=${span + 2}` : '') : `&from=${from ?? 0}&to=${to ?? s.seconds}`
      try { const d = await get<Curves>(`flights/${s.id}/curves?${q}${part}&steps=${Math.round(steps)}`); if (alive) { if (s.live) { clock.add(newest, d.to); newest = d.to; d.clock = clock } setData(d) } } catch { /* see above */ }
      if (alive && s.live) timer = window.setTimeout(ask, 200)
    }
    ask()
    return () => { alive = false; clearTimeout(timer) }
  }, [s.id, s.live, keys, span, from, to, s.seconds, Math.round(steps / 100)]) // eslint-disable-line
  return { list, data }
}

/** The flight as a path in space. Asked for by the map and the 3D view. */
export function useTrack(): Sample[] {
  const s = useStation(), live = useLive(l => l.track), recorded = s.recorded
  return useMemo(() => (s.live ? live : recorded?.track ?? []), [s.live, live, recorded])
}
