// SPDX-License-Identifier: GPL-3.0-or-later
export type Text = { de: string; en: string }
export type Issue = { level: 'error' | 'warning' | 'info'; text: Text; area: string }
export type Part = { name: Text; mass: number; height: number }
export type Report = {
  parts: Part[]; mass: number; payloadMass: number; payloadUsed: number; cg: number; thrustRatio: number; tipAngle: number
  propellant: number; apogee: number; topSpeed: number; hoverPower: number; hoverTime: number; issues: Issue[]
}
export type Module = {
  id: string; name: Text; about: Text; color: string; mass: number; height: number; connection: string; own: boolean
  outputs: { id: string; name: Text }[]; signals: { id: string; name: Text; unit: string }[]
}
export type Motor = { id: string; name: string; mass: number; propellant: number }
export type Info = {
  version: string; system: string; simulator: boolean; motors: Motor[]; modules: Module[]; moduleProblems: string[]; moduleDir: string
  faults: { id: string; name: Text }[]; bay: { height: number; mass: number }
}
export type Channel = { name: string; signal: string; label: Text; unit: string }
export type Program = { lua: string; issues: Issue[]; channels: Channel[] }
export type Plan = { report: Report; program: Program }
export type RocketConfig = { motor: string; count: number; fins: boolean; assist: number }
export type Placed = { uid: string; module: string }
export type Block = {
  id: string; type: string; x: number; y: number
  phase?: string; signal?: string; op?: string; value?: number; output?: string; mode?: string; text?: string
}
export type Project = { name: string; rocket: RocketConfig; payload: Placed[]; wiring: { nodes: Block[]; edges: { from: string; to: string }[] } }
export type FlightResult = {
  ok: boolean; outcome: string; wind: number; apogee: number; topSpeed: number; touchdown: number; sideways: number; distance: number
  maxTilt: number; time: number; energy: number; error?: string; payload?: string
}
export type State = {
  connected: boolean; time: number; phase: string; armed: boolean; height: number; climb: number; north: number; east: number
  roll: number; pitch: number; yaw: number; volts: number; amps: number; sats: number; fix: number; values: Record<string, number>
}
export type Status = {
  kind: 'sim' | 'usb'; stage: 'starting' | 'ready' | 'flying' | 'finished' | 'failed'; state: State; t: number; channels: Channel[]
  result: FlightResult | null; error: string
}
export type FlightEvent = { time: number; kind: string; text: string; height: number }
export type Sample = { t: number; phase: string; height: number; climb: number; north: number; east: number; roll: number; pitch: number; yaw: number; volts: number; amps: number; values?: Record<string, number> }
export type CheckStatus = {
  running: boolean; verdict: '' | 'passed' | 'failed' | 'stopped'; error: string; issues: Issue[]
  flights: { fault: string; name: Text; done: boolean; passed: boolean; result: FlightResult | null }[]
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch('/api/' + path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-HopLab': '1' }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({ error: r.statusText }))
  if (!r.ok) throw new Error(d.error || r.statusText)
  return d
}
export const get = <T,>(path: string) => call<T>(path)
export const post = <T,>(path: string, body: unknown = {}) => call<T>(path, body)

export function save(name: string, content: string, type = 'text/plain') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
