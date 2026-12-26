// SPDX-License-Identifier: GPL-3.0-or-later
// The rocket in 3D that comes apart. Printed parts are the real ones from HopLab (static/model.bin, see parts.mjs), bought parts are simple shapes.
// The axis of the rocket is y here, 1 unit = 100 mm. On wide screens it lies with the nose to the left, on narrow ones it stands.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

const RED = 0xfe3a04, MID = 450, U = 0.01
type Head = { armRadius: number; parts: { id: string; others: [number, number, number][]; count: number; tris: number; wide: boolean; pos: number; nor: number; index: number }[] }
/** move: how far along the axis when apart, in mm. lift: away from the axis. at: where the label points, in mm above ground */
type Item = { key: string; move: number; lift?: number; from: number; spin: THREE.Group; slide: THREE.Group; props?: THREE.Object3D[] }

const mat = (color: number, o: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, ...o })
const paint = { white: () => mat(0xf4f1ec, { roughness: 0.42 }), red: () => mat(RED, { roughness: 0.4 }), print: () => mat(0xc9c5c0, { roughness: 0.65 }), carbon: () => mat(0x23262a, { roughness: 0.35, metalness: 0.5 }), metal: () => mat(0xb9bcc0, { roughness: 0.28, metalness: 1 }), board: () => mat(0x1d7a4a, { roughness: 0.5 }), amber: () => mat(0xff8a1f, { transparent: true, opacity: 0.32, roughness: 0.12, side: THREE.DoubleSide, depthWrite: false }) }

