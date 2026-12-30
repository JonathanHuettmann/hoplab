// SPDX-License-Identifier: GPL-3.0-or-later
import type { Catalog } from './wire/catalog'

export type Text = { de: string; en: string }
export type Issue = { level: 'error' | 'warning' | 'info'; text: Text; area: string; node?: string; fixes?: { text: Text; rocket: RocketConfig }[] }
export type Part = { name: Text; mass: number; height: number; place: string }
export type Report = {
  parts: Part[]; mass: number; payloadMass: number; payloadUsed: number; cg: number; thrustRatio: number; gap?: number; tipAngle: number
  propellant: number; apogee: number; topSpeed: number; hoverPower: number; hoverTime: number; fullCurrent: number; speedLimit: number; issues: Issue[]
  engine?: { most: number; burn: number; need: number; hop: number; speed: number; folding: boolean }
  high?: { fall: number; fallTime: number; railSpeed: number; margin: number; satellite: number; folding: boolean; energy: number }
}
export type Motor = { id: string; name: string; diameter: number; length: number; mass: number; propellant: number }
/** A part in the open part format, see docs/part-format.md */
export type HopPart = {
  kind: 'payload' | 'solid-motor' | 'battery' | 'propeller-drive' | 'legs'; id: string; version: string; name: Text; about: Text; author?: string; license?: string; source?: string; price?: { amount: number; currency: string; date?: string }; library: boolean; category?: string
  color: string; mass: number; height: number; model?: string; connection?: string; driver?: string; own: boolean; motor?: Motor
  battery?: { cells: number; capacity: number; maxCurrent: number; width: number; depth: number }
  drive?: { diameter: number; pitch: number; kv: number; estimate: boolean; tests: { cells: number; rows: number[][] }[] }
  camera?: { width: number; height: number; depth: number }
  legs?: { radius: number; clearance: number; stiffness: number; damping: number; folds?: number }
  outputs: { id: string; name: Text }[]; signals: { id: string; name: Text; unit: string }[]; settings: Setting[]
}
export type Setting = {
  id: string; name: Text; type: 'number' | 'switch' | 'choice'; unit?: string; min: number; max: number; step?: number
  options?: { value: string; name: Text }[]; default: number | boolean | string
}
export type Info = {
  wiring: Catalog
  version: string; lan: boolean; system: string; simulator: boolean; parts: HopPart[]; partProblems: string[]; partDir: string; partFormat: string
  faults: { id: string; name: Text; motors?: number; pairs?: boolean; engine?: boolean; folding?: boolean; flaps?: boolean; high?: boolean; release?: boolean; hover?: boolean; any?: boolean }[]; bay: { height: number; mass: number }; highBay: { height: number; mass: number }; tallBay: { height: number; mass: number }
}
export type Channel = { name: string; signal: string; label: Text; unit: string }
export type Program = { lua: string; issues: Issue[]; channels: Channel[] }
export type Plan = { report: Report; program: Program }
export type RocketConfig = { motor: string; count: number; stages?: number; fins: boolean; largeFins?: boolean; finFlaps?: boolean; tallBay?: boolean; clearBay?: boolean; camera?: string; assist: number; battery?: string; drive?: string; legs?: string; engine?: string; airframe?: string; hop?: number; speed?: number; rail?: number; toward?: number }
export type Placed = {
  uid: string; module: string; name?: string; mass?: number; height?: number; settings?: Record<string, Setting['default']>
  signals?: Record<string, { off?: boolean; offset?: number }>
}
export type Block = {
  id: string; type: string; x: number; y: number
  phase?: string; signal?: string; op?: string; value?: number; output?: string; mode?: string; text?: string; expr?: string; name?: string; count?: number; label?: string
}
export type Route = { from: string; to: string; filter?: string; else?: boolean; label?: string }
export type Project = { name: string; rocket: RocketConfig; payload: Placed[]; wiring: { nodes: Block[]; edges: Route[] }; make?: Partial<MakeSettings>; colours?: { body?: string; accent?: string; inner?: string }; station?: Layout[] }
/** Windows of the ground station that the team shares, see station/layout.ts */
export type Pane = { id: string; type: string; x: number; y: number; w: number; h: number; ids?: string[]; span?: number }
export type Layout = { id: string; name: string; by?: string; panes: Pane[] }
export type MakeSettings = { tube: number; wall: number; gap: number; printTube: boolean; antenna?: '868' | '2440' }
export type FlightResult = {
  ok: boolean; outcome: string; wind: number; apogee: number; topSpeed: number; touchdown: number; sideways: number; distance: number
  maxTilt: number; time: number; energy: number; error?: string; payload?: string
  hover?: { time: number; drift: number; taut: number }
  satellite?: { out: boolean; height: number; speed: number; time: number; distance: number; struck: boolean }
}
export type State = {
  connected: boolean; age: number; loss: number; time: number; phase: string; armed: boolean; height: number; climb: number; north: number; east: number
  roll: number; pitch: number; yaw: number; volts: number; amps: number; sats: number; fix: number; values: Record<string, number>; mode?: number; origin?: [number, number]
  echo: number; delay: number; key: '' | 'none' | 'ours' | 'other'; cable: boolean; card: '' | 'ok' | 'bad'; blur: number
}
export type Status = {
  kind: 'sim' | 'real'; stage: 'starting' | 'ready' | 'flying' | 'finished' | 'failed'; state: State; t: number; channels: Channel[]
  result: FlightResult | null; error: string; count: number; wind: number; fault: string; hover?: number; flight?: string; recorded?: string; ticks?: Record<string, { by: string; at: string }>
}
/** One point of the checklist on the launch site, see internal/server/checklist.go */
export type Point = { id: string; part: 'site' | 'rocket' | 'last' | 'after'; name: Text; why: Text }
/** A ready-made rocket to start from, see rockets/ */
export type ReadyMade = {
  id: string; name: Text; about: Text; purpose: string[]; project: Project; apogee: number; mass: number; motor: string; issues: number
  tested: { flights: number; landed: number; wind: number; height: [number, number, number] } | null
}
export type Room = { saves: number; recording: boolean }
/** Who has the project open. Launch control: may launch and clear the pad */
export type Person = { id: string; name: string; you: boolean; control: boolean }
export type Space = { id: string; people: Person[]; fresh: boolean; real: { at: string; project: string; name: string } | null }
/** Wind sensor at the launch site, speeds in m/s */
export type Wind = { at: string; connected: boolean; now: number; mean: number; gust: number; from: number | null; aloft: number; level: '' | 'good' | 'warn' | 'bad'; seconds: number; error: string }
/** One version of a project on the HopLab computer */
export type Saved = { id: string; rev: number; name: string; by: string; time: string; project?: Project }
/** The sensor board on the desk, see internal/measure. One for everybody, like the real rocket */
export type BoardChannel = { id: string; device: string; sensor: string; name: Text; unit: string; digits: number }
export type Remark = { t: number; text: string; auto: boolean }
export type Board = {
  session: number; at: string; pretend: boolean; open: boolean; error: string; board: string; found: string[]; missing: string[]; wanted: string[]; settings: Record<string, string>
  channels: (BoardChannel & { last: number; age: number; every: number })[]; now: number
  recording: { id: string; name: string; by: string; seconds: number; count: number; marks: Remark[]; start: number } | null
}
export type Recorded = BoardChannel & { count: number; min: number; max: number; mean: number; sd: number }
export type Measurement = {
  id: string; name: string; by: string; note: string; started: string; ended: string | null; seconds: number; stopped?: string; simulated: boolean; board: string; hoplab: string
  settings: Record<string, string>; channels: Recorded[]; marks: Remark[]
}
export type Curve = Recorded & { points: [number, number][] }
export type FlightEvent = { time: number; at?: number; kind: string; text: string; height: number }
export type Sample = { t: number; phase: string; height: number; climb: number; north: number; east: number; roll: number; pitch: number; yaw: number; volts: number; amps: number; values?: Record<string, number>; engine?: EnginePoint }
/** The throttled engine at one moment, see sim.Point */
export type EnginePoint = { thrust: number; valve: number; tank: number; chamber: number; swing: number; x: number; y: number; legs: number; arms?: number; tilt: number; satellite?: [number, number, number] }
export type CheckStatus = {
  by: string; wind: number; running: boolean; waiting: boolean; verdict: '' | 'passed' | 'failed' | 'stopped'; error: string; issues: Issue[]
  flights: { fault: string; name: Text; done: boolean; passed: boolean; result: FlightResult | null }[]
}

