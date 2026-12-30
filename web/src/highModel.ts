// SPDX-License-Identifier: GPL-3.0-or-later
// 3D model of the kilometre rocket. Heights follow internal/rocket/high.go, in metres.
import * as THREE from 'three'
import { foldingLegs } from './engineModel'
import type { Moving } from './engineModel'
import type { Look } from './scene'
import { COLOURS } from './colours'
import { cameraRing } from './cameraModel'
import { CAMERA_RING, highScale } from './project'

const ORANGE = 0xfe3a04, R = 0.049, FOOT = 0.17, NOSE0 = 1.62, BAY = 1.44, ARMS = 1.01, REACH = 0.22, HINGE = 0.33
const mat = (color: number | string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o })

/** The satellite after its release, a parachute above it. Lives in the world, not on the rocket. */
export function makeSatellite() {
  const g = new THREE.Group()
  const can = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.115, 32), mat('#b98a2f', { metalness: 0.5, roughness: 0.35 }))
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), mat('#f2c84b', { side: THREE.DoubleSide })); cap.position.y = 0.42
  const p: number[] = []
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; p.push(0, 0.06, 0, 0.19 * Math.cos(a), 0.47, 0.19 * Math.sin(a)) }
  const lines = new THREE.BufferGeometry(); lines.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  g.add(can, cap, new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x333333 })))
  g.visible = false
  return g
}

