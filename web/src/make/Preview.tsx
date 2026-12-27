// SPDX-License-Identifier: GPL-3.0-or-later
// One printed part on the print bed, to turn and look at.
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useLang } from '../lang'

export type Shape = { positions: Float32Array; index: Uint32Array; size: number[] }

export function Preview({ shape, name }: { shape?: Shape; name: string }) {
  const { L } = useLang(), host = useRef<HTMLDivElement>(null), stage = useRef<{ show: (s: Shape, name: string) => void } | null>(null)
  useEffect(() => {
    const box = host.current!
    let renderer: THREE.WebGLRenderer
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) } catch { return }
    renderer.setPixelRatio(Math.min(2, devicePixelRatio)); box.appendChild(renderer.domElement)
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 1, 4000)
    camera.up.set(0, 0, 1) // before the controls: they read the axis to turn around only once
    const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true; controls.dampingFactor = 0.12
    scene.add(new THREE.HemisphereLight('#ffffff', '#8b9499', 2.2))
    const sun = new THREE.DirectionalLight('#ffffff', 2.4); sun.position.set(-150, -260, 320); scene.add(sun)
    const bed = new THREE.GridHelper(250, 25, '#9aa5aa', '#cfd6d9'); bed.rotation.x = Math.PI / 2; scene.add(bed)
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: '#fe5a2a', roughness: 0.6, flatShading: true })); scene.add(mesh)
    const draw = () => renderer.render(scene, camera)
    const fit = () => { const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); draw() }
    let frame = 0 // the view glides to a stop: every change asks for the next one until nothing moves
    controls.addEventListener('change', () => { draw(); frame ||= requestAnimationFrame(() => { frame = 0; controls.update() }) })
    const seen = new ResizeObserver(fit); seen.observe(box)
    let shown = ''
    stage.current = { show: (s, name) => {
      mesh.geometry.dispose()
      mesh.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(s.positions, 3)).setIndex(new THREE.BufferAttribute(s.index, 1))
      mesh.geometry.computeVertexNormals()
      const far = Math.max(40, Math.hypot(...s.size)) * 2.3
      controls.minDistance = far * 0.25; controls.maxDistance = Math.min(3000, far * 4)
      // The same part, computed again because somebody changed the rocket: leave the view as it was turned
      if (shown !== name) { controls.target.set(0, 0, s.size[2] / 2); camera.position.set(-far * 0.45, -far * 0.7, s.size[2] / 2 + far * 0.5) }
      shown = name; controls.update(); draw()
    } }
    return () => { stage.current = null; cancelAnimationFrame(frame); seen.disconnect(); controls.dispose(); mesh.geometry.dispose(); renderer.dispose(); renderer.domElement.remove() }
  }, [])
  useEffect(() => { if (shape) stage.current?.show(shape, name) }, [shape]) // eslint-disable-line
  return <div className="part-view" ref={host} role="img" aria-label={L('3D-Ansicht: ', '3D view: ') + name} />
}
