// SPDX-License-Identifier: GPL-3.0-or-later
// Live data from the server. Kept outside React state so that 20 updates a second only redraw what shows them.
import { useSyncExternalStore } from 'react'
import type { CheckStatus, FlightEvent, Room, Status } from './api'

type Live = { online: boolean; session: number; status: Status | null; events: FlightEvent[]; check: CheckStatus | null; room: Room }
let live: Live = { online: true, session: 0, status: null, events: [], check: null, room: { rocket: '', watchers: 0 } }
const listeners = new Set<() => void>()
const set = (p: Partial<Live>) => { live = { ...live, ...p }; listeners.forEach(f => f()) }

let source: EventSource | null = null
export function connect() {
  source?.close()
  source = new EventSource('/api/stream')
  const on = <T,>(name: string, f: (d: T) => void) => source!.addEventListener(name, e => f(JSON.parse((e as MessageEvent).data)))
  source.onopen = () => set({ online: true, events: [], status: null })
  source.onerror = () => { if (live.online) set({ online: false }) }
  on<boolean>('reset', () => set({ session: live.session + 1, events: [], status: null }))
  on<Status | null>('status', status => { if (status || live.status) set({ status }) })
  on<FlightEvent>('event', e => set({ events: [...live.events, e] }))
  on<Room>('room', room => set({ room }))
  on<CheckStatus>('check', check => set({ check }))
}

export function useLive<T>(select: (l: Live) => T): T {
  return useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f) }, () => select(live))
}
export const now = () => live
