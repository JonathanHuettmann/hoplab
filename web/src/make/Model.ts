// SPDX-License-Identifier: GPL-3.0-or-later
// Draws the steps of the building guide: what is there already in grey, new parts in colour, on their way to their place.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Add, Guide, Place, Solid, Thing, Vec } from './assembly'
import type { Design, Made } from './workshop'
import type { Shape } from './Preview'

const NEW = '#fe5a2a', OLD = '#d9dee0', INK = '#15191b'
type Moving = { object: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3 }

/** Shapes of parts are made once and kept while the design stays the same. */
export class Model {
  private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera(20, 1, 10, 20000); private stage = new THREE.Group()
  private moving: Moving[] = []; private shapes = new Map<string, { shape: THREE.BufferGeometry; edges: THREE.BufferGeometry }>(); private controls?: OrbitControls
  private glide = 0; private frame = 0; private began = 0; private look = { z: 0, size: 100 }

  constructor(private renderer: THREE.WebGLRenderer, private guide: Guide, private design: Design, private made: (Made | undefined)[], interactive: boolean) {
    this.camera.up.set(0, 0, 1)
    this.scene.background = new THREE.Color('#ffffff')
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#a9b2b6', 2.3), this.stage)
    const sun = new THREE.DirectionalLight('#ffffff', 2); sun.position.set(-300, -500, 700); this.scene.add(sun)
    if (interactive) {
      renderer.domElement.addEventListener('wheel', e => e.stopImmediatePropagation(), { capture: true }) // the wheel scrolls the page, two fingers zoom
      const c = this.controls = new OrbitControls(this.camera, renderer.domElement); c.enablePan = false; c.minDistance = 2000; c.maxDistance = 12000; c.enableDamping = true; c.dampingFactor = 0.12
      c.addEventListener('change', () => { this.draw(); this.glide ||= requestAnimationFrame(() => { this.glide = 0; c.update() }) }) }
  }

