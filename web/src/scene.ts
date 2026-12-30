// SPDX-License-Identifier: GPL-3.0-or-later
// 3D view of the rocket. Dimensions follow the concept drawing, in metres. three.js: x east, y up, z south.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import { COLOURS, type Colours } from './colours'
import type { HopPart, RocketConfig } from './api'
import { CAMERA_RING, HIGH, variant, type Kit } from './project'
import { engineRocket, makeStand, type Moving } from './engineModel'
import { cameraRing } from './cameraModel'
import { piecesOf, type Exact } from './exact'
import { highRocket, makeSatellite } from './highModel'
import { FLAP, HOLES, offsets, onTube, SENSOR, STRUT } from './make/cad'
import { hasFlaps } from './make/wiring'
import { makeTower } from './towerModel'
import { towerOf } from './project'

export type Pose = { north: number; east: number; height: number; roll: number; pitch: number; yaw: number }
export type Look = { config: RocketConfig; kit: Kit; modules: HopPart[]; cutaway: boolean; ids?: string[]; colours?: Colours }

const R = 0.035, ORANGE = 0xfe3a04
const mat = (color: number | string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o })

function label(text: string, height = 1.2, right = false) {
  const c = document.createElement('canvas'), wide = Math.max(256, text.length * 38)
  c.width = wide; c.height = 96
  const g = c.getContext('2d')!
  g.font = '600 60px "Archivo Variable", sans-serif'; g.fillStyle = '#23292c'; g.textBaseline = 'middle'; g.textAlign = right ? 'right' : 'left'
  g.fillText(text, right ? wide - 8 : 8, 50)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false }))
  s.scale.set((height * wide) / 96, height, 1); s.center.set(right ? 1 : 0, 0.5)
  return s
}

