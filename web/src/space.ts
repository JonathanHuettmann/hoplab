// SPDX-License-Identifier: GPL-3.0-or-later
// The project that is open. It lives on the HopLab computer, everybody who has it open changes the same one.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, get, post, type Project, type Saved } from './api'
import { onProject, useLive } from './live'
import { merge, same } from './merge'
import { example, load, parse, store } from './project'
import { who } from './Projects'

type State = { id: string; n: number; project: Project }
const ID = 'hoplab-open'
const remember = (id: string) => {
  try { localStorage.setItem(ID, id) } catch { /* private mode */ }
  const u = new URL(location.href)
  if (u.searchParams.get('p') !== id) { u.searchParams.set('p', id); history.replaceState(null, '', u) }
}
const known = () => new URL(location.href).searchParams.get('p') || localStorage.getItem(ID) || ''
const read = (p: unknown) => parse(JSON.stringify(p))

export function useProject(de: boolean) {
  const [project, show] = useState<Project | null>(null), [error, setError] = useState('')
  const online = useLive(l => l.online), locked = useLive(l => l.locked), view = useLive(l => l.space)
  const local = useRef<Project | null>(null) // what this page shows
  const base = useRef<State | null>(null)    // the newest state from HopLab this page knows
  const timer = useRef(0), sending = useRef<Promise<void> | null>(null)

  const put = (p: Project) => { local.current = p; store(p); show(p) }
  const take = (s: State) => {
    const b = base.current
    if (b && s.id === b.id && s.n <= b.n) return
    base.current = s
    put(b && b.id === s.id && local.current ? merge(b.project, s.project, local.current) : s.project)
  }

  const send = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current)
    if (sending.current) await sending.current
    const b = base.current, mine = local.current
    if (!b || !mine || same(mine, b.project)) return
    const run = async () => {
      try {
        const r = await post<{ n: number }>('space/change', { id: b.id, n: b.n, project: mine })
        if (base.current?.id === b.id && r.n > base.current.n) base.current = { id: b.id, n: r.n, project: mine }
        setError('')
      } catch (e) {
        const d = e instanceof ApiError && e.status === 409 ? e.data as { n?: number; project?: unknown } : null
        if (d?.n && d.project) take({ id: b.id, n: d.n, project: read(d.project) })
        else throw e
      }
    }
    sending.current = run().finally(() => { sending.current = null })
    await sending.current
    return send() // what has changed in the meantime
  }, [])
  const later = () => { clearTimeout(timer.current); timer.current = window.setTimeout(() => send().catch(e => setError((e as Error).message)), 200) }

  const change = (p: Partial<Project>) => { if (local.current) { put({ ...local.current, ...p }); later() } }

  const enter = async (q: { id: string } | { project: Project }) => {
    await send().catch(() => {})
    const s = await post<State>('space/open', { ...q, by: who() })
    if (base.current?.id !== s.id) base.current = local.current = null
    remember(s.id)
    take({ ...s, project: read(s.project) })
  }
  /** Opens the project of the last visit, else the one the team worked on last, else a new one. */
  const join = async () => {
    const id = base.current?.id ?? known()
    if (id) try { await enter({ id }); return later() } catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e }
    // Work from before projects were shared
    const old = load(de), mine = ![true, false].some(l => same(example(l), old))
    const list = await get<Saved[]>('projects')
    await enter(mine && !id ? { project: old } : list.length ? { id: list[0].id } : { project: example(de) })
  }

  useEffect(() => onProject(s => { if (s.id === base.current?.id) take({ ...s, project: read(s.project) }) }), [])
  // Also after HopLab was restarted: it has forgotten who has which project open
  const lost = online && !locked && !view
  useEffect(() => {
    if (!lost) return
    let alive = true, again = 0
    const go = () => join().then(() => setError('')).catch(e => { if (alive) { setError((e as Error).message); again = window.setTimeout(go, 2000) } })
    go()
    return () => { alive = false; clearTimeout(again) }
  }, [lost]) // eslint-disable-line

  return { project, id: base.current?.id ?? '', change, error, send, enter, replace: (p: Project) => { put(p); later() } }
}
