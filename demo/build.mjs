// SPDX-License-Identifier: GPL-3.0-or-later
// Builds the test drive into site/demo: node demo/build.mjs. Needs Go and web/node_modules (npm ci).
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, gzipSync, constants } from 'node:zlib'

const root = fileURLToPath(new URL('..', import.meta.url)), out = join(root, 'site/demo'), app = join(out, 'app')
const run = (cmd, args, env = {}, cwd = root) => execFileSync(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim()
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true })
cpSync(join(root, 'demo/page'), out, { recursive: true })
run('npx', ['vite', 'build', '--base', './', '--outDir', app, '--emptyOutDir'], {}, join(root, 'web'))
const version = run('git', ['describe', '--tags', '--always'])
run('go', ['build', '-trimpath', '-ldflags', `-s -w -X main.version=${version.replace(/^v/, '')}`, '-o', join(app, 'hoplab.wasm'), './demo'], { GOOS: 'js', GOARCH: 'wasm' })
mkdirSync(join(app, 'rockets')); for (const f of readdirSync(join(root, 'rockets'))) if (f.endsWith('.json')) { const r = JSON.parse(readFileSync(join(root, 'rockets', f), 'utf8')); writeFileSync(join(app, 'rockets', f), JSON.stringify({ ...r.project, name: r.name.en })) }
for (const f of ['files.js', 'start.js']) cpSync(join(root, 'demo', f), join(app, f))
cpSync(join(run('go', ['env', 'GOROOT']), 'lib/wasm/wasm_exec.js'), join(app, 'wasm_exec.js'))
writeFileSync(join(app, 'worker.js'), readFileSync(join(root, 'demo/worker.js'), 'utf8').replace('SIZE', statSync(join(app, 'hoplab.wasm')).size))
const page = join(app, 'index.html'), html = readFileSync(page, 'utf8')
if (!html.includes('<script type="module"')) throw new Error('index.html has changed')
writeFileSync(page, html.replace('<script type="module"', '<meta name="robots" content="noindex"><script src="start.js"></script><script type="module"'))
// Licences: those of HopLab and of the Lua interpreter that only the test drive contains
const lua = run('go', ['list', '-m', '-f', '{{.Dir}}', 'github.com/yuin/gopher-lua'])
writeFileSync(join(out, 'licences.txt'), readFileSync(join(root, 'LICENSE'), 'utf8') + '\n' + readFileSync(join(root, 'THIRD-PARTY.txt'), 'utf8') + '\n\n' + '='.repeat(78) + '\ngithub.com/yuin/gopher-lua\n' + '='.repeat(78) + '\n' + readFileSync(join(lua, 'LICENSE'), 'utf8'))
// Compressed once here instead of for every visitor
const pack = dir => { for (const f of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, f.name); if (f.isDirectory()) pack(p); else if (/\.(js|css|wasm|html|txt|svg)$/.test(p)) { const d = readFileSync(p); writeFileSync(p + '.br', brotliCompressSync(d, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: d.length } })); writeFileSync(p + '.gz', gzipSync(d, { level: 9 })) } } }
pack(out)
console.log(version, 'hoplab.wasm', (statSync(join(app, 'hoplab.wasm.br')).size / 1e6).toFixed(1), 'MB')
