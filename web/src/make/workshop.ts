// SPDX-License-Identifier: GPL-3.0-or-later
// Has the printed parts computed by a few workers, one part each at a time. Starts before anybody opens Make,
// hands out every part as soon as it is ready and remembers the last few rockets.
import { useEffect, useState, useSyncExternalStore } from 'react'
import wasmUrl from 'manifold-3d/manifold.wasm?url'
import type { Info, Project } from '../api'
import { kitOf, partOf } from '../project'
import { defaults, type Printed, type Rocket, type Rod, type Settings } from './cad'
import { rocketOf, type Door, type Hole } from './plan'
import type { Shape } from './Preview'
import type { Outline } from './plates'

export type Part = Omit<Printed, 'solid'>
/** shift: from the place in the rocket (after spin and turn) to the print bed */
export type Made = { grams: number; size: number[]; shape: Shape; outline: Outline; shift: number[]; file: Uint8Array }
/** body: the drilled tube, for pictures */
export type Design = { parts: Part[]; rods: Rod[]; drill: Hole[]; armRadius: number; door: Door; body: Shape }
export type Job = { key: string; design?: Design; made: (Made | undefined)[]; done: number; failed?: string }
export type Ask = { do: 'design'; engine: WebAssembly.Module; rocket: Rocket; settings: Settings } | { do: 'build'; part: number } | { do: 'board'; engine: WebAssembly.Module } | { do: 'pack'; files: Record<string, Uint8Array> }
export type Answer = { is: 'designed'; design: Design } | { is: 'built'; part: number; made: Made } | { is: 'board'; parts: (Part & { made: Made })[] } | { is: 'packed'; zip: Uint8Array<ArrayBuffer> } | { is: 'failed'; why: string }

const KEEP = 4
let job: Job | null = null, crew: Worker[] = [], first = 'nose', engine: Promise<WebAssembly.Module> | undefined
const finished = new Map<string, Job>(), watching = new Set<() => void>()
const show = (j: Job) => { job = j; watching.forEach(f => f()) }
const hire = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
const dismiss = () => { crew.forEach(w => w.terminate()); crew = [] } // also frees the memory of the geometry kernel
const load = () => engine ??= fetch(wasmUrl).then(async r => { if (!r.ok) throw new Error('manifold.wasm ' + r.status); return WebAssembly.compile(await r.arrayBuffer()) }).catch(e => { engine = undefined; throw e })

/** What the printed parts of a project depend on */
export function order(project: Project, info: Info) {
  const rocket = rocketOf(project, kitOf(info.parts, project.rocket), project.payload.flatMap(p => partOf(info.parts, p) ?? []))
  const settings: Settings = { ...defaults, ...project.make }
  if (!settings.printTube || settings.antenna !== '868') delete settings.antenna // only the long strips for 868 MHz change a part: they pass the upper coupler
  return rocket && { rocket, settings, key: JSON.stringify([rocket, settings]) }
}

export function prepare(o: NonNullable<ReturnType<typeof order>>) {
  if (job?.key === o.key && !job.failed) return
  dismiss()
  const known = finished.get(o.key)
  if (known) return show(known)
  show({ key: o.key, made: [], done: 0 })
  const mine = () => job?.key === o.key, fail = (why: string) => { if (mine()) { dismiss(); show({ ...job!, failed: why }) } }
  let open: number[] | undefined
  load().then(module => {
    if (!mine() || crew.length) return
    crew = Array.from({ length: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) }, hire)
    for (const w of crew) {
      const next = () => {
        const parts = job!.design!.parts, at = Math.max(0, open!.findIndex(i => parts[i].id === first)), [part] = open!.splice(at, 1)
        if (part !== undefined) w.postMessage({ do: 'build', part } satisfies Ask)
      }
      w.onmessage = ({ data }: MessageEvent<Answer>) => {
        if (!mine() || !crew.includes(w)) return
        if (data.is === 'failed') return fail(data.why)
        if (data.is === 'designed' && !open) { open = data.design.parts.map((_, i) => i); show({ ...job!, design: data.design }) }
        if (data.is === 'built') {
          const made = [...job!.made]; made[data.part] = data.made
          const now = { ...job!, made, done: job!.done + 1 }
          if (now.done === now.design!.parts.length) {
            dismiss(); finished.set(o.key, now)
            if (finished.size > KEEP) finished.delete(finished.keys().next().value!)
          }
          show(now)
        }
        if (crew.includes(w)) next()
      }
      w.onerror = e => fail(e.message || 'worker')
      w.postMessage({ do: 'design', engine: module, rocket: o.rocket, settings: o.settings } satisfies Ask)
    }
  }).catch(e => fail(String(e)))
}

/** The part somebody is looking at comes first */
export const prefer = (id: string) => { first = id }

export const useJob = () => useSyncExternalStore(f => { watching.add(f); return () => { watching.delete(f) } }, () => job)

/** One question to a worker of its own */
function ask<K extends Answer['is']>(question: Ask, is: K): Promise<Extract<Answer, { is: K }>> {
  const w = hire()
  return new Promise<Extract<Answer, { is: K }>>((ok, no) => {
    w.onmessage = ({ data }: MessageEvent<Answer>) => data.is === is ? ok(data as Extract<Answer, { is: K }>) : no(new Error(data.is === 'failed' ? data.why : data.is))
    w.onerror = e => no(new Error(e.message || 'worker'))
    w.postMessage(question)
  }).finally(() => w.terminate())
}

export const pack = (files: Record<string, Uint8Array>) => ask({ do: 'pack', files }, 'packed').then(a => a.zip)

let board: Promise<(Part & { made: Made })[]> | undefined
/** The parts of the test board. They are the same for every rocket, so they are computed once. */
export function useBoard(wanted: boolean) {
  const [parts, set] = useState<(Part & { made: Made })[]>()
  useEffect(() => {
    if (!wanted || parts) return
    let here = true
    board ??= load().then(engine => ask({ do: 'board', engine }, 'board')).then(a => a.parts)
    board.then(p => { if (here) set(p) }, () => { board = undefined }) // the ZIP is still there
    return () => { here = false }
  }, [wanted, parts])
  return parts
}
