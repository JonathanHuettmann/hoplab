// SPDX-License-Identifier: GPL-3.0-or-later
// Says aloud what everybody has to know while they watch the sky and not the screen: the signal is lost, it is back,
// what the rocket does. Off until somebody switches it on, and only on that computer.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { phaseName, useLang } from './lang'
import { useLive } from './live'
import { variant } from './project'
import type { Project, State } from './api'

const KEY = 'hoplab-announce'
let on = (() => { try { return localStorage.getItem(KEY) === '1' } catch { return false } })()
const listeners = new Set<() => void>()
let sound: AudioContext | null = null

/** Browsers allow sound only after a click, so this belongs into the handler of one. */
function wake() { try { sound ??= new AudioContext(); if (sound.state !== 'running') sound.resume() } catch { /* no sound on this device */ } }
export function setAnnounce(v: boolean) { on = v; try { localStorage.setItem(KEY, v ? '1' : '0') } catch { /* private mode */ } if (v) wake(); else speechSynthesis?.cancel(); listeners.forEach(f => f()) }
export const useAnnounce = () => useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f) } }, () => on)

function beep(tones: number[]) {
  if (!sound || sound.state !== 'running') return
  tones.forEach((hz, i) => {
    const o = sound!.createOscillator(), g = sound!.createGain(), t = sound!.currentTime + i * 0.22
    o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
    o.connect(g).connect(sound!.destination); o.start(t); o.stop(t + 0.2)
  })
}
function speak(text: string, lang: string) {
  if (!('speechSynthesis' in window)) return
  speechSynthesis.cancel() // the newest matters
  const u = new SpeechSynthesisUtterance(text); u.lang = lang === 'de' ? 'de-DE' : 'en-GB'; u.rate = 1.1; speechSynthesis.speak(u)
}

/** No news from the rocket. In the air a second and a half is a long time, on the pad three are normal. */
export const silent = (s: State) => s.age > (s.armed ? 1.5 : 3)

/** Belongs into the frame of the page, so that it also works outside "Fly". */
export function useAnnouncer(project: Project | null) {
  const { L, lang } = useLang(), wanted = useAnnounce(), status = useLive(l => l.status), online = useLive(l => l.online), session = useLive(l => l.session)
  // A page that was reloaded has the switch on but no permission for sound yet: the next click anywhere gives it
  useEffect(() => { if (!wanted) return; const f = () => wake(); window.addEventListener('pointerdown', f, { once: true }); return () => window.removeEventListener('pointerdown', f) }, [wanted])
  const real = status?.kind === 'real', s = status?.state, heard = !!s && s.age >= 0
  const lost = heard && real && silent(s!) || heard && !online, phase = s?.phase ?? ''
  const before = useRef({ lost: false, phase: '', session: -1 }), [again, setAgain] = useState(0)
  useEffect(() => { if (!lost || !wanted) { setAgain(0); return } const t = setInterval(() => setAgain(n => n + 1), 8000); return () => clearInterval(t) }, [lost, wanted])
  useEffect(() => {
    const b = before.current, fresh = b.session !== session
    before.current = { lost, phase, session }
    if (!wanted) return
    if (lost && (!b.lost || fresh || again > 0 && again < 4)) { beep([880, 440, 880, 440]); speak(L('Kein Signal', 'Signal lost'), lang); return }
    if (!lost && b.lost && heard) { beep([440, 880]); speak(L('Signal ist zurück', 'Signal is back'), lang); return }
    if (phase && phase !== b.phase && !fresh && !lost && phase !== 'BOOT') {
      if (phase === 'EMERGENCY') beep([880, 440, 880, 440])
      speak(L(phaseName(phase, real || !project ? '' : variant(project.rocket))), lang)
    }
  }, [lost, phase, session, again, wanted]) // eslint-disable-line
}