export class RocketScene {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(32, 1, 0.02, 2600)
  private controls: OrbitControls
  private rocket = new THREE.Group()
  private body = new THREE.Group()
  private props: THREE.Object3D[] = []
  private flame = new THREE.Group()
  private chute = new THREE.Group()
  private trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: ORANGE }))
  private points: number[] = []
  private target = new THREE.Vector3()
  private aim = new THREE.Quaternion()
  private snap = true
  private spin = 0
  private frame = 0
  private last = 0
  private size = 1 // the rocket with the throttled engine is larger
  private moving?: Moving
  private engine = { x: 0, y: 0, thrust: 0 }
  private open = 1 // legs, 1 is open
  private wantOpen = 1
  private stand = makeStand()
  private satellite = makeSatellite()
  private armsOpen = 1
  private wantArms = 1
  private selected = ''
  private hover = ''
  /** Called with the part that was clicked: 'motor', 'battery', 'm:' and the uid of a module ... */
  pick?: (part: string) => void
  private observer: ResizeObserver

  constructor(private host: HTMLElement, private flying: boolean) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    host.appendChild(this.renderer.domElement)
    this.renderer.domElement.setAttribute('aria-hidden', 'true')
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xc2c7c6, 2.1))
    const sun = new THREE.DirectionalLight(0xffffff, 2.4)
    sun.position.set(3, 5, -4); sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4; sun.shadow.bias = -0.0005
    Object.assign(sun.shadow.camera, { left: -1.2, right: 1.2, top: 1.2, bottom: -1.2, near: 0.5, far: 60 })
    this.scene.add(sun, sun.target)
    this.sun = sun
    this.rocket.add(this.body, this.flame, this.chute)
    this.stand.visible = false
    this.scene.add(this.rocket, this.stand, this.satellite, this.pad)
    this.ground()
    this.makeFlame(); this.makeChute()
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.maxPolarAngle = Math.PI * 0.52
    this.controls.minDistance = 0.6
    this.controls.maxDistance = flying ? 160 : 7
    this.controls.enablePan = false
    this.resetCamera()
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(host)
    this.resize()
    const el = this.renderer.domElement
    let down = { x: 0, y: 0 }
    el.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY } })
    el.addEventListener('pointerup', e => { if (this.pick && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) { const p = this.partAt(e); if (p) this.pick(p) } })
    el.addEventListener('pointermove', e => { if (this.pick && !e.buttons) { const p = this.partAt(e); if (p !== this.hover) { this.hover = p; el.style.cursor = p ? 'pointer' : ''; this.mark() } } })
    el.addEventListener('pointerleave', () => { if (this.hover) { this.hover = ''; this.mark() } })
    const loop = (t: number) => { this.frame = requestAnimationFrame(loop); this.tick(Math.min(0.1, (t - this.last) / 1000)); this.last = t }
    this.frame = requestAnimationFrame(loop)
  }
  private sun: THREE.DirectionalLight

  /** The part under the pointer. What is behind glass wins over the glass. */
  private partAt(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera)
    const hits = ray.intersectObject(this.body, true).filter(h => h.object.userData.part)
    const solid = hits.find(h => !((h.object as THREE.Mesh).material as THREE.Material).transparent)
    return ((solid ?? hits[0])?.object.userData.part as string) ?? ''
  }
  select(part: string) { this.selected = part; this.mark() }
  private mark() {
    this.body.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      if (!o.userData.part) return
      const m = o.material as THREE.MeshStandardMaterial, p = o.userData.part, on = !!p && (p === this.selected || p === this.hover)
      m.emissive.set(on ? ORANGE : 0); m.emissiveIntensity = p === this.selected ? 0.55 : 0.28
    })
  }

  resetCamera() {
    const s = this.size, h = (this.flying ? 0.55 : s > 1 ? 0.49 : 0.455) * s
    this.controls.target.set(this.rocket.position.x, this.rocket.position.y + h, this.rocket.position.z)
    this.camera.position.copy(this.controls.target).add(this.flying ? new THREE.Vector3(2.3 * s, 0.7, -3.9 * s) : new THREE.Vector3(1.15 * s, 0.42, -1.75 * s))
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight)
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    // Keep the whole rocket visible in narrow windows
    this.camera.fov = w / h < 0.8 ? 32 * Math.min(1.7, 0.8 / (w / h)) : 32
    this.camera.updateProjectionMatrix()
  }

  private ground() {
    const line = (color: string, opacity = 1) => new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity })
    if (!this.flying) {
      // Measuring table, one square is 100 mm
      const disc = new THREE.Mesh(new THREE.CircleGeometry(4, 96), new THREE.ShadowMaterial({ opacity: 0.16 }))
      disc.rotation.x = -Math.PI / 2; disc.receiveShadow = true
      const p: number[] = []
      for (let i = -10; i <= 10; i++) p.push(i / 10, 0.001, -1, i / 10, 0.001, 1, -1, 0.001, i / 10, 1, 0.001, i / 10)
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
      this.scene.add(disc, new THREE.LineSegments(g, line('#bcc4c7')), this.guides)
      return
    }
    this.scene.fog = new THREE.Fog('#e4e9eb', 90, 420)
    // Flat layers on the ground are drawn in order and do not write depth, so they never flicker
    const flat = (g: THREE.BufferGeometry, m: THREE.Material, order: number) => { const o = new THREE.Mesh(g, m); m.depthWrite = false; o.rotation.x = -Math.PI / 2; o.renderOrder = order; this.scene.add(o); return o }
    flat(new THREE.CircleGeometry(600, 64), new THREE.MeshBasicMaterial({ color: '#d2d8da' }), -9)
    // One square is 10 m: shows drift and speed
    const grid = new THREE.GridHelper(400, 40, 0xa9b2b5, 0xb3bcbf)
    grid.renderOrder = -8; (grid.material as THREE.Material).depthWrite = false; this.scene.add(grid)
    flat(new THREE.CircleGeometry(1.5, 64), new THREE.MeshBasicMaterial({ color: '#eef1f2' }), -7)
    flat(new THREE.CircleGeometry(6, 48), new THREE.ShadowMaterial({ opacity: 0.2 }), -5).receiveShadow = true
    for (const [a, b, c] of [[0.96, 1, ORANGE], [4.97, 5.03, 0x7d878a], [9.95, 10.05, 0x7d878a], [24.9, 25.1, 0x7d878a], [49.8, 50.2, 0x7d878a]] as const) {
      flat(new THREE.RingGeometry(a, b, 128), new THREE.MeshBasicMaterial({ color: c }), -6)
      if (b > 5) { const m = label(Math.round(a) + ' m', b > 20 ? 1.6 : 0.5); m.position.set(-b * 0.98, b > 20 ? 0.8 : 0.25, -b * 0.28); this.scene.add(m) }
    }
    // Height mast: every metre up to 10 m, then every 10 m, above 100 m every 50 m
    const mast = new THREE.Group(), dark = mat('#23292c')
    mast.position.set(-1.1, 0, 6.2); mast.rotation.y = 2.08 // behind the rocket on the left, as the camera starts
    for (const [r, a, b] of [[0.012, 0, 10], [0.04, 10, 100], [0.12, 100, 1200]]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, b - a, 8), dark); m.position.y = (a + b) / 2; mast.add(m) }
    for (let h = 1; h <= 1200; h += h < 10 ? 1 : h < 100 ? 10 : 50) {
      const size = h < 10 ? 0.26 : h < 100 ? 0.6 : 3, t = new THREE.Mesh(new THREE.BoxGeometry(size * 0.8, size * 0.06, size * 0.06), dark)
      t.position.set(size * 0.4, h, 0); mast.add(t)
      if (h >= 10 || h % 2 === 0) { const m = label(h + ' m', size); m.position.set(size, h, 0); mast.add(m) }
    }
    this.scene.add(mast)
    this.trail.frustumCulled = false
    this.scene.add(this.trail)
  }

  private makeFlame() {
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.2, 16), new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.75, depthWrite: false }))
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.11, 16), new THREE.MeshBasicMaterial({ color: 0xfff1b8 }))
    outer.rotation.x = inner.rotation.x = Math.PI
    outer.position.y = 0.045; inner.position.y = 0.09
    this.flame.add(outer, inner); this.flame.visible = false
  }

  private makeChute() {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.42, 32, 12, 0, Math.PI * 2, 0, Math.PI * 0.45), mat(ORANGE, { side: THREE.DoubleSide }))
    cap.position.y = 1.35
    const p: number[] = []
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; p.push(0, 0.62, 0, 0.415 * Math.cos(a), 1.42, 0.415 * Math.sin(a)) }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    this.chute.add(cap, new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x333333 })))
    this.chute.visible = false
  }

  private guides = new THREE.Group()
  /** Height ruler and centre of gravity beside the rocket, in mm above ground. */
  setGuides(cg?: number) {
    this.guides.traverse(o => { if (o instanceof THREE.Sprite) { o.material.map?.dispose(); o.material.dispose() } else if (o instanceof THREE.LineSegments) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
    this.guides.clear()
    if (cg === undefined || this.flying) return
    const top = new THREE.Box3().setFromObject(this.body).max.y, x = -0.34 * this.size, p: number[] = [], t = 0.03 * this.size
    const seg = (x0: number, y0: number, x1: number, y1: number, to = p) => to.push(x0, y0, 0, x1, y1, 0)
    const lines = (from: number[], color: number) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(from, 3)); this.guides.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color }))) }
    const text = (s: string, y: number) => { const m = label(s, 0.034 * this.size, true); m.material.depthTest = false; m.position.set(x - 0.012, y, 0); this.guides.add(m) }
    seg(x, 0, x, top)
    const step = top > 1.3 ? 0.5 : 0.2
    for (let i = 0; i / 10 < top; i++) { const major = Math.abs(i / 10 / step - Math.round(i / 10 / step)) < 1e-6; seg(x, i / 10, x + (major ? t : t / 2), i / 10); if (major && top - i / 10 > 0.06 * this.size && Math.abs(i / 10 - cg / 1000) > 0.035 * this.size) text(String(i * 100), i / 10) }
    seg(x, top, -0.05, top); text(Math.round(top * 1000) + ' mm', top)
    lines(p, 0x23292c)
    const c: number[] = []; seg(x, cg / 1000, -0.04, cg / 1000, c); lines(c, ORANGE); text('CG ' + Math.round(cg), cg / 1000)
  }

  private pad = new THREE.Group()
  private padKey = ''
  private carriage?: THREE.Group
  private guided = 0
  /** Launch tower and the landing point beside it, only at the launch site. */
  private buildPad(c: RocketConfig) {
    const t = towerOf(c), key = JSON.stringify(t) + variant(c)
    if (!this.flying || key === this.padKey) return
    this.padKey = key; this.pad.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose() }); this.pad.clear()
    if (!t.rail) return
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 96), new THREE.MeshBasicMaterial({ color: ORANGE, depthWrite: false })), spot = new THREE.Mesh(new THREE.CircleGeometry(1.5, 64), new THREE.MeshBasicMaterial({ color: '#eef1f2', depthWrite: false }))
    for (const [o, n] of [[spot, -7], [ring, -6]] as const) { o.rotation.x = -Math.PI / 2; o.position.set(t.east, 0, -t.north); o.renderOrder = n; this.pad.add(o) }
    const sign = label('Landing', 0.4); sign.position.set(t.east + 1.1, 0.3, -t.north)
    const { tower, carriage } = makeTower(t.rail, 0.049); this.carriage = carriage; this.guided = t.rail
    this.pad.add(sign, tower)
  }

  private look?: Look
  private models = new Map<string, THREE.BufferGeometry | null>()

  /** 3D model of a part in metres, standing centred on its base. Loads in the background, then builds the rocket again. */
  private model(p: HopPart) {
    const key = p.id + ' ' + p.version
    if (!this.models.has(key)) {
      this.models.set(key, null)
      new STLLoader().load(`/api/parts/${p.id}/model`, g => {
        g.rotateX(-Math.PI / 2); g.scale(0.001, 0.001, 0.001); g.computeVertexNormals(); g.computeBoundingBox()
        const b = g.boundingBox!
        g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2)
        this.models.set(key, g)
        if (this.look) this.build(this.look)
      }, undefined, () => { /* the plain cylinder stays */ })
    }
    return this.models.get(key)?.clone()
  }

  private exact?: Exact
  /** Rebuilds the model for a configuration. exact: all parts of the building guide, otherwise a sketch */
  build(look: Look, exact = look === this.look ? this.exact : undefined) {
    this.exact = exact
    const { config, kit, modules, cutaway, ids } = look, motor = kit.motor?.motor
    const legs = kit.legs?.legs ?? { radius: 270, clearance: 150 }, lift = legs.clearance / 1000 - 0.15
    this.body.position.y = this.flame.position.y = this.chute.position.y = lift // longer legs carry everything higher
    this.look = look; this.buildPad(config)
    this.body.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
    this.body.clear(); this.props = []; this.moving = undefined
    const kind = variant(config), size = kind === HIGH ? 1.95 : kind ? 1.55 : 1
    if (size !== this.size) { this.size = size; this.resetCamera() }
    this.chute.scale.setScalar(size)
    this.folds = !!kind && (kit.legs?.legs?.folds ?? 0) > 0
    this.satellite.visible = false; this.satellite.scale.setScalar(1)
    if (kind === HIGH) {
      this.body.position.y = this.chute.position.y = this.flame.position.y = 0
      const m = highRocket(this.body, look)
      this.props = m.props; this.moving = m
      this.moving.legs(this.open); this.moving.arms?.(this.armsOpen)
      this.mark()
      return
    }
    if (config.engine) {
      this.body.position.y = this.flame.position.y = this.chute.position.y = 0
      this.moving = engineRocket(this.body, look)
      this.moving.legs(this.open)
      this.mark()
      return
    }
    let part = 'body' // which part the next meshes belong to
    const add = (g: THREE.BufferGeometry, m: THREE.Material, y = 0, x = 0, z = 0) => {
      const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = !m.transparent; o.receiveShadow = true; o.userData.part = part
      this.body.add(o); return o
    }
    const glass = cutaway ? { transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide } : {}
    const cyl = (r: number, a: number, b: number, m: THREE.Material, open = false) => add(new THREE.CylinderGeometry(r, r, b - a, 48, 1, open), m, (a + b) / 2)
    const carbon = () => mat('#2a2f33', { roughness: 0.45 })
    const colours = look.colours ?? COLOURS, white = colours.body, E = config.tallBay ? 0.04 : 0, K = kit.camera ? CAMERA_RING / 1000 : 0 // taller bay and camera ring move the nose up

    if (exact) {
      for (const p of piecesOf(exact, colours)) {
        part = p.part
        add(p.geometry, mat(p.colour, p.clear ? { transparent: true, opacity: 0.3, roughness: 0.1, depthWrite: false } : p.shell && cutaway ? glass : {}))
      }
    } else cyl(R, 0.15, 0.69, mat(white, glass), true)
    if (exact) { /* all there */ } else if (cutaway) {
      part = 'bay'; cyl(R, 0.69, 0.79 + E, mat(colours.body, { ...glass, opacity: 0.14 }), true); part = 'body'
      const wall = () => mat('#8d969c')
      for (const h of [0.156, 0.232, 0.258, 0.326, 0.47, 0.525, 0.69, 0.787 + E]) cyl(R - 0.002, h, h + 0.003, wall())
      part = 'parachute'; cyl(0.031, 0.535, 0.64, mat('#f2c84b'))
      const box = (w: number, a: number, b: number, d: number, c: string) => add(new THREE.BoxGeometry(w, b - a, d), mat(c), (a + b) / 2)
      part = 'battery'
      const pack = kit.battery?.battery, tall = (kit.battery?.height ?? 76) / 2000
      box((pack?.width ?? 36) / 1000, 0.415 - tall, 0.415 + tall, (pack?.depth ?? 33) / 1000, kit.battery?.color ?? '#3d6fb4')
      part = 'electronics'; box(0.036, 0.493, 0.5, 0.036, '#2f8f56'); box(0.04, 0.302, 0.309, 0.04, '#2f8f56'); box(0.024, 0.8 + E + K, 0.808 + E + K, 0.024, '#2f8f56')
    } else {
      add(new THREE.CylinderGeometry(R, R, 0.004, 48), mat('#30363a'), 0.152)
      part = 'bay'
      if (config.clearBay) { // frame of make/cad.ts with clear film, the modules inside are drawn below
        const both = { side: THREE.DoubleSide }, w = STRUT / 1000 / R
        cyl(R + 0.0003, 0.69, 0.704, mat(white, both), true); cyl(R + 0.0003, 0.774 + E, 0.79 + E, mat(white, both), true); cyl(R - 0.002, 0.694, 0.699, mat(white))
        for (const a of HOLES) add(new THREE.CylinderGeometry(R + 0.0003, R + 0.0003, 0.07 + E, 8, 1, true, Math.PI - (a * Math.PI) / 180 - w / 2, w), mat(white, both), 0.739 + E / 2)
        cyl(R - 0.0012, 0.704, 0.774 + E, mat('#dfeaf0', { transparent: true, opacity: 0.16, roughness: 0.08, depthWrite: false, ...both }), true)
      } else cyl(R + 0.0003, 0.69, 0.79 + E, mat(white), true)
      for (const h of [0.689, 0.788 + E]) cyl(R + 0.0006, h, h + 0.002, mat('#30363a'), true)
      const n = Math.max(1, modules.length) // one stripe per module, so the outside shows what is inside
      if (!config.clearBay) modules.forEach((m, i) => { part = ids?.[i] ?? 'bay'; const s = add(new THREE.CylinderGeometry(R + 0.0009, R + 0.0009, (0.07 + E) / n, 48, 1, true, -0.5, 1), mat(m.color), 0.705 + ((0.07 + E) * (i + 0.5)) / n); s.rotation.y = Math.PI / 4 })
    }
    if (kit.camera && !exact) cameraRing(this.body, { radius: R, from: 0.79 + E, ring: K, camera: kit.camera, colour: colours.body, cutaway })
    // Pointed arch nose
    part = 'body'
    const L = 0.12, rho = (R * R + L * L) / (2 * R)
    const curve = Array.from({ length: 33 }, (_, i) => new THREE.Vector2(Math.max(0.0004, Math.sqrt(rho * rho - ((L * i) / 32) ** 2) + R - rho), (L * i) / 32))
    if (!exact) add(new THREE.LatheGeometry(curve, 48), mat(colours.accent, cutaway ? { ...glass, opacity: 0.3 } : {}), 0.79 + E + K)

    let y = 0.699
    modules.forEach((m, i) => {
      const h = m.height / 1000
      if (exact ? m.model : cutaway || config.clearBay) {
        part = ids?.[i] ?? 'bay'
        const own = m.model ? this.model(m) : undefined
        own ? add(own, mat(m.color), y) : add(new THREE.CylinderGeometry(m.category === 'satellite' ? 0.033 : 0.03, m.category === 'satellite' ? 0.033 : 0.03, h - 0.0015, 40), mat(m.color), y + h / 2)
      }
      y += h
    })

    // Solid motors, see rocket.Layout
    part = 'motor'
    const D = (motor?.diameter ?? 18) / 1000, len = (motor?.length ?? 70) / 1000
    for (const [n, e] of offsets(config.count, D * 1000, config.stages).map(o => o.map(v => v / 1000))) {
      const x = exact ? n : e, z = exact ? -e : -n // the holes in the printed rings
      add(new THREE.CylinderGeometry(D / 2, D / 2, len, 24), mat('#c9853d'), 0.147 + len / 2, x, z)
      add(new THREE.CylinderGeometry(0.004, 0.006, 0.006, 20), carbon(), 0.146, x, z)
    }

    // Arm cross, motors, propellers
    const blades = (kit.drive?.drive?.diameter ?? 129) / 2000, arm = R + blades + 0.0085, can = 0.0143 * Math.cbrt((kit.drive?.mass ?? 37.5) / 37.5)
    part = 'propellers'; if (!exact) cyl(R + 0.004, 0.32, 0.34, carbon())
    for (let i = 0; i < 4; i++) {
      part = 'propellers'
      const a = (i * Math.PI) / 2, x = Math.sin(a), z = -Math.cos(a)
      if (!exact) add(new THREE.BoxGeometry(0.01, 0.01, arm - R + 0.015), carbon(), 0.331, x * (arm + R) / 2, z * (arm + R) / 2).rotation.y = -a
      if (!exact) add(new THREE.CylinderGeometry(can, can, 0.02, 32), mat(kit.drive?.color ?? '#4b5358', { metalness: 0.6, roughness: 0.35 }), 0.346, x * arm, z * arm)
      const prop = new THREE.Group(); prop.position.set(x * arm, 0.361, z * arm); prop.scale.setScalar(blades / 0.0645)
      const blade = new THREE.Shape(); blade.moveTo(0, -0.004); blade.quadraticCurveTo(0.035, -0.013, 0.0645, -0.002); blade.lineTo(0.0645, 0.002); blade.quadraticCurveTo(0.03, 0.007, 0, 0.004)
      for (let k = 0; k < 3; k++) {
        const b = new THREE.Mesh(new THREE.ExtrudeGeometry(blade, { depth: 0.0012, bevelEnabled: false }), mat(ORANGE))
        b.rotation.set(-Math.PI / 2 + 0.16, 0, (k * 2 * Math.PI) / 3); b.castShadow = true; b.userData.part = part
        prop.add(b)
      }
      prop.add(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.009, 20), carbon()))
      this.body.add(prop); this.props.push(prop)
      if (exact) continue

      part = 'fins'
      if (config.fins) {
        const [wide, tip, root] = config.largeFins ? [0.062, 0.209, 0.233] : [0.05, 0.193, 0.215]
        const sheet = (points: [number, number][], colour: string | number) => { add(new THREE.ExtrudeGeometry(new THREE.Shape(points.map(p => new THREE.Vector2(...p))), { depth: 0.0015, bevelEnabled: false }), mat(colour), 0, x * R, z * R).rotation.y = Math.PI / 2 - a }
        if (hasFlaps(config)) { // see FLAP in make/cad.ts
          const [from, to, bottom, top] = [FLAP.from, FLAP.to, FLAP.bottom, FLAP.hinge + 3.5].map(v => v / 1000), out = R + FLAP.out / 1000
          sheet([[0, 0.155], [0.004, 0.155], [0.004, top], [to + 0.001, top], [to + 0.001, 0.155], [wide, 0.155], [wide, tip], [0, root]], colours.accent)
          sheet([[from, bottom], [to, bottom], [to, top - 0.001], [from, top - 0.001]], '#30363a')
          add(new THREE.BoxGeometry(0.0275, 0.0228, 0.0122), mat('#30363a'), FLAP.servo / 1000, x * out, z * out).rotation.y = -a
          const at = R + FLAP.at / 1000, side = -FLAP.horn / 1000
          cyl(0.0008, FLAP.hinge / 1000, FLAP.shaft / 1000, mat('#aeb4b8')).position.set(x * at + z * side, (FLAP.hinge + FLAP.shaft) / 2000, z * at - x * side)
        } else sheet([[0, 0.155], [wide, 0.155], [wide, tip], [0, root]], colours.accent)
      }

      // Damped leg, turned by 45 degrees
      part = 'legs'
      const q = a + Math.PI / 4, foot = new THREE.Vector3(Math.sin(q) * legs.radius / 1000, 0.01 - lift, -Math.cos(q) * legs.radius / 1000), tube = () => mat(kit.legs?.color ?? '#2a2f33', { roughness: 0.45 })
      const rod = (from: THREE.Vector3, to: THREE.Vector3, r: number, m: THREE.Material) => {
        const d = to.clone().sub(from), o = add(new THREE.CylinderGeometry(r, r, d.length(), 16), m)
        o.position.copy(from).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())
      }
      const at = (h: number) => new THREE.Vector3(Math.sin(q) * R, h, -Math.cos(q) * R)
      const top = at(0.325), along = (t: number) => top.clone().lerp(foot, t)
      rod(at(0.17), foot, 0.003, tube()); rod(top, foot, 0.003, tube())
      if ((kit.legs?.legs?.damping ?? 14) > 10) { rod(along(0.52), along(0.72), 0.008, mat('#e9ecec')); rod(along(0.72), along(0.745), 0.0095, carbon()) }
      add(new THREE.CylinderGeometry(0.013, 0.016, 0.009, 28), carbon(), 0.0045 - lift, foot.x, foot.z)

      // With flaps the range sensor hangs under this strut, see below
      if (i === 0 && !onTube(config)) {
        const p = at(0.17).lerp(foot, 0.45); part = 'electronics'
        add(new THREE.BoxGeometry(0.028, 0.012, 0.038), carbon(), p.y - 0.012, p.x, p.z).rotation.y = Math.PI - q
      }
    }
    // Range sensor in its housing on the tube, shape and place as in make/cad.ts. Angles there: 0 is arm 1 (right), 90 arm 3 (front)
    if (onTube(config) && !exact) {
      part = 'electronics'
      const turn = ((SENSOR.angle + 90) * Math.PI) / 180, z0 = SENSOR.z / 1000, dir = new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn))
      const put = (g: THREE.BufferGeometry, m: THREE.Material, y: number, out: number, side = 0) => { add(g, m, y, dir.x * (R + out) + dir.z * side, dir.z * (R + out) - dir.x * side).rotation.y = turn }
      put(new THREE.BoxGeometry(0.0335, 0.021, 0.026), carbon(), z0 + 0.0085, 0.008)
      const roof = new THREE.BoxGeometry(0.0335, 0.023, 0.026), v = roof.getAttribute('position')
      for (let i = 0; i < v.count; i++) if (v.getY(i) > 0) { v.setX(i, v.getX(i) * 0.72); if (v.getZ(i) > 0) v.setZ(i, -0.0064) }
      roof.computeVertexNormals()
      put(roof, carbon(), z0 + 0.0305, 0.008)
      put(new THREE.BoxGeometry(0.029, 0.001, 0.0165), mat('#2f8f56'), z0 - 0.0021, 0.0105)
      for (const s of [-0.007, 0.007]) put(new THREE.CylinderGeometry(0.0035, 0.0035, 0.003, 20), mat('#0c0e10', { roughness: 0.15 }), z0 - 0.0035, 0.0105, s)
    }
    this.mark()
  }

  setPose(p: Pose, jump = false) {
    this.target.set(p.east, Math.max(0, p.height), -p.north)
    const ax = (x: number, y: number, z: number, a: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z), a)
    this.aim.copy(ax(0, -1, 0, p.yaw)).multiply(ax(1, 0, 0, p.pitch)).multiply(ax(0, 0, -1, p.roll))
    if (jump) this.snap = true
  }
  private folds = false
  setEffects(o: { flame: boolean; chute: boolean; spin: number; engine?: { x: number; y: number; thrust: number } }) {
    this.flame.visible = o.flame && !(this.moving && !this.moving.arms); this.flameSize = this.moving?.arms ? 2.6 : 1; this.chute.visible = o.chute; this.spin = o.spin
    const k = Math.PI / 180
    this.engine = o.engine ? { x: o.engine.x * k, y: o.engine.y * k, thrust: o.engine.thrust } : { x: 0, y: 0, thrust: 0 }
  }
  /** Legs that can fold: 0 folded, 1 open. They move there within half a second, or at once. */
  setLegs(open: number, now = false) { this.wantOpen = open; if (now) this.open = open }
  /** Arms of the kilometre rocket, like the legs. */
  setArms(open: number, now = false) { this.wantArms = open; if (now) this.armsOpen = open }
  /** The satellite after its release: m north, east and up. */
  setSatellite(at?: [number, number, number]) {
    this.moving?.out?.(!!at); this.satellite.visible = !!at
    if (at) this.satellite.position.set(at[1], Math.max(0.06, at[2]), -at[0])
  }
  private flameSize = 1
  setTrail(track: Pose[]) {
    this.points = track.flatMap(p => [p.east, Math.max(0, p.height) + 0.15, -p.north])
    this.trail.geometry.dispose()
    this.trail.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(this.points, 3))
  }

  private tick(dt: number) {
    const k = this.snap ? 1 : 1 - Math.exp(-dt * 14)
    const from = this.rocket.position.clone()
    // The model turns about its centre of gravity, 0.4 m above the feet
    this.body.parent!.quaternion.slerp(this.aim, k)
    const arm = new THREE.Vector3(0, 0.4 * this.size, 0)
    const want = this.target.clone().add(arm).sub(arm.clone().applyQuaternion(this.rocket.quaternion))
    this.rocket.position.lerp(want, k)
    this.snap = false
    if (this.flying) {
      const d = this.rocket.position.clone().sub(from)
      this.camera.position.add(d); this.controls.target.add(d)
      this.sun.position.copy(this.rocket.position).add(new THREE.Vector3(6, 14, -8)); this.sun.target.position.copy(this.rocket.position)
    }
    this.guides.rotation.y = Math.atan2(this.camera.position.x - this.controls.target.x, this.camera.position.z - this.controls.target.z)
    this.props.forEach((p, i) => { p.rotation.y += (i % 2 ? 1 : -1) * this.spin * dt })
    if (this.moving) {
      const d = this.wantOpen - this.open
      this.open += Math.sign(d) * Math.min(Math.abs(d), dt * 2)
      const e = this.wantArms - this.armsOpen
      this.armsOpen += Math.sign(e) * Math.min(Math.abs(e), dt * 2)
      this.moving.arms?.(this.armsOpen)
      this.moving.legs(this.open); this.moving.engine(this.engine.x, this.engine.y, this.engine.thrust)
    }
    const at = this.rocket.position
    if (this.carriage && Math.hypot(at.x, at.z) < 0.3) this.carriage.position.y = Math.max(0, Math.min(this.guided, at.y)) // then it stays at the end stop
    this.stand.visible = this.folds && !(this.look && variant(this.look.config) === HIGH && this.flying) && this.open < 0.5 && this.target.y < 1
    if (this.flame.visible) { const f = this.flameSize; this.flame.scale.set(f, f * (0.85 + Math.random() * 0.35), f); if (f > 1) this.flame.position.y = 0.15 * (1 - f) + 0.01 }
    this.controls.update()
    this.camera.position.y = Math.max(0.08, this.camera.position.y)
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    cancelAnimationFrame(this.frame); this.observer.disconnect(); this.controls.dispose(); this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
