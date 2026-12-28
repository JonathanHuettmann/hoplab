// SPDX-License-Identifier: GPL-3.0-or-later
import type { HopPart, Info, Placed, Project, RocketConfig, Text } from './api'

const HIGH_EVENTS = ['RELEASE', 'UNFOLD', 'FLIP']
export const EVENTS = ['BOOST', 'BOOST2', 'COAST', 'RELEASE', 'UNFOLD', 'FALL', 'FLIP', 'BRAKE', 'LAND', 'DONE', 'EMERGENCY']

/** The only throttled engine so far, see engines/ */
export const ENGINE = 'hybrid-80n'

/** Legs of the parts library for the large rocket with the throttled engine, see rocket.EngineVehicle */
export const legsScale = { radius: 430 / 270, mass: 380 / 130 }

/** The kilometre rocket, see internal/rocket/high.go, and the parts it starts with */
export const HIGH = 'high'
export const highParts = { motor: 'motor-cesaroni-j453', battery: 'battery-tattu-r-line-6-0-sq-6s-1480', drive: 'drive-f60-pro-v-1950-5147', legs: 'legs-folding' }
export const highScale = { radius: 1.7, mass: 2 }

/** The camera ring makes the rocket this much longer, in mm. See internal/rocket/camera.go */
export const CAMERA_RING = 34
/** The two cameras in the ring as wiring and shopping see them: one more module, called cam */
export const CAMERAS = 'cam'
export const withCameras = (p: Project): Placed[] => (p.rocket.camera && !p.rocket.engine ? [...p.payload, { uid: CAMERAS, module: p.rocket.camera }] : p.payload)
export const CAMERA = 'camera-xiao-sense'

/** The part of a module, as high as the team has measured it. Undefined if the part is not on this computer. */
export function partOf(parts: HopPart[], m: Placed) {
  const p = parts.find(x => x.kind === 'payload' && x.id === m.module)
  return p && m.height ? { ...p, height: m.height } : p
}

/** Which rocket it is: '' the standard one, HIGH or the id of a throttled engine */
export const variant = (c: RocketConfig) => c.engine || c.airframe || ''
export const eventsOf = (c: RocketConfig) => EVENTS.filter(e => variant(c) !== HIGH ? !HIGH_EVENTS.includes(e) && (!c.engine || e !== 'BOOST2') : e !== 'BOOST2')

/** The parts a rocket is built from. Those left open are the standard ones, see rocket.Standard... */
export function kitOf(parts: HopPart[], c: RocketConfig) {
  const find = (kind: HopPart['kind'], id: string) => parts.find(p => p.kind === kind && p.id === id)
  return {
    motor: find('solid-motor', c.motor), battery: find('battery', c.battery || 'battery-4s-1500'),
    drive: find('propeller-drive', c.drive || 'drive-2207-5in'), legs: find('legs', c.legs || 'legs-damped'), camera: c.camera && !c.engine ? find('payload', c.camera) : undefined,
  }
}
export type Kit = ReturnType<typeof kitOf>

/** Length the launch tower guides the rocket, 0 without one, and the landing point beside it. Matches Config.Tower in internal/rocket. */
export const AWAY = 10
export const towerOf = (c: RocketConfig) => {
  const rail = variant(c) === HIGH ? c.rail || 2.2 : 0, a = ((c.toward ?? 0) * Math.PI) / 180
  return { rail, north: rail ? AWAY * Math.cos(a) : 0, east: rail ? AWAY * Math.sin(a) : 0 }
}

/** Failures that make sense for a rocket. Matches Fault.Fits in internal/sim. */
export const faultsOf = (info: Info, c: RocketConfig, satellite: boolean, folds: boolean, hover = false) => { const high = variant(c) === HIGH; return info.faults.filter(f => (!hover || f.hover) && (f.any || high ? f.high ? !f.release || satellite : !f.engine && ['no-ignition', 'late-ignition', 'range-stuck', 'weak-battery'].includes(f.id) : !f.high && !!f.engine === !!c.engine) && (!f.folding || folds) && (!f.flaps || !!(c.fins && c.largeFins && c.finFlaps && !c.engine && !c.airframe)) && c.count >= (f.motors ?? 0) && (!f.pairs || c.stages === 2)) }

/** Name of a module, numbered if several have the same. Matches wiring.Compile. */
export function moduleName(payload: Placed[], i: number, part: HopPart, L: (t: Text) => string) {
  const title = (p: Placed) => p.name?.trim() || p.module
  const n = payload.slice(0, i + 1).filter(p => title(p) === title(payload[i])).length
  return (payload[i].name?.trim() || L(part.name)) + (n > 1 ? ' ' + n : '')
}

// The example every new project starts with: film the way down, record everything, report a height.
export const example = (de: boolean): Project => ({
  name: de ? 'Erste Rakete' : 'First rocket',
  rocket: { motor: 'd9', count: 1, fins: true, assist: 1.3, camera: CAMERA },
  payload: [{ uid: 'm1', module: 'air' }],
  wiring: {
    nodes: [
      { id: 'n1', type: 'phase', phase: 'BOOST', x: 40, y: 125 },
      { id: 'n2', type: 'record', mode: 'start', x: 280, y: 40 },
      { id: 'n3', type: 'switch', output: 'cam.video', mode: 'on', x: 280, y: 210 },
      { id: 'n4', type: 'value', signal: 'height', op: '>', value: 20, x: 40, y: 456 },
      { id: 'n5', type: 'once', x: 280, y: 456 },
      { id: 'n6', type: 'message', text: de ? '20 m erreicht' : '20 m reached', x: 520, y: 456 },
      { id: 'n7', type: 'phase', phase: 'FALL', x: 40, y: 703 },
      { id: 'n8', type: 'switch', output: 'cam.shutter', mode: 'pulse', value: 0.5, x: 280, y: 703 },
    ],
    edges: [{ from: 'n1', to: 'n2' }, { from: 'n1', to: 'n3' }, { from: 'n4', to: 'n5' }, { from: 'n5', to: 'n6' }, { from: 'n7', to: 'n8' }],
  },
})

const KEY = 'hoplab-project'

/** Reads a project from storage or a file and rejects anything that does not look like one. */
export function parse(json: string): Project {
  const p = JSON.parse(json)
  const ok = p && typeof p.name === 'string' && p.rocket && typeof p.rocket.motor === 'string' && typeof p.rocket.count === 'number'
    && Array.isArray(p.payload) && p.payload.every((m: any) => typeof m?.uid === 'string' && typeof m.module === 'string') && Array.isArray(p.wiring?.nodes) && Array.isArray(p.wiring?.edges)
    && p.wiring.nodes.every((n: any) => typeof n.id === 'string' && typeof n.x === 'number' && typeof n.y === 'number')
  if (!ok) throw new Error('not a HopLab project')
  return p
}

export function load(de: boolean): Project {
  try { return parse(localStorage.getItem(KEY) ?? '') } catch { return example(de) }
}
export const store = (p: Project) => { try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* private mode */ } }

/** A free id such as m3 or n12. */
export function freeId(prefix: string, used: string[]) {
  let i = 1
  while (used.includes(prefix + i)) i++
  return prefix + i
}
