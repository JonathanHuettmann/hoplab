// SPDX-License-Identifier: GPL-3.0-or-later
// Runs the HopLab program next to the page, so that the page stays smooth while rockets fly.
importScripts('files.js', 'wasm_exec.js')
const waiting = []
let ready = false
const send = (id, what, a, b) => what === 'data' ? postMessage({ id, what, data: a }, [a.buffer]) : postMessage({ id, what, status: a, headers: b })
const run = m => m.stop ? hoplabStop(m.id) : hoplab(m.id, m.method, m.url, m.headers, m.body, send)
onmessage = e => ready ? run(e.data) : waiting.push(e.data)
globalThis.hoplabReady = version => { ready = true; postMessage({ what: 'ready', version }); waiting.splice(0).forEach(run) }
const load = async () => {
  const r = await fetch('hoplab.wasm')
  if (!r.ok) throw new Error('hoplab.wasm ' + r.status)
  // The size that matters for the bar is the unpacked one: the server sends the file compressed
  const total = SIZE, parts = []
  let got = 0, told = 0
  for (const reader = r.body.getReader(); ;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value); got += value.length
    if (got - told > total / 50) { told = got; postMessage({ what: 'loading', share: Math.min(1, got / total) }) }
  }
  postMessage({ what: 'loading', share: 1 })
  const go = new Go()
  go.env = { HOME: '/home', TMPDIR: '/tmp' }
  const { instance } = await WebAssembly.instantiate(await new Blob(parts).arrayBuffer(), go.importObject)
  await go.run(instance)
  throw new Error('HopLab has stopped')
}
load().catch(e => postMessage({ what: 'failed', error: e.message }))
