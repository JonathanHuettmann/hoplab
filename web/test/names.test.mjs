// SPDX-License-Identifier: GPL-3.0-or-later
// Windows and macOS do not tell Name.tsx from name.ts when one of them is imported as './name'. Linux does, so look for it here.
import { readdirSync } from 'node:fs'
const seen = new Map()
for (const f of readdirSync(new URL('../src', import.meta.url), { recursive: true })) {
  if (!/\.tsx?$/.test(f)) continue
  const key = f.replace(/\.tsx?$/, '').toLowerCase()
  if (seen.has(key)) throw new Error(`${seen.get(key)} and ${f} differ only in case or ending`)
  seen.set(key, f)
}
console.log('names ok')