export function highRocket(body: THREE.Group, look: Look): Moving & { props: THREE.Object3D[] } {
  const { config, kit, modules, cutaway, ids } = look, motor = kit.motor?.motor, K = kit.camera ? CAMERA_RING / 1000 : 0, NOSE = NOSE0 + K
  const colours = look.colours ?? COLOURS
  let part = 'body', into: THREE.Object3D = body
  const add = (g: THREE.BufferGeometry, m: THREE.Material, y = 0, x = 0, z = 0) => {
    const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = !m.transparent; o.receiveShadow = true; o.userData.part = part
    into.add(o); return o
  }
  const glass = cutaway ? { transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide } : {}
  const cyl = (r: number, a: number, b: number, m: THREE.Material, open = false) => add(new THREE.CylinderGeometry(r, r, b - a, 48, 1, open), m, (a + b) / 2)
  const carbon = () => mat('#2a2f33', { roughness: 0.45 }), box = (w: number, a: number, b: number, d: number, c: string) => add(new THREE.BoxGeometry(w, b - a, d), mat(c), (a + b) / 2)

  // Body, bay, nose
  cyl(R, FOOT, BAY, mat(colours.body, glass), true); cyl(R, BAY + 0.16, NOSE0, mat(colours.body, glass), true)
  if (kit.camera) cameraRing(body, { radius: R, from: NOSE0, ring: K, camera: kit.camera, colour: colours.body, cutaway, hatch: true })
  cyl(R + 0.0008, FOOT, FOOT + 0.01, carbon(), true)
  part = 'bay'
  // The hatch lies between two arms, on the side the spring pushes the satellite out of
  const wide = 1.59, side = -Math.PI / 4 - wide / 2 + Math.PI
  const wall = add(new THREE.CylinderGeometry(R, R, 0.16, 48, 1, true, side + wide, Math.PI * 2 - wide), mat(colours.body, cutaway ? { ...glass, opacity: 0.14 } : {}), BAY + 0.08)
  wall.receiveShadow = true
  const hatch = new THREE.Group(); hatch.position.set(Math.sin(side) * R, BAY + 0.08, Math.cos(side) * R); body.add(hatch); into = hatch
  add(new THREE.CylinderGeometry(R + 0.0008, R + 0.0008, 0.158, 24, 1, true, side, wide), mat(colours.accent, { side: THREE.DoubleSide, ...(cutaway && { transparent: true, opacity: 0.45, depthWrite: false }) }), 0, -hatch.position.x, -hatch.position.z)
  into = body
  part = 'body'
  const L = 0.27, rho = (R * R + L * L) / (2 * R)
  const curve = Array.from({ length: 33 }, (_, i) => new THREE.Vector2(Math.max(0.0004, Math.sqrt(rho * rho - ((L * i) / 32) ** 2) + R - rho), (L * i) / 32))
  add(new THREE.LatheGeometry(curve, 48), mat(colours.accent, cutaway ? { ...glass, opacity: 0.3 } : {}), NOSE)

  let y = BAY + 0.004
  const cargo: THREE.Object3D[] = []
  // The satellite stands at the bottom, in front of the hatch, whatever the order in the project
  const stack = modules.map((m, i) => ({ m, i })).sort((a, b) => +(b.m.category === 'satellite') - +(a.m.category === 'satellite'))
  stack.forEach(({ m, i }) => {
    const h = m.height / 1000, r = m.category === 'satellite' ? 0.033 : 0.04
    part = ids?.[i] ?? 'bay'
    const o = add(new THREE.CylinderGeometry(r, r, h - 0.0015, 40), mat(m.color), y + h / 2)
    if (m.category === 'satellite') cargo.push(o); else o.visible = cutaway
    y += h
  })
  if (cutaway) {
    part = 'body'; for (const h of [0.3, 0.62, 0.7, 0.9, 1.06, 1.22, BAY - 0.004, NOSE0 - 0.02]) cyl(R - 0.002, h, h + 0.004, mat('#8d969c'))
    part = 'parachute'; cyl(0.042, 1.25, 1.41, mat('#f2c84b'))
    part = 'electronics'; box(0.045, 1.125, 1.135, 0.045, '#2f8f56'); box(0.045, 1.085, 1.095, 0.045, '#2f8f56'); box(0.03, 1.67 + K, 1.678 + K, 0.03, '#2f8f56')
    part = 'battery'
    const p = kit.battery?.battery, tall = (kit.battery?.height ?? 80) / 2000
    box((p?.width ?? 40) / 1000, 0.675, 0.675 + 2 * tall, (p?.depth ?? 38) / 1000, kit.battery?.color ?? '#3d6fb4')
  }
  part = 'motor'
  const D = (motor?.diameter ?? 38) / 1000, len = (motor?.length ?? 400) / 1000
  if (cutaway) cyl(D / 2, 0.152, 0.152 + len, mat('#c9853d'))
  add(new THREE.CylinderGeometry(D * 0.24, D * 0.36, 0.02, 24), carbon(), 0.155)

  part = 'electronics'; { const b = add(new THREE.BoxGeometry(0.034, 0.03, 0.02), carbon(), 0.25, Math.SQRT1_2 * (R + 0.009), -Math.SQRT1_2 * (R + 0.009)); b.rotation.y = -Math.PI / 4 } // range sensor, looks down

  part = 'fins'
  if (config.fins) for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, s = new THREE.Shape(); s.moveTo(0, 0.18); s.lineTo(0.065, 0.17); s.lineTo(0.065, 0.23); s.lineTo(0, 0.32)
    add(new THREE.ExtrudeGeometry(s, { depth: 0.003, bevelEnabled: false }), mat(colours.accent), 0, Math.sin(a) * R, -Math.cos(a) * R).rotation.y = Math.PI / 2 - a
  }

  // Arms: hinged at the body, folded they point up along it, the blades hang down beside the motor
  part = 'propellers'
  const blades = (kit.drive?.drive?.diameter ?? 129) / 2000, props: THREE.Object3D[] = [], arms: { arm: THREE.Group; axis: THREE.Vector3; blades: THREE.Object3D[] }[] = []
  cyl(R + 0.002, ARMS - 0.012, ARMS + 0.012, carbon())
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, out = new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)), reach = REACH - R
    const arm = new THREE.Group(); arm.position.copy(out).multiplyScalar(R + 0.006).setY(ARMS); body.add(arm); into = arm
    const bar = add(new THREE.BoxGeometry(0.012, 0.012, reach), carbon(), 0, out.x * reach / 2, out.z * reach / 2); bar.rotation.y = -a
    add(new THREE.CylinderGeometry(0.0145, 0.0145, 0.022, 32), mat(kit.drive?.color ?? '#4b5358', { metalness: 0.6, roughness: 0.35 }), 0.016, out.x * reach, out.z * reach)
    const prop = new THREE.Group(); prop.position.set(out.x * reach, 0.032, out.z * reach); arm.add(prop)
    const blade = new THREE.Shape(); blade.moveTo(0, -0.004); blade.quadraticCurveTo(0.035, -0.013, 0.0645, -0.002); blade.lineTo(0.0645, 0.002); blade.quadraticCurveTo(0.03, 0.007, 0, 0.004)
    const hung: THREE.Object3D[] = []
    for (let k = 0; k < 3; k++) {
      const turn = new THREE.Group(); turn.rotation.y = (k * 2 * Math.PI) / 3
      const b = new THREE.Mesh(new THREE.ExtrudeGeometry(blade, { depth: 0.0012, bevelEnabled: false }), mat(ORANGE))
      b.rotation.x = -Math.PI / 2 + 0.16; b.scale.setScalar(blades / 0.0645); b.castShadow = true; b.userData.part = part
      const hinge = new THREE.Group(); hinge.add(b); turn.add(hinge); prop.add(turn); hung.push(hinge)
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.009, 20), carbon()); hub.userData.part = part; prop.add(hub)
    props.push(prop); arms.push({ arm, axis: new THREE.Vector3(-out.z, 0, out.x), blades: hung })
  }
  into = body

  const legs = foldingLegs(body, kit, { radius: R, hinge: HINGE, reach: (kit.legs?.legs?.radius ?? 270) * highScale.radius / 1000 })
  const setArms = (open: number) => {
    const o = Math.min(1, Math.max(0, open))
    for (const [i, a] of arms.entries()) {
      a.arm.quaternion.setFromAxisAngle(a.axis, (1 - o) * Math.PI / 2 * 0.98)
      for (const b of a.blades) b.rotation.z = -(1 - o) * 1.45
      if (o < 1) props[i].rotation.y = 0
    }
  }
  setArms(1)
  return { engine: () => {}, legs, props, arms: setArms, out: (gone: boolean) => { hatch.rotation.y = gone ? -1.9 : 0; for (const c of cargo) c.visible = !gone } }
}
