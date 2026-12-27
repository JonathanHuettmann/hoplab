// SPDX-License-Identifier: GPL-3.0-or-later

// The test drive on the website: all of HopLab, compiled for the browser. Nothing leaves the computer of the visitor, and a
// reload starts from the beginning. Instead of ArduPilot a small stand-in flies, see internal/pilot. Build it with demo/build.mjs.
package main

import (
	"bytes"
	"context"
	"io"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"runtime"
	"sync"
	"syscall/js"
	"testing/fstest"

	"github.com/JonathanHuettmann/hoplab/internal/pilot"
	"github.com/JonathanHuettmann/hoplab/internal/server"
	"github.com/JonathanHuettmann/hoplab/internal/sim"
)

var version = "dev"

// answer passes what the server writes on to the page. The live connection flushes after every event.
type answer struct {
	send   js.Value
	id     js.Value
	header http.Header
	status int
	buf    bytes.Buffer
}

func (a *answer) Header() http.Header { return a.header }
func (a *answer) WriteHeader(status int) {
	if a.status == 0 {
		a.status = status
		head := map[string]any{}
		for k := range a.header {
			head[k] = a.header.Get(k)
		}
		a.send.Invoke(a.id, "head", status, head)
	}
}
func (a *answer) Write(b []byte) (int, error) {
	if a.status == 0 {
		if a.header.Get("Content-Type") == "" {
			a.header.Set("Content-Type", http.DetectContentType(b))
		}
		a.WriteHeader(http.StatusOK)
	}
	n, err := a.buf.Write(b)
	if a.buf.Len() > 64<<10 {
		a.Flush()
	}
	return n, err
}
func (a *answer) Flush() {
	a.WriteHeader(http.StatusOK)
	if a.buf.Len() == 0 {
		return
	}
	b := js.Global().Get("Uint8Array").New(a.buf.Len())
	js.CopyBytesToJS(b, a.buf.Bytes())
	a.buf.Reset()
	a.send.Invoke(a.id, "data", b)
}

func main() {
	sim.Pilot = pilot.Run
	s := server.New(context.Background(), version)
	h := s.Handler(fs.FS(fstest.MapFS{}))
	var mu sync.Mutex
	open := map[int]context.CancelFunc{}
	// hoplab(id, method, address, headers, body, send)
	js.Global().Set("hoplab", js.FuncOf(func(_ js.Value, a []js.Value) any {
		id, send := a[0], a[5]
		var body []byte
		if a[4].Truthy() {
			body = make([]byte, a[4].Get("length").Int())
			js.CopyBytesToGo(body, a[4])
		}
		r := httptest.NewRequest(a[1].String(), a[2].String(), io.NopCloser(bytes.NewReader(body)))
		r.Host, r.RemoteAddr, r.ContentLength = "localhost", "127.0.0.1:1", int64(len(body))
		keys := js.Global().Get("Object").Call("keys", a[3])
		for i := range keys.Length() {
			r.Header.Set(keys.Index(i).String(), a[3].Get(keys.Index(i).String()).String())
		}
		ctx, stop := context.WithCancel(context.Background())
		mu.Lock()
		open[id.Int()] = stop
		mu.Unlock()
		go func() {
			w := &answer{send: send, id: id, header: http.Header{}}
			defer func() {
				if x := recover(); x != nil && x != http.ErrAbortHandler {
					println("request failed:", a[2].String())
				}
				w.Flush()
				send.Invoke(id, "end")
				stop()
				mu.Lock()
				delete(open, id.Int())
				mu.Unlock()
			}()
			h.ServeHTTP(w, r.WithContext(ctx))
		}()
		return nil
	}))
	js.Global().Set("hoplabStop", js.FuncOf(func(_ js.Value, a []js.Value) any {
		mu.Lock()
		defer mu.Unlock()
		if stop := open[a[0].Int()]; stop != nil {
			stop()
		}
		return nil
	}))
	js.Global().Call("hoplabReady", version, runtime.Version())
	select {}
}
