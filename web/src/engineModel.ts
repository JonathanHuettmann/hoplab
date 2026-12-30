// SPDX-License-Identifier: GPL-3.0-or-later
// 3D model of the experimental rocket with a throttled, steerable engine. Heights follow internal/rocket/engine.go.
import * as THREE from 'three'
import type { Look } from './scene'
import { COLOURS } from './colours'
import { legsScale } from './project'

const R = 0.051, HINGE = 0.33, NOSE = 1.25
const mat = (color: number | string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o })
const up = new THREE.Vector3(0, 1, 0)

/** Moving parts of the model. */
export type Moving = {
  /** Nozzle angles in rad as in sim.Point, thrust in N */
  engine: (x: number, y: number, thrust: number) => void
  /** 0 folded, 1 open */
  legs: (open: number) => void
  /** Kilometre rocket: 0 folded, 1 open */
  arms?: (open: number) => void
  /** Kilometre rocket: the satellite has left through the hatch */
  out?: (gone: boolean) => void
}

export function engineRocket(body: THREE.Group, look: Look): Moving {
  const { config, kit, modules, cutaway, ids } = look, colours = look.colours ?? COLOURS
  let part = 'body', into: THREE.Object3D = body
  const add = (g: THREE.BufferGeometry, m: THREE.Material, y = 0, x = 0, z = 0) => {
    const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = !m.transparent; o.receiveShadow = true; o.userData.part = part
    into.add(o); return o
  }
  const glass = cutaway ? { transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide } : {}
  const cyl = (r: number, a: number, b: number, m: THREE.Material, open = false, r2 = r) => add(new THREE.CylinderGeometry(r2, r, b - a, 48, 1, open), m, (a + b) / 2)
  const carbon = () => mat('#2a2f33', { roughness: 0.45 }), steel = () => mat('#aab3b8', { metalness: 0.55, roughness: 0.35 })
  const bay = config.tallBay ? 0.133 : 0.1, top = NOSE + bay

  // Body, payload bay, nose
  cyl(R, HINGE, NOSE, mat(colours.body, glass), true)
  cyl(R + 0.0012, HINGE, HINGE + 0.012, carbon(), true)
  part = 'bay'; cyl(R + 0.0002, NOSE, top, mat(colours.body, cutaway ? { ...glass, opacity: 0.14 } : {}), true)
  if (!cutaway) for (const h of [NOSE, top]) cyl(R + 0.0008, h - 0.001, h + 0.001, carbon(), true)
  part = 'body'
  const L = 0.17, rho = (R * R + L * L) / (2 * R)
  const curve = Array.from({ length: 33 }, (_, i) => new THREE.Vector2(Math.max(0.0004, Math.sqrt(rho * rho - ((L * i) / 32) ** 2) + R - rho), (L * i) / 32))
  add(new THREE.LatheGeometry(curve, 48), mat(colours.accent, cutaway ? { ...glass, opacity: 0.3 } : {}), top)

  let y = NOSE + 0.009
  modules.forEach((m, i) => {
    const h = m.height / 1000, r = m.category === 'satellite' ? 0.033 : 0.03
    part = ids?.[i] ?? 'bay'
    if (cutaway) add(new THREE.CylinderGeometry(r, r, h - 0.0015, 40), mat(m.color), y + h / 2)
    else { const n = modules.length, b = (bay - 0.03) / n; add(new THREE.CylinderGeometry(R + 0.001, R + 0.001, b, 48, 1, true, Math.PI / 4 - 0.5, 1), mat(m.color), NOSE + 0.015 + b * (i + 0.5)) }
    y += h
  })

  if (cutaway) {
    part = 'body'; for (const h of [0.475, 0.8, 0.88, 1.06, NOSE - 0.004]) cyl(R - 0.002, h, h + 0.004, mat('#8d969c'))
    part = 'parachute'; cyl(0.045, 1.08, 1.235, mat('#f2c84b'))
    part = 'electronics'; add(new THREE.BoxGeometry(0.05, 0.06, 0.012), mat('#2f8f56'), 1.01); add(new THREE.BoxGeometry(0.03, 0.01, 0.03), mat('#2f8f56'), 1.33 + bay)
    part = 'battery'; add(new THREE.BoxGeometry(0.05, 0.055, 0.03), mat('#3d6fb4'), 0.945)
    part = 'tank'; add(new THREE.CapsuleGeometry(0.04, 0.23, 8, 40), steel(), 0.64)
    cyl(0.012, 0.455, 0.49, steel()); add(new THREE.BoxGeometry(0.05, 0.03, 0.04), mat('#c9853d'), 0.455); add(new THREE.BoxGeometry(0.045, 0.035, 0.05), mat('#4b5358'), 0.415); cyl(0.006, 0.36, 0.4, mat('#1b1f22'))
  }

  part = 'electronics'; add(new THREE.BoxGeometry(0.034, 0.03, 0.02), carbon(), 0.36, 0, -(R + 0.009)).position.applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.4) // range sensor, looks down

  // Roll jets on both sides, fins between the legs
  part = 'engine'
  for (const s of [1, -1]) { const j = add(new THREE.CylinderGeometry(0.004, 0.009, 0.02, 20), carbon(), 0.9, s * (R + 0.006), 0); j.rotation.x = s * Math.PI / 2 }
  part = 'body'
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, s = new THREE.Shape(); s.moveTo(0, 0.335); s.lineTo(0.06, 0.335); s.lineTo(0.06, 0.4); s.lineTo(0, 0.47)
    add(new THREE.ExtrudeGeometry(s, { depth: 0.002, bevelEnabled: false }), mat(colours.accent), 0, Math.sin(a) * R, -Math.cos(a) * R).rotation.y = Math.PI / 2 - a
  }

  // The chamber swings about the gimbal
  part = 'engine'
  const gimbal = new THREE.Group(); gimbal.position.y = HINGE + 0.005; body.add(gimbal); into = gimbal
  const ring = add(new THREE.TorusGeometry(0.044, 0.004, 12, 48), carbon()); ring.rotation.x = Math.PI / 2
  cyl(0.036, -0.145, -0.012, mat('#cfd4d2', { metalness: 0.4, roughness: 0.4 })); cyl(0.038, -0.02, -0.008, steel()); cyl(0.038, -0.15, -0.138, steel())
  cyl(0.014, -0.18, -0.15, carbon(), false, 0.032)
  const flame = new THREE.Group(); flame.position.y = -0.18; flame.visible = false; gimbal.add(flame)
  const cone = (r: number, l: number, color: number, opacity: number) => { const o = new THREE.Mesh(new THREE.ConeGeometry(r, l, 20), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })); o.rotation.x = Math.PI; o.position.y = -l / 2; flame.add(o) }
  cone(0.02, 0.3, 0xff8a1f, 0.7); cone(0.011, 0.17, 0xfff1b8, 0.95)
  into = body

  const legs = foldingLegs(body, kit, { radius: R, hinge: HINGE, reach: (kit.legs?.legs?.radius ?? 270) * legsScale.radius / 1000 })
  return {
    engine: (x, yy, thrust) => {
      gimbal.rotation.set(-yy, 0, x)
      flame.visible = thrust > 1
      flame.scale.set(0.8 + thrust / 200, (0.35 + thrust / 70) * (0.9 + Math.random() * 0.2), 0.8 + thrust / 200)
    },
    legs,
  }
}

