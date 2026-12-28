// SPDX-License-Identifier: GPL-3.0-or-later
// Loaded before the interface. Requests that would go to the HopLab program on a computer go to the one in this browser tab.
{
  // Every visit starts fresh. Only the language stays.
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('hoplab') && k !== 'hoplab-lang') localStorage.removeItem(k) } catch { /* private mode */ }
  // Opened with ?rocket=high-flyer: start with this ready-made rocket. The interface reads its project right after this script, so it cannot wait.
  const wish = new URLSearchParams(location.search).get('rocket')
  if (/^[a-z0-9-]+$/.test(wish ?? '')) try { const x = new XMLHttpRequest(); x.open('GET', `rockets/${wish}.json`, false); x.send(); if (x.status === 200) localStorage.setItem('hoplab-project', JSON.stringify(JSON.parse(x.responseText))) } catch { /* then the usual one */ }
  const worker = new Worker('worker.js'), open = new Map(), tell = m => { if (parent !== window) parent.postMessage({ demo: m }, location.origin) }
  let count = 0
  worker.onmessage = ({ data: m }) => m.id ? open.get(m.id)?.(m) : tell(m)
  worker.onerror = e => tell({ what: 'failed', error: e.message })
  const ask = (method, url, headers, body, on) => { const id = ++count; open.set(id, m => { if (m.what === 'end') open.delete(id); on(m) }); worker.postMessage({ id, method, url, headers, body }, body ? [body.buffer] : []); return () => { worker.postMessage({ id, stop: true }); open.delete(id) } }
  const real = window.fetch.bind(window)
  window.fetch = async (input, init = {}) => {
    const r = input instanceof Request ? input : null, url = new URL(r ? r.url : input, location.origin)
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return real(input, init)
    const method = (init.method || r?.method || 'GET').toUpperCase(), headers = Object.fromEntries(new Headers(init.headers || r?.headers))
    const raw = init.body ?? null, body = raw === null ? null : new Uint8Array(await new Response(raw).arrayBuffer()), signal = init.signal
    if (method === 'POST') tell({ what: 'did', path: url.pathname.slice(5), body: typeof raw === 'string' && raw.length < 2e5 ? raw : '' })
    return new Promise((done, fail) => {
      let feed
      const stop = ask(method, url.pathname + url.search, headers, body, m => {
        if (m.what === 'head') done(new Response([204, 304].includes(m.status) ? null : new ReadableStream({ start(c) { feed = c }, cancel() { stop() } }), { status: m.status, headers: m.headers }))
        else if (m.what === 'data') try { feed?.enqueue(m.data) } catch { /* nobody reads any more */ }
        else try { feed?.close() } catch { /* closed already */ }
      })
      signal?.addEventListener('abort', () => { stop(); const e = new DOMException('Aborted', 'AbortError'); try { feed?.error(e) } catch { /* closed */ } fail(e) })
    })
  }
  // The live connection. The program in the browser does not get lost, so there is no reconnecting.
  window.EventSource = class extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSED = 2
    readyState = 0
    constructor(url) {
      super()
      const text = new TextDecoder(); let rest = ''
      this.stop = ask('GET', url, { Accept: 'text/event-stream' }, null, m => {
        if (m.what === 'head') { this.readyState = m.status === 200 ? 1 : 2; const e = new Event(m.status === 200 ? 'open' : 'error'); this.dispatchEvent(e); this['on' + e.type]?.(e) }
        else if (m.what === 'end') { this.readyState = 2; const e = new Event('error'); this.dispatchEvent(e); this.onerror?.(e) }
        else {
          const parts = (rest + text.decode(m.data, { stream: true })).split('\n\n'); rest = parts.pop()
          for (const p of parts) {
            let name = 'message'; const data = []
            for (const l of p.split('\n')) { if (l.startsWith('event:')) name = l.slice(6).trim(); else if (l.startsWith('data:')) data.push(l.slice(5).replace(/^ /, '')) }
            if (data.length) { const e = new MessageEvent(name, { data: data.join('\n') }); this.dispatchEvent(e); if (name === 'message') this.onmessage?.(e) }
          }
        }
      })
    }
    close() { this.readyState = 2; this.stop() }
  }
  // Links to files of the program
  addEventListener('click', async e => {
    const a = e.target.closest?.('a[href]')
    if (['/thrust-stand.zip', '/test-board.zip'].includes(a?.getAttribute('href'))) a.href = a.getAttribute('href').slice(1)
    if (!a || !a.getAttribute('href').startsWith('/api/')) return
    e.preventDefault()
    const r = await fetch(a.getAttribute('href')), b = await r.blob(), to = document.createElement('a')
    to.href = URL.createObjectURL(b); to.download = a.download || /filename="?([^";]+)/.exec(r.headers.get('Content-Disposition') || '')?.[1] || a.getAttribute('href').split('/').pop()
    to.click(); setTimeout(() => URL.revokeObjectURL(to.href), 5000)
  }, true)
  // The frame around it already shows the logo
  if (parent !== window) { const s = document.createElement('style'); s.textContent = '.brand { display: none }.top { padding-left: 0 }'; document.head.append(s) }
  const where = () => tell({ what: 'at', step: location.hash === '#test/series' ? 'test/series' : location.hash.slice(1).split('/')[0] || 'build' })
  addEventListener('hashchange', where); addEventListener('load', where)
}
