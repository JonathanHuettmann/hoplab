// SPDX-License-Identifier: GPL-3.0-or-later
// Live data from the server. Kept outside React state so that 20 updates a second only redraw what shows them.
import { useSyncExternalStore } from 'react'
import type { CheckStatus, FlightEvent, Room, Sample, Status } from './api'
import { Playhead } from './playhead'

type Live = { online: boolean; session: number; status: Status | null; events: FlightEvent[]; track: Sample[]; check: CheckStatus | null; room: Room }
let live: Live = { online: true, session: 0, status: null, events: [], track: [], check: null, room: { rocket: '', watchers: 0 } }
const listeners = new Set<() => void>()
const set = (p: Partial<Live>) => { live = { ...live, ...p }; listeners.forEach(f => f()) }

let head = new Playhead()
const seconds = () => performance.now() / 1000
/** Moves the live picture on and returns its time in the flight, or null without data. */
export const advance = (dt: number) => (live.track.length ? head.move(seconds(), dt, live.track.at(-1)!.t) : null)

let source: EventSource | null = null
export function connect() {
  source?.close()
  source = new EventSource('/api/stream')
  const on = <T,>(name: string, f: (d: T) => void) => source!.addEventListener(name, e => f(JSON.parse((e as MessageEvent).data)))
  source.onopen = () => { head = new Playhead(); set({ online: true, events: [], track: [], status: null }) }
  source.onerror = () => { if (live.online) set({ online: false }) }
  on<boolean>('reset', () => { head = new Playhead(); set({ session: live.session + 1, events: [], track: [], status: null }) })
  on<Sample[]>('track', more => { head.add(seconds(), live.track.at(-1)?.t ?? NaN, more.at(-1)!.t); set({ track: [...live.track, ...more].slice(-3000) }) })
  on<Status | null>('status', status => { if (status || live.status) set({ status }) })
  on<FlightEvent>('event', e => set({ events: [...live.events, e] }))
  on<Room>('room', room => set({ room }))
  on<CheckStatus>('check', check => set({ check }))
}

export function useLive<T>(select: (l: Live) => T): T {
  return useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f) }, () => select(live))
}
export const now = () => live
