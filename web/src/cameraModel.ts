// SPDX-License-Identifier: GPL-3.0-or-later
// 3D model of the camera ring: two wedge-shaped hoods, one with a window to the horizon, one with a mirror looking down.
import * as THREE from 'three'
import type { HopPart } from './api'

const ANGLE = Math.PI / 4 // between two propeller arms: window between 1 (right) and 3 (front) as in make/assembly.ts, above the hatch of the kilometre rocket
const OUT = 0.0205, HALF = 0.0145, UP = 0.011, DOWN = 0.012

/** Heights in metres above ground: from the bottom of the ring. */
export function cameraRing(body: THREE.Group, o: { radius: number; from: number; ring: number; camera: HopPart; colour: string; cutaway: boolean; hatch?: boolean }) {
  const mat = (color: number | string, m: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...m })
  const put = (g: THREE.BufferGeometry, m: THREE.Material, into: THREE.Object3D) => { const x = new THREE.Mesh(g, m); x.castShadow = !m.transparent; x.receiveShadow = true; x.userData.part = 'cameras'; into.add(x); return x }
  const glass = { transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }
  const wall = put(new THREE.CylinderGeometry(o.radius + 0.0003, o.radius + 0.0003, o.ring, 48, 1, true), mat(o.colour, o.cutaway ? glass : {}), body); wall.position.y = o.from + o.ring / 2
  const size = o.camera.camera ?? { width: 20, height: 20, depth: 15 }
  for (const down of [false, true]) {
    const side = new THREE.Group(); side.position.y = o.from + 0.012; side.rotation.y = (o.hatch ? ANGLE : -ANGLE) + (down === !!o.hatch ? Math.PI : 0); body.add(side) // z points outwards
    const shape = new THREE.Shape(); shape.moveTo(-0.002, UP); shape.lineTo(OUT, UP - OUT); shape.lineTo(OUT, -DOWN); shape.lineTo(-0.002, -DOWN)
    const cheek = () => mat('#2a2f33', { side: THREE.DoubleSide })
    for (const x of [-HALF, HALF]) { const c = put(new THREE.ShapeGeometry(shape), cheek(), side); c.rotation.y = -Math.PI / 2; c.position.set(x, 0, o.radius) }
    // Roof at 45 degrees. The mirror is glued below it, the other hood has a window in it
    const roof = new THREE.Group(); roof.position.set(0, UP - OUT / 2, o.radius + OUT / 2); roof.rotation.x = Math.PI / 4; side.add(roof)
    const length = OUT * Math.SQRT2
    if (down) {
      put(new THREE.BoxGeometry(HALF * 2, 0.0014, length), mat('#2a2f33'), roof)
      put(new THREE.BoxGeometry(0.025, 0.001, 0.025), mat('#dfeaf0', { metalness: 1, roughness: 0.05 }), roof).position.y = -0.0014
    } else for (const [x, z, w, d] of [[-0.0118, 0, 0.0055, length], [0.0118, 0, 0.0055, length], [0, -length / 2 + 0.002, HALF * 2, 0.004], [0, length / 2 - 0.002, HALF * 2, 0.004]]) put(new THREE.BoxGeometry(w, 0.0014, d), mat('#2a2f33'), roof).position.set(x, 0, z)
    const lens = put(new THREE.CylinderGeometry(0.0042, 0.0042, 0.006, 24), mat('#0c0e10', { roughness: 0.15 }), side); lens.rotation.x = Math.PI / 2; lens.position.z = o.radius
    if (o.cutaway) put(new THREE.BoxGeometry(size.width / 1000, size.height / 1000, size.depth / 1000), mat(o.camera.color), side).position.z = o.radius - 0.002 - size.depth / 2000
  }
}