export class ApiError extends Error { constructor(message: string, readonly status: number, readonly data: unknown) { super(message) } }

async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch('/api/' + path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-HopLab': '1' }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({ error: r.statusText }))
  if (!r.ok) throw new ApiError(d.error || r.statusText, r.status, d)
  return d
}
export const get = <T,>(path: string) => call<T>(path)
export const post = <T,>(path: string, body: unknown = {}) => call<T>(path, body)

/** A design from OpenRocket and the rockets of HopLab that could do its job, see internal/openrocket. */
export type Imported = {
  design: {
    name: string; designer: string; program: string; length: number; diameter: number; stages: number; pods: boolean; configs: { id: string; name: string }[]; config: string
    motors: { maker: string; name: string; diameter: number; count: number }[]; masses: { name: string; mass: number; length: number; payload: boolean }[]
    height: number; speed: number; weight: number; outdated: boolean
  }
  masses: number[]
  fit: { options: { id: 'motor' | 'height' | 'first'; rocket: RocketConfig; motors: string; same: boolean; height: number; speed: number; mass: number }[]; dropped: boolean; unknown: string[]; unfit: string[] }
  project?: Project
}
export const importDesign = (file: File, q: { config?: string; masses?: number[]; take?: string }) =>
  sendFile<Imported>('openrocket?' + new URLSearchParams({ ...(q.config && { config: q.config }), ...(q.masses && { masses: q.masses.join() }), ...(q.take && { take: q.take }) }), file)

export const importPart = (file: File) => sendFile<HopPart[]>('parts/import?name=' + encodeURIComponent(file.name), file)

async function sendFile<T>(to: string, file: File): Promise<T> {
  const r = await fetch('/api/' + to, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-HopLab': '1' }, body: file })
  const d = await r.json().catch(() => ({ error: r.statusText }))
  if (!r.ok) throw new Error(d.error || r.statusText)
  return d
}

/** Sends a recorded flight, a .tlog or the .bin of a flight controller. */
export const importFlight = <T,>(file: File) => sendFile<T>('flights/import?name=' + encodeURIComponent(file.name.replace(/\.[^.]+$/, '')), file)

export function save(name: string, content: string, type = 'text/plain') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
