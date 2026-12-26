// SPDX-License-Identifier: GPL-3.0-or-later
// Launch tower made of square stage truss on a base plate, see docs/launch-tower.md. In metres, y up, the rocket stands at the origin.
import * as THREE from 'three'

export const TOWER = { truss: 0.287, chords: 0.239, chord: 0.0483, brace: 0.016, away: 0.62, rail: 0.2, extra: 1.6, grips: [0.815, 1.39], plate: 0.8 }

/** guided: how far the rail guides the rocket. The truss is longer, because the carriage holds the rocket above its arms. */
export function makeTower(guided: number, radius: number) {
  const g = new THREE.Group(), alu = new THREE.MeshStandardMaterial({ color: '#b9c0c3', roughness: 0.35, metalness: 0.6 }), dark = new THREE.MeshStandardMaterial({ color: '#23292c', roughness: 0.7 })
  const H = guided + TOWER.extra, z = -TOWER.away, a = TOWER.chords / 2, up = new THREE.Vector3(0, 1, 0)
  const rod = (from: THREE.Vector3, to: THREE.Vector3, d: number, m: THREE.Material) => { const v = to.clone().sub(from), o = new THREE.Mesh(new THREE.CylinderGeometry(d / 2, d / 2, v.length(), 10), m); o.position.copy(from).addScaledVector(v, 0.5); o.quaternion.setFromUnitVectors(up, v.normalize()); o.castShadow = true; g.add(o) }
  const box = (w: number, h: number, d: number, x: number, y: number, zz: number, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, zz); o.castShadow = true; g.add(o) }
  box(TOWER.plate, 0.01, TOWER.plate, 0, 0.005, z, dark)
  const corner = (i: number, y: number) => new THREE.Vector3([a, a, -a, -a][i % 4], y, z + [a, -a, -a, a][i % 4])
  for (let i = 0; i < 4; i++) {
    rod(corner(i, 0.01), corner(i, H), TOWER.chord, alu)
    const n = Math.round((H - 0.1) / 0.24)
    for (let k = 0; k < n; k++) { const y0 = 0.05 + (k * (H - 0.1)) / n, y1 = 0.05 + ((k + 1) * (H - 0.1)) / n; rod(corner(k % 2 ? i + 1 : i, y0), corner(k % 2 ? i : i + 1, y1), TOWER.brace, alu) }
  }
  // The rail runs clear of legs and propellers
  const rail = -TOWER.rail - 0.02
  box(0.04, H - 0.3, 0.04, 0, H / 2 + 0.12, rail, dark)
  for (let y = 0.5; y < H; y += 0.9) box(0.04, 0.04, TOWER.away - a + rail, 0, y, (rail - TOWER.away + a) / 2, alu)
  // Slanted steel plate turns the exhaust away from the truss, a stop on the rail carries the rocket
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.004, 0.42), dark); plate.position.set(0, 0.07, 0.02); plate.rotation.x = 0.3; plate.castShadow = true; g.add(plate)
  // Carriage: two rings hold the body, at the end of the rail they open and it stays on the tower
  const carriage = new THREE.Group(), red = new THREE.MeshStandardMaterial({ color: '#fe3a04', roughness: 0.5 })
  const part = (geometry: THREE.BufferGeometry, y: number, z: number) => { const o = new THREE.Mesh(geometry, red); o.position.set(0, y, z); o.castShadow = true; carriage.add(o); return o }
  for (const y of TOWER.grips) { part(new THREE.TorusGeometry(radius + 0.008, 0.006, 10, 48), y, 0).rotation.x = Math.PI / 2; part(new THREE.BoxGeometry(0.025, 0.03, TOWER.rail - radius), y, -(TOWER.rail + radius) / 2) }
  part(new THREE.BoxGeometry(0.03, TOWER.grips[1] - TOWER.grips[0] + 0.1, 0.014), (TOWER.grips[0] + TOWER.grips[1]) / 2, -TOWER.rail + 0.007)
  g.add(carriage)
  return { tower: g, carriage }
}
