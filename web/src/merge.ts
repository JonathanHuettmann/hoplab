// SPDX-License-Identifier: GPL-3.0-or-later
// Two people change the same project at the same time. Both changes are kept, as long as they do not concern the very same
// field. In that case the own one wins, the other one sees it a moment later.

type Dict = Record<string, unknown>
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false
  // A field that is missing and one that is undefined mean the same
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => same((a as Dict)[k], (b as Dict)[k])) && (!Array.isArray(a) || a.length === (b as unknown[]).length)
}
export { same }

/** Modules, blocks and connections are told apart by this, not by their place in the list. */
const idOf = (x: unknown): string | undefined => {
  const o = x as Dict
  if (!o || typeof o !== 'object') return
  return typeof o.uid === 'string' ? o.uid : typeof o.id === 'string' ? o.id : typeof o.from === 'string' ? o.from + '>' + o.to : undefined
}
const listed = (x: unknown): x is unknown[] => Array.isArray(x) && x.every(i => idOf(i) !== undefined)

/** Puts the difference between `base` and `mine` on top of `theirs`. */
export function merge<T>(base: T, theirs: T, mine: T): T {
  if (same(mine, base) || same(mine, theirs)) return theirs
  if (same(theirs, base)) return mine
  if (listed(base) && listed(theirs) && listed(mine)) {
    const of = (l: unknown[]) => new Map(l.map(i => [idOf(i)!, i]))
    const b = of(base), t = of(theirs), m = of(mine)
    // The order of whoever changed it, new items of the other at the end
    const moved = !same([...m.keys()].filter(k => b.has(k)), [...b.keys()].filter(k => m.has(k))), [first, second] = moved ? [m, t] : [t, m]
    const out: unknown[] = []
    for (const k of new Set([...first.keys(), ...second.keys()])) {
      if (b.has(k) && (!t.has(k) || !m.has(k))) continue // removed by one of them
      out.push(b.has(k) || (t.has(k) && m.has(k)) ? merge(b.get(k), t.get(k), m.get(k)) : t.get(k) ?? m.get(k))
    }
    return out as T
  }
  const plain = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x)
  if (plain(theirs) && plain(mine)) {
    const b = (plain(base) ? base : {}) as Dict, t = theirs as Dict, m = mine as Dict, out: Dict = {}
    for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) {
      const v = merge(b[k], t[k], m[k])
      if (v !== undefined) out[k] = v
    }
    return out as T
  }
  return mine
}
