// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState, type RefObject } from 'react'
import { RocketScene, type Look } from './scene'
import { useLang } from './lang'
import type { Info, Project } from './api'
import { useExact } from './exact'
import { coloursOf } from './colours'

/** 3D view. Without WebGL it shows a note and the rest of the app keeps working. */
export function View({ look: plain, project, info, guides, flying = false, scene, selected = '', pick, legs, arms }: { look: Look; project?: Project; info?: Info; guides?: { cg: number } | null; legs?: number; arms?: number; flying?: boolean; scene?: RefObject<RocketScene | null>; selected?: string; pick?: (part: string) => void }) {
  const { L } = useLang()
  const host = useRef<HTMLDivElement>(null), own = useRef<RocketScene>(null)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    try { own.current = new RocketScene(host.current!, flying) } catch { setBroken(true); return }
    if (scene) scene.current = own.current
    return () => { own.current?.dispose(); own.current = null; if (scene) scene.current = null }
  }, [flying, scene])
  const look: Look = { ...plain, colours: coloursOf(project) }
  const exact = useExact(project, info), key = JSON.stringify(look) + (exact?.key ?? '')
  useEffect(() => { own.current?.build(look, exact) }, [key, flying]) // eslint-disable-line
  useEffect(() => { own.current?.setGuides(guides?.cg) }, [guides?.cg, key, flying])
  useEffect(() => { if (own.current) own.current.pick = pick })
  useEffect(() => { if (legs !== undefined) own.current?.setLegs(legs) }, [legs, key, flying])
  useEffect(() => { if (arms !== undefined) own.current?.setArms(arms) }, [arms, key, flying])
  useEffect(() => { own.current?.select(selected) }, [selected, key, flying])
  return <div className="view" ref={host} role="img" aria-label={L('3D-Modell der Rakete', '3D model of the rocket')}>
    {broken && <p className="view-note">{L('Dein Browser zeigt keine 3D-Grafik an. Alles andere funktioniert trotzdem.', 'Your browser cannot show 3D graphics. Everything else still works.')}</p>}
  </div>
}