export async function mount(box: HTMLElement, o: { labels: HTMLElement[]; picked: (key: string) => void; moved: (t: number) => void; still: boolean }) {
  const data = await fetch(box.dataset.model!).then(r => { if (!r.ok) throw new Error('model'); return new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() })
  const size = new DataView(data).getUint32(0, true), head: Head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size))), base = 4 + size
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(20, 1, 1, 200), turn = new THREE.Group(), lay = new THREE.Group()
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.62; pm.dispose()
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(-6, 9, 8)
  const rim = new THREE.DirectionalLight(0xff7a45, 1.8); rim.position.set(8, -3, -7)
  scene.add(key, rim, turn); turn.add(lay)

  const y = (mm: number) => (mm - MID) * U
  const items: Item[] = [], byKey = new Map<string, THREE.Mesh[]>()
  const item = (name: string, move: number, from: number, lift = 0) => { const slide = new THREE.Group(), spin = new THREE.Group(); slide.add(spin); lay.add(slide); const i: Item = { key: name, move, lift, from, slide, spin }; items.push(i); return i }
  const put = (i: Item, g: THREE.BufferGeometry, m: THREE.Material, x = 0, h = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, h, z); o.userData.key = i.key; i.spin.add(o); byKey.set(i.key, [...(byKey.get(i.key) ?? []), o]); return o }
  const cyl = (i: Item, r: number, a: number, b: number, m: THREE.Material, x = 0, z = 0, open = false) => put(i, new THREE.CylinderGeometry(r * U, r * U, (b - a) * U, r > 20 ? 72 : 32, 1, open), m, x * U, y((a + b) / 2), z * U)
  const block = (i: Item, w: number, d: number, a: number, b: number, m: THREE.Material, x = 0, z = 0) => put(i, new THREE.BoxGeometry(w * U, (b - a) * U, d * U), m, x * U, y((a + b) / 2), z * U)
  const printed = (i: Item, id: string, m: () => THREE.Material) => {
    const p = head.parts.find(p => p.id === id)!
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(new Int16Array(data, base + p.pos, p.count * 3), v => v / 50 * U), 3))
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(data, base + p.nor, p.count * 4), 4, true))
    g.setIndex(new THREE.BufferAttribute(p.wide ? new Uint32Array(data, base + p.index, p.tris) : new Uint16Array(data, base + p.index, p.tris), 1))
    g.rotateX(-Math.PI / 2) // z of the drawing is up
    for (const [a, , up] of [[0, 0, 0], ...p.others]) { const o = put(i, g, m()); o.rotation.y = (a * Math.PI) / 180; o.position.y = up * U }
  }

  // From the nose down. The last number says when a part starts to move, 0 to 1
  printed(item('nose', 444, 0.0), 'nose', paint.red)
  const gps = item('nose', 386, 0.04); printed(gps, 'gps-plate', paint.print); block(gps, 25, 25, 823, 831, paint.white()); block(gps, 18, 18, 831, 832.5, paint.metal())
  const ring = item('cameras', 358, 0.07); printed(ring, 'camera-ring', paint.white); printed(ring, 'camera-hood', paint.carbon); printed(ring, 'mirror-hood', paint.carbon)
  const eyes = item('cameras', 326, 0.09); printed(eyes, 'camera-tray', paint.print)
  for (const s of [1, -1]) { const a = Math.PI / 4, d = 24 * s, o = block(eyes, 15, 17.8, 791, 812, paint.board(), Math.cos(a) * d, -Math.sin(a) * d); o.rotation.y = a; const l = cyl(eyes, 4.2, -3, 3, paint.carbon()); l.rotation.set(0, a, Math.PI / 2); l.position.set(Math.cos(a) * 33.5 * s * U, y(801), -Math.sin(a) * 33.5 * s * U) }
  printed(item('bay', 306, 0.1), 'bay', paint.amber)
  for (const [n, h, c, up] of [[0, 25, RED, 214], [1, 16, 0x2f7de0, 240]]) {
    const m = item('modules', up, 0.16), z = n ? 724 : 699, p = head.parts.find(p => p.id === 'module-plate')!
    const others = p.others; p.others = []; printed(m, 'module-plate', paint.print); p.others = others
    if (n) m.spin.children[0].position.y = 25 * U
    block(m, 34, 30, z + 2, z + 4, paint.board()); block(m, n ? 12 : 20, n ? 12 : 20, z + 4, z + h - 6, mat(c)); if (!n) { cyl(m, 5, z + h - 6, z + h - 2, paint.carbon()) }
  }
  const floor = item('bay', 196, 0.2); printed(floor, 'bay-floor', paint.print)
  const chute = item('chute', 200, 0.24); cyl(chute, 31, 572, 638, mat(RED, { roughness: 0.95 })); for (const h of [586, 604, 622]) cyl(chute, 31.6, h, h + 3, paint.white())
  printed(item('chute', 176, 0.28), 'piston', paint.print)
  const servo = item('chute', 160, 0.32); printed(servo, 'servo-deck', paint.print); block(servo, 23, 12, 516, 538, paint.carbon(), 0, -9)
  const fc = item('controller', 150, 0.36); printed(fc, 'controller-deck', paint.print); block(fc, 36, 36, 493, 495, paint.board()); block(fc, 12, 12, 495, 497.5, paint.carbon()); block(fc, 8, 5, 495, 498, paint.metal(), 0, 15); for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) cyl(fc, 2.5, 473, 493, paint.metal(), a * 15.25, b * 15.25)
  const pack = item('battery', 132, 0.4); printed(pack, 'battery-tray', paint.print); block(pack, 36, 33, 378, 453, mat(0x2f62b8, { roughness: 0.35 })); block(pack, 36.4, 33.4, 398, 424, paint.white())
  const drive = item('drive', 104, 0.3); printed(drive, 'arm-hub', paint.print); printed(drive, 'arm-ring', paint.carbon); printed(drive, 'motor-plate', paint.carbon)
  block(drive, 40, 40, 302, 305, paint.board()); block(drive, 30, 30, 305, 308, paint.carbon())
  drive.props = []
  const blade = new THREE.Shape(); blade.moveTo(0, -4); blade.quadraticCurveTo(35, -13, 64.5, -2); blade.lineTo(64.5, 2); blade.quadraticCurveTo(30, 7, 0, 4)
  const bladeShape = new THREE.ExtrudeGeometry(blade, { depth: 1.2, bevelEnabled: false }).scale(U, U, U)
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, r = head.armRadius, x = Math.cos(a) * r, z = Math.sin(a) * r, mid = 12 + (r - 26) / 2
    block(drive, r - 26, 10, 326, 336, paint.carbon(), Math.cos(a) * mid, Math.sin(a) * mid).rotation.y = -a
    cyl(drive, 14.3, 339, 357, paint.metal(), x, z); cyl(drive, 14.6, 344, 353, paint.carbon(), x, z)
    const prop = new THREE.Group(); prop.position.set(x * U, y(361), z * U); drive.spin.add(prop); drive.props.push(prop)
    for (let b = 0; b < 3; b++) { const m = new THREE.Mesh(bladeShape, paint.red()); m.rotation.set(-Math.PI / 2 + 0.16, 0, (b * 2 * Math.PI) / 3); m.userData.key = 'drive'; prop.add(m); byKey.get('drive')!.push(m) }
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(6 * U, 6 * U, 9 * U, 24), paint.metal()); cap.userData.key = 'drive'; prop.add(cap)
  }
  printed(item('mount', 95, 0.28), 'motor-tube', paint.print)
  const shield = item('mount', 122, 0.36); printed(shield, 'shield-ring', paint.print); cyl(shield, 32, 247, 247.6, paint.metal())
  printed(item('mount', 126, 0.32), 'motor-ring-high', paint.print); printed(item('mount', 62, 0.24), 'motor-ring-low', paint.print)
  const solid = item('motor', -22, 0.18); cyl(solid, 9, 147, 217, mat(0xb9793c, { roughness: 0.8 })); cyl(solid, 9.2, 165, 195, paint.red()); cyl(solid, 5, 145, 147, paint.carbon())
  printed(item('tail', -115, 0.08), 'tail', paint.red)
  const legs = item('legs', -330, 0); printed(legs, 'foot', paint.carbon)
  for (let k = 0; k < 4; k++) {
    const q = Math.PI / 4 + (k * Math.PI) / 2, at = (r: number, h: number) => new THREE.Vector3(Math.cos(q) * r * U, y(h), Math.sin(q) * r * U)
    const rod = (from: THREE.Vector3, to: THREE.Vector3, r: number, m: THREE.Material) => { const d = to.clone().sub(from), o = put(legs, new THREE.CylinderGeometry(r * U, r * U, d.length(), 20), m); o.position.copy(from).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()) }
    const top = at(43.5, 325), foot = at(270, 10), on = (t: number) => top.clone().lerp(foot, t)
    rod(at(43.5, 170), foot, 3, paint.carbon()); rod(top, foot, 3, paint.carbon()); rod(on(0.42), on(0.65), 7.4, paint.red()); rod(on(0.65), on(0.674), 8.8, paint.carbon())
  }
  const tube = item('tube', 345, 0, 135)
  put(tube, new THREE.CylinderGeometry(35 * U, 35 * U, 540 * U, 96, 1, true), mat(0xf4f1ec, { roughness: 0.42, side: THREE.DoubleSide }), 0, y(420))
  for (const h of [150, 690]) { const r = put(tube, new THREE.RingGeometry(34 * U, 35 * U, 96), paint.white(), 0, y(h)); r.rotation.x = h > 200 ? -Math.PI / 2 : Math.PI / 2 }

  box.append(renderer.domElement)
  renderer.domElement.setAttribute('aria-hidden', 'true')
  const wide = () => box.clientWidth > box.clientHeight * 1.05
  let t = 0, want = 0, roll = 0.5, yaw = -0.28, pitch = 0.16, rollV = 0.12, visible = false, chosen = '', over = '', frame = 0, last = 0, drag: { x: number; y: number; far: number } | null = null
  const ease = (v: number) => { const c = Math.min(1, Math.max(0, v)); return c * c * c * (c * (6 * c - 15) + 10) }

  const mark = () => { for (const [k, all] of byKey) for (const m of all) { const p = m.material as THREE.MeshPhysicalMaterial, on = k === chosen, dim = !!chosen && !on; p.emissive.setHex(k === chosen || k === over ? RED : 0); p.emissiveIntensity = on ? 0.45 : 0.22; p.color.copy(m.userData.color ??= p.color.clone()); if (dim) p.color.multiplyScalar(0.42) } }
  const resize = () => { const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); draw(0) }
  const v = new THREE.Vector3()
  function draw(dt: number) {
    const step = o.still ? 1 : 1 - Math.exp(-dt * 2.6)
    if (Math.abs(want - t) > 0.0005) { const d = (want - t) * step, most = dt * 0.62; t += o.still ? want - t : Math.sign(d) * Math.min(Math.abs(d) + dt * 0.03, most, Math.abs(want - t)); o.moved(t) } else t = want
    if (!drag && !o.still) roll += rollV * dt
    const lying = wide()
    lay.rotation.z = lying ? Math.PI / 2 : 0
    turn.rotation.set(lying ? pitch : 0.1, lying ? yaw * (1 - 0.55 * t) : 0, 0)
    for (const i of items) {
      const p = ease((t * 1.4 - i.from) / 1), up = ease(t * 2.4)
      i.slide.position.set(0, i.move * U * p, 0)
      if (i.lift) i.slide.position.x = (lying ? 1 : 1) * i.lift * U * up
      i.spin.rotation.y = roll
      i.props?.forEach((q, n) => { q.rotation.y += (n % 2 ? 1 : -1) * dt * (0.6 + 9 * (1 - t)) })
    }
    // Fit what is there: 94 cm together, about 172 cm apart
    const long = (975 + 790 * ease(t)) * U, across = (lying ? 600 : 620) * U, tan = Math.tan((camera.fov * Math.PI) / 360), [w, h] = lying ? [long, across] : [across, long]
    const far = Math.max(h / 2 / tan, w / 2 / tan / camera.aspect) + 3, mid = (22 + 55 * ease(t)) * U
    camera.position.set(lying ? -mid : 0, lying ? 0 : mid, far); camera.lookAt(lying ? -mid : 0, lying ? 0 : mid, 0)
    renderer.render(scene, camera)
    // Labels follow their part
    const show = lying && t > 0.82
    box.classList.toggle('open', show); box.classList.toggle('lying', lying)
    if (show) for (const l of o.labels) {
      const i = items.find(i => i.key === l.dataset.key)!; v.set(0, y(+l.dataset.at!), 0); i.slide.localToWorld(v); v.project(camera)
      l.style.setProperty('--x', ((v.x + 1) * 50).toFixed(2) + '%'); l.style.setProperty('--y', ((1 - v.y) * 50).toFixed(2) + '%')
    }
  }
  const loop = (now: number) => { frame = requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000); last = now; draw(dt) }
  const run = () => { cancelAnimationFrame(frame); if (visible && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(loop) } }
  new ResizeObserver(resize).observe(box)
  new IntersectionObserver(e => { visible = e[0].isIntersecting; run() }).observe(box)
  document.addEventListener('visibilitychange', run)

  const el = renderer.domElement, ray = new THREE.Raycaster()
  const hit = (e: PointerEvent) => { const r = el.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera); const all = ray.intersectObject(lay, true).filter(h => h.object.userData.key); return ((all.find(h => !((h.object as THREE.Mesh).material as THREE.Material).transparent) ?? all[0])?.object.userData.key as string) ?? '' }
  el.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, far: 0 }; el.setPointerCapture(e.pointerId) })
  el.addEventListener('pointermove', e => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY, far: drag.far + Math.abs(dx) + Math.abs(dy) }
      if (wide()) { roll += dy * 0.008; yaw = Math.max(-0.75, Math.min(0.75, yaw + dx * 0.004)) } else roll += dx * 0.01
    } else if (e.pointerType === 'mouse') { const k = hit(e); if (k !== over) { over = k; el.style.cursor = k ? 'pointer' : 'grab'; mark() } }
  })
  const end = (e: PointerEvent) => { if (drag && drag.far < 6 && e.type === 'pointerup') o.picked(hit(e)); drag = null }
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('pointerleave', () => { if (over) { over = ''; mark() } })
  resize()
  return { apart: (x: number, now = false) => { want = x; if (now) t = x }, choose: (k: string) => { chosen = k; mark() } }
}