  private geometry(key: string, make: () => THREE.BufferGeometry) {
    let g = this.shapes.get(key)
    if (!g) { const shape = make(); this.shapes.set(key, g = { shape, edges: new THREE.EdgesGeometry(shape, 32) }) }
    return g
  }
  private mesh(key: string, make: () => THREE.BufferGeometry, colour: string, look: 'new' | 'old' | 'ghost' | 'clear', outline = true) {
    const { shape, edges } = this.geometry(key, make), g = new THREE.Group(), faint = look === 'ghost' || look === 'clear'
    const face = new THREE.Mesh(shape, new THREE.MeshLambertMaterial({ color: colour, flatShading: true, transparent: faint, opacity: look === 'ghost' ? 0.13 : look === 'clear' ? 0.35 : 1, depthWrite: !faint, side: faint ? THREE.DoubleSide : THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }))
    if (faint) face.renderOrder = 2
    g.add(face); if (outline) g.add(new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: look === 'new' ? INK : '#8d989d', transparent: true, opacity: look === 'new' ? 0.85 : look === 'ghost' ? 0.5 : 0.7 })))
    return g
  }

  /** One copy of a thing, around the origin of its place */
  private copy(t: Thing, look: 'new' | 'old' | 'ghost'): THREE.Object3D {
    const g = new THREE.Group()
    if (t.body) g.add(this.mesh('tube', () => shapeOf(this.design.body), look === 'new' ? NEW : '#eef1f2', look))
    else if (t.printed) {
      const m = this.made[this.design.parts.findIndex(p => p.id === t.id)]
      if (!m) return g
      g.add(this.mesh(t.id, () => printedShape(this.design, this.made, t.id)!, look === 'new' ? NEW : OLD, look))
    } else t.solids!.forEach((s, i) => g.add(this.mesh(t.id + i, () => solid(s), look === 'old' ? pale(s.colour) : s.colour, 'clear' in s && s.clear ? 'clear' : look, !('rod' in s && s.rod < 1)))) // outlines would hide the colour of a thin wire
    return g
  }
  private put(a: Add, look: 'new' | 'old' | 'ghost', grouped = false) {
    const t = this.guide.things.get(a.id)
    if (!t) return
    placesOf(this.design, t).forEach((p, i) => {
      if (a.only && !a.only.includes(i)) return
      const o = this.copy(t, look), x = new THREE.Vector3(...(p.x ?? [1, 0, 0])), z = new THREE.Vector3(...(p.z ?? [0, 0, 1])), y = z.clone().cross(x)
      o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); o.position.set(...p.at)
      this.stage.add(o)
      if (look !== 'new' || (!a.from && !a.out)) return
      const middle = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()), out = new THREE.Vector3(middle.x, middle.y, 0)
      const by = a.out ? out.setLength(a.out) : new THREE.Vector3(...a.from!)
      const to = o.position.clone(), from = to.clone().add(by); this.moving.push({ object: o, from, to })
      // The way it takes. A finished group has one line, not one for every part
      if (a.done && (a.out || grouped)) return
      if (a.done) grouped = true
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([middle.clone().add(by), middle]), new THREE.LineDashedMaterial({ color: NEW, dashSize: 5, gapSize: 4, depthTest: false })); line.computeLineDistances(); line.renderOrder = 5; this.stage.add(line)
    })
  }

  show(index: number) {
    const step = this.guide.steps[index]; this.clear()
    for (const s of this.guide.steps.slice(0, index)) if (s.stage === step.stage) for (const a of s.add) this.put(a, step.ghost && body(a.id) ? 'ghost' : 'old')
    const first = step.add.find(a => a.done && a.from)
    for (const a of step.add) this.put(a, step.ghost && body(a.id) ? 'ghost' : a.old ? 'old' : 'new', a.done && a !== first)
    const v = step.look ?? { z: 400, size: 600 }, turn = ((-62 + (v.turn ?? 0)) * Math.PI) / 180, up = ((v.up ?? 22) * Math.PI) / 180, far = 6000
    this.look = v
    const beside = step.stage === 'leg' ? new THREE.Vector3(110, 110, 0) : new THREE.Vector3() // one leg alone stands beside the axis
    const target = new THREE.Vector3(0, 0, v.z).add(beside)
    this.camera.position.set(Math.cos(turn) * Math.cos(up) * far, Math.sin(turn) * Math.cos(up) * far, Math.sin(up) * far).add(target); this.camera.lookAt(target)
    if (this.controls) { this.controls.target.copy(target); this.controls.update() }
    this.fit()
  }
  /** t: 0 apart, 1 in place */
  at(t: number) { const e = t * t * (3 - 2 * t); for (const m of this.moving) m.object.position.lerpVectors(m.from, m.to, e); this.draw() }
  play() {
    cancelAnimationFrame(this.frame); this.at(0)
    if (!this.moving.length) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return this.at(0.35)
    this.began = performance.now() + 500
    const run = (now: number) => { const t = Math.min(1, Math.max(0, (now - this.began) / 1500)); this.at(t); if (t < 1) this.frame = requestAnimationFrame(run) }
    this.frame = requestAnimationFrame(run)
  }
  size(w: number, h: number) { this.renderer.setSize(w, h); this.camera.aspect = w / h; this.fit() }
  private fit() {
    const a = this.camera.aspect, dist = this.camera.position.distanceTo(this.controls?.target ?? new THREE.Vector3(0, 0, this.look.z)) || 6000
    this.camera.fov = (2 * Math.atan((this.look.size / 2 / Math.min(1, a * 1.05)) / dist) * 180) / Math.PI
    this.camera.updateProjectionMatrix(); this.draw()
  }
  draw() { this.renderer.render(this.scene, this.camera) }
  picture() { this.draw(); return this.renderer.domElement.toDataURL('image/jpeg', 0.86) }

  /** Small picture of one thing for the box with the parts of a step */
  icon(id: string): string {
    this.clear()
    const t = this.guide.things.get(id)
    if (!t) return ''
    const o = this.copy(t, 'new'), p = placesOf(this.design, t)[0]
    if (p.x || p.z) { const x = new THREE.Vector3(...(p.x ?? [1, 0, 0])), z = new THREE.Vector3(...(p.z ?? [0, 0, 1])); o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z)) }
    this.stage.add(o)
    const ball = new THREE.Box3().setFromObject(o).getBoundingSphere(new THREE.Sphere()), d = new THREE.Vector3(0.45, -0.75, 0.5).normalize()
    this.camera.position.copy(ball.center).addScaledVector(d, 3000); this.camera.lookAt(ball.center)
    this.camera.fov = (2 * Math.atan((ball.radius * 1.02) / 3000) * 180) / Math.PI; this.camera.updateProjectionMatrix()
    return this.picture()
  }
  private clear() {
    cancelAnimationFrame(this.frame); this.moving = []
    this.stage.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; m?.dispose(); if (o instanceof THREE.Line && !(o instanceof THREE.LineSegments)) o.geometry.dispose() })
    this.stage.clear()
  }
  dispose() { this.clear(); cancelAnimationFrame(this.glide); this.controls?.dispose(); for (const g of this.shapes.values()) { g.shape.dispose(); g.edges.dispose() } this.renderer.dispose() }
}