/** Four legs on a large rocket. Returns the function that folds them. */
export function foldingLegs(body: THREE.Group, kit: Look['kit'], { radius, hinge, reach }: { radius: number; hinge: number; reach: number }) {
  let into: THREE.Object3D = body
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; o.userData.part = 'legs'; into.add(o); return o }
  const carbon = () => mat('#2a2f33', { roughness: 0.45 }), steel = () => mat('#aab3b8', { metalness: 0.55, roughness: 0.35 })
  // Legs: a strut from the lower end of the tube to the foot, held by a damper. Folding ones turn up along the body.
  const folds = (kit.legs?.legs?.folds ?? 0) > 0, color = kit.legs?.color ?? '#2a2f33'
  const joints: { leg: THREE.Group; damper: THREE.Mesh; at: THREE.Vector3; axis: THREE.Vector3; middle: THREE.Vector3; pivot: THREE.Vector3 }[] = []
  const between = (o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) => { const d = b.clone().sub(a), l = d.length(); o.position.copy(a).addScaledVector(d, 0.5); o.scale.y = l; o.quaternion.setFromUnitVectors(up, d.normalize()) }
  for (let i = 0; i < 4; i++) {
    const q = (i * Math.PI) / 2 + Math.PI / 4, out = new THREE.Vector3(Math.sin(q), 0, -Math.cos(q))
    const pivot = out.clone().multiplyScalar(radius + 0.006).setY(hinge + 0.01), foot = out.clone().multiplyScalar(reach).setY(0.012).sub(pivot)
    const leg = new THREE.Group(); leg.position.copy(pivot); body.add(leg); into = leg
    between(add(new THREE.CylinderGeometry(0.006, 0.006, 1, 20), mat(color, { roughness: 0.45 })), new THREE.Vector3(), foot)
    const pad = add(new THREE.CylinderGeometry(0.018, 0.023, 0.012, 28), carbon()); pad.position.copy(foot).setY(foot.y - 0.006)
    into = body
    const joint = add(new THREE.SphereGeometry(0.009, 20, 14), steel()); joint.position.copy(pivot)
    const damper = add(new THREE.CylinderGeometry(0.0045, 0.0045, 1, 16), mat('#e9ecec'))
    joints.push({ leg, damper, at: out.clone().multiplyScalar(radius + 0.002).setY(hinge + 0.15), axis: new THREE.Vector3(-out.z, 0, out.x), middle: foot.clone().multiplyScalar(0.42), pivot })
  }
  const slope = Math.atan2(hinge, reach - radius) + Math.PI / 2 - 0.025
  const legs = (open: number) => {
    const o = folds ? Math.min(1, Math.max(0, open)) : 1
    for (const j of joints) {
      const turn = new THREE.Quaternion().setFromAxisAngle(j.axis, slope * (1 - o))
      j.leg.quaternion.copy(turn)
      between(j.damper, j.at, j.middle.clone().applyQuaternion(turn).add(j.pivot))
    }
  }
  legs(1)
  return legs
}

/** What a rocket with folded legs stands on before it lifts off. */
export function makeStand() {
  const stand = new THREE.Group()
  for (let i = 0; i < 4; i++) {
    const q = (i * Math.PI) / 2 + Math.PI / 4, a = new THREE.Vector3(Math.sin(q) * 0.24, 0, -Math.cos(q) * 0.24), b = new THREE.Vector3(Math.sin(q) * R * 0.98, HINGE - 0.004, -Math.cos(q) * R * 0.98)
    const d = b.clone().sub(a), o = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, d.length(), 16), mat('#6f7b74'))
    o.position.copy(a).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(up, d.normalize()); o.castShadow = true
    stand.add(o)
  }
  const foot = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.007, 10, 64), mat('#6f7b74')); foot.rotation.x = Math.PI / 2; foot.position.y = 0.007
  stand.add(foot)
  return stand
}
