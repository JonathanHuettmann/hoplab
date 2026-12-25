// SPDX-License-Identifier: GPL-3.0-or-later
import { createContext, useContext } from 'react'
import type { Text } from './api'

export type Lang = 'de' | 'en'
export const LangContext = createContext<Lang>('en')

export function useLang() {
  const lang = useContext(LangContext)
  const L = (de: string | Text, en?: string) => (typeof de === 'string' ? (lang === 'de' ? de : en ?? de) : de[lang])
  const N = (v: number, digits = 0) => (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return { lang, L, N }
}

export const PHASES: Record<string, Text> = {
  BOOT: { de: 'Systemstart', en: 'Starting up' }, READY: { de: 'Bereit', en: 'Ready' }, SPOOL: { de: 'Propeller laufen an', en: 'Propellers spool up' },
  BOOST: { de: 'Zündung', en: 'Ignition' }, COAST: { de: 'Brennschluss', en: 'Burnout' }, FALL: { de: 'Gipfel', en: 'Top of flight' },
  BRAKE: { de: 'Bremsen', en: 'Braking' }, LAND: { de: 'Landeanflug', en: 'Final approach' }, DONE: { de: 'Gelandet', en: 'Landed' },
  GAP: { de: 'Pause vor dem zweiten Paar', en: 'Pause before the second pair' }, BOOST2: { de: 'Zweites Paar zündet', en: 'Second pair ignites' },
  HOLD: { de: 'Warten: keine Zündung', en: 'Hold: no ignition' }, EMERGENCY: { de: 'Notfall: Fallschirm', en: 'Emergency: parachute' },
  BLIND: { de: 'Landung ohne GPS', en: 'Landing without GPS' },
}

/** With the throttled engine some phases mean something else. */
const ENGINE_PHASES: Record<string, Text> = {
  SPOOL: { de: 'Letzte Prüfung', en: 'Final check' }, COAST: { de: 'Steigflug', en: 'Climbing' }, FALL: { de: 'Gipfel, Sinkflug', en: 'Top, descending' }, HOLD: { de: 'Triebwerk aus', en: 'Engine off' },
}
export const phaseName = (id: string, engine?: string): Text => (engine && ENGINE_PHASES[id]) || PHASES[id] || { de: id, en: id }

export const OUTCOMES: Record<string, Text> = {
  landed: { de: 'Weich gelandet', en: 'Soft landing' }, hard: { de: 'Hart aufgesetzt', en: 'Hard landing' }, far: { de: 'Zu weit entfernt gelandet', en: 'Landed too far away' },
  tipped: { de: 'Umgekippt', en: 'Tipped over' }, crash: { de: 'Abgestürzt', en: 'Crashed' }, parachute: { de: 'Am Fallschirm gelandet', en: 'Down by parachute' }, 'no-ignition': { de: 'Sicher am Boden geblieben', en: 'Stayed safely on the ground' },
  'no-start': { de: 'Nicht gestartet', en: 'Did not start' }, timeout: { de: 'Flug zu lang', en: 'Flight took too long' }, error: { de: 'Fehler im Simulator', en: 'Simulator error' },
}
