// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The Go program embeds dist/. During development it answers /api on port 8711.
export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' }, // the geometry kernel loads parts of itself on demand
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 1200 },
  server: { proxy: { '/api': { target: 'http://localhost:8711', changeOrigin: true, configure: p => p.on('proxyReq', r => r.removeHeader('origin')) } } },
})
