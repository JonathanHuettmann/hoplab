// SPDX-License-Identifier: GPL-3.0-or-later
// Flies one rocket with the finished test drive, without a browser: node demo/build.mjs && node demo/test.mjs
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const app = new URL('../site/demo/app/', import.meta.url), read = f => readFileSync(new URL(f, app))
const c = vm.createContext({ console, TextDecoder, TextEncoder, performance, crypto, WebAssembly, setTimeout, clearTimeout, URL, Date })
c.globalThis = c
for (const f of ['files.js', 'wasm_exec.js']) vm.runInContext(read(f).toString(), c, { filename: f })
const ready = new Promise(ok => { c.hoplabReady = ok }), go = new (vm.runInContext('Go', c))()
go.env = { HOME: '/home', TMPDIR: '/tmp' }
go.run((await WebAssembly.instantiate(read('hoplab.wasm'), go.importObject)).instance)
console.log('HopLab', await ready, 'runs')
let id = 0
const bytes = b => vm.runInContext('a => new Uint8Array(a)', c)([...b]), text = new TextDecoder()
const ask = (method, path, body, on) => new Promise(done => {
  let out = '', status = 0
  c.hoplab(++id, method, '/api/' + path, { 'Content-Type': 'application/json', 'X-HopLab': '1' }, body ? bytes(new TextEncoder().encode(JSON.stringify(body))) : null,
    (_, what, a) => { if (what === 'head') status = a; else if (what === 'data') { out += text.decode(a); on?.(out) } else done({ status, out }) })
})
const get = async (...a) => { const r = await ask(...a); if (r.status !== 200) throw new Error(`${a[1]}: ${r.status} ${r.out}`); return r.out }
const { project } = JSON.parse(await get('GET', 'rockets')).find(r => r.id === 'first-hop')
await get('POST', 'space/open', { project })
const sent = JSON.parse(await get('POST', 'blueprint/try', { project })), result = sent.result ?? sent
console.log('trial flight:', result.outcome, 'touchdown', result.touchdown?.toFixed(2), 'm/s')
process.exit(result.outcome === 'landed' ? 0 : 1)