const body = (id: string) => id.startsWith('tube') || id.startsWith('coupler')
const pale = (c: string) => '#' + new THREE.Color(c).lerp(new THREE.Color(OLD), 0.62).getHexString()

export function shapeOf(s: Shape) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(s.positions, 3)); g.setIndex(new THREE.BufferAttribute(s.index, 1)); return g }

/** A printed part, back from the print bed to its place in the rocket */
export function printedShape(design: Design, made: (Made | undefined)[], id: string) {
  const n = design.parts.findIndex(p => p.id === id), p = design.parts[n], m = made[n], r = Math.PI / 180
  if (!m) return
  const there = new THREE.Matrix4().makeTranslation(m.shift[0], m.shift[1], m.shift[2])
    .multiply(new THREE.Matrix4().makeRotationZ(p.turn[2] * r)).multiply(new THREE.Matrix4().makeRotationY(p.turn[1] * r)).multiply(new THREE.Matrix4().makeRotationX(p.turn[0] * r)).multiply(new THREE.Matrix4().makeRotationZ((p.spin ?? 0) * r))
  return shapeOf({ ...m.shape, positions: m.shape.positions.slice() }).applyMatrix4(there.invert())
}

export function placesOf(design: Design, t: Thing): Place[] {
  if (t.places) return t.places
  const p = t.printed && design.parts.find(p => p.id === t.id)
  if (!p) return [{ at: [0, 0, 0] }]
  return [{ at: [0, 0, 0] as Vec }, ...p.others.map(([a, x, z]): Place => { const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180); return { at: [c * x, s * x, z], x: [c, s, 0] } })]
}

export function solid(s: Solid): THREE.BufferGeometry {
  if ('box' in s) return new THREE.BoxGeometry(...s.box).rotateZ(((s.turn ?? 0) * Math.PI) / 180).translate(...s.at)
  if ('bow' in s) { const a = (s.from * Math.PI) / 180, l = ((s.to - s.from) * Math.PI) / 180, h = s.z[1] - s.z[0]; return new THREE.CylinderGeometry(s.bow, s.bow, h, Math.max(3, Math.ceil(Math.abs(l) * 16)), 1, true, 0, l).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).rotateZ(a).translate(0, 0, (s.z[0] + s.z[1]) / 2) }
  const from = new THREE.Vector3(...s.from), to = new THREE.Vector3(...s.to), d = to.clone().sub(from), length = d.length()
  let g: THREE.BufferGeometry
  if ('spring' in s) {
    class Coil extends THREE.Curve<THREE.Vector3> { getPoint(t: number) { const a = t * s0.turns * 2 * Math.PI; return new THREE.Vector3(Math.cos(a) * s0.spring, (t - 0.5) * length, Math.sin(a) * s0.spring) } }
    const s0 = s; g = new THREE.TubeGeometry(new Coil(), s.turns * 24, s.wire, 6)
  } else if (s.inner) g = new THREE.CylinderGeometry(s.rod, s.rod, length, 64, 1, true)
  else g = new THREE.CylinderGeometry(s.rod, s.rod, length, s.rod > 12 ? 56 : s.rod > 3 ? 28 : 14)
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2)
}
