// SPDX-License-Identifier: GPL-3.0-or-later
// Colours of the printed parts: body, accents and everything inside. Build chooses them, the 3D view shows them,
// Make puts every colour on plates of its own.
import type { Project, Text } from './api'

export type Role = 'body' | 'accent' | 'inner'
export type Colours = Record<Role, string>
export const COLOURS: Colours = { body: '#fbfbf8', accent: '#fe3a04', inner: '#2a2f33' }
export const ROLES: [Role, Text][] = [['body', { de: 'Außen', en: 'Body' }], ['accent', { de: 'Akzente', en: 'Accents' }], ['inner', { de: 'Innen', en: 'Inside' }]]
const HEX = /^#[0-9a-f]{6}$/i

/** Projects come from files and from other people: anything that is no colour is ignored */
export function coloursOf(p?: Pick<Project, 'colours'>): Colours {
  const given = p?.colours, one = (r: Role) => (typeof given?.[r] === 'string' && HEX.test(given[r]!) ? given[r]!.toLowerCase() : COLOURS[r])
  return { body: one('body'), accent: one('accent'), inner: one('inner') }
}

/** What a printed part belongs to. Legs, camera hoods and motor plates are dark like the carbon beside them. */
export const roleOf = (id: string): Role =>
  /^(nose|tail|fin-flap|arm-ring|battery-door|sensor-housing|hatch$)/.test(id) ? 'accent' : /^(tube-|coupler|camera-ring|bay$|bay-frame|hatch-bay)/.test(id) ? 'body' : 'inner'
