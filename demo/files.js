// SPDX-License-Identifier: GPL-3.0-or-later
// A file system that exists only in memory, with the functions the Go runtime expects from Node.
const O = { O_WRONLY: 1, O_RDWR: 2, O_CREAT: 64, O_EXCL: 128, O_TRUNC: 512, O_APPEND: 1024, O_DIRECTORY: 65536 }
const root = { dir: new Map(), at: Date.now(), ino: 1 }, handles = new Map()
let next = 100, count = 1
const fail = code => Object.assign(new Error(code), { code })
const split = p => p.split('/').filter(x => x && x !== '.').reduce((a, x) => (x === '..' ? a.pop() : a.push(x), a), [])
const find = p => { let n = root; for (const x of split(p)) { if (!n.dir) throw fail('ENOTDIR'); n = n.dir.get(x); if (!n) throw fail('ENOENT') } return n }
const parent = p => { const a = split(p), name = a.pop(); return [find(a.join('/')), name] }
const node = o => ({ ...o, at: Date.now(), ino: ++count })
const stat = n => ({ dev: 1, ino: n.ino, mode: n.dir ? 0o40755 : 0o100644, nlink: 1, uid: 0, gid: 0, rdev: 0, size: n.dir ? 0 : n.size, blksize: 4096, blocks: 0,
  atimeMs: n.at, mtimeMs: n.at, ctimeMs: n.at, isDirectory: () => !!n.dir })
const room = (n, size) => { if (n.data.length < size) { const d = new Uint8Array(Math.max(size, n.data.length * 2, 256)); d.set(n.data.subarray(0, n.size)); n.data = d } }
const text = new TextDecoder(); let line = ''
const ops = {
  open(p, flags) {
    let n
    try { n = find(p); if (flags & O.O_CREAT && flags & O.O_EXCL) throw fail('EEXIST') } catch (e) {
      if (e.code !== 'ENOENT' || !(flags & O.O_CREAT)) throw e
      const [d, name] = parent(p); n = node({ data: new Uint8Array(0), size: 0 }); d.dir.set(name, n)
    }
    if (n.dir && flags & 3) throw fail('EISDIR')
    if (flags & O.O_TRUNC && !n.dir) { n.size = 0; n.at = Date.now() }
    handles.set(++next, { n, pos: 0, append: !!(flags & O.O_APPEND) })
    return next
  },
  close(fd) { handles.delete(fd) },
  read(fd, buf, offset, length, position) {
    const h = handles.get(fd); if (!h) throw fail('EBADF'); if (h.n.dir) throw fail('EISDIR')
    const at = position ?? h.pos, k = Math.max(0, Math.min(length, h.n.size - at))
    buf.set(h.n.data.subarray(at, at + k), offset); if (position == null) h.pos += k
    return k
  },
  write(fd, buf, offset, length, position) {
    if (fd < 3) { line += text.decode(buf.subarray(offset, offset + length)); const a = line.split('\n'); line = a.pop(); a.forEach(x => console.log(x)); return length }
    const h = handles.get(fd); if (!h) throw fail('EBADF')
    const at = position ?? (h.append ? h.n.size : h.pos)
    room(h.n, at + length); h.n.data.set(buf.subarray(offset, offset + length), at); h.n.size = Math.max(h.n.size, at + length); h.n.at = Date.now()
    if (position == null) h.pos = at + length
    return length
  },
  stat: p => stat(find(p)), lstat: p => stat(find(p)), fstat: fd => { const h = handles.get(fd); if (!h) throw fail('EBADF'); return stat(h.n) },
  mkdir(p) { const [d, name] = parent(p); if (!name || d.dir.has(name)) throw fail('EEXIST'); d.dir.set(name, node({ dir: new Map() })) },
  readdir(p) { const n = find(p); if (!n.dir) throw fail('ENOTDIR'); return [...n.dir.keys()] },
  rename(a, b) { const [d, x] = parent(a), n = find(a), [e, y] = parent(b); d.dir.delete(x); e.dir.set(y, n) },
  unlink(p) { const [d, x] = parent(p), n = find(p); if (n.dir) throw fail('EISDIR'); d.dir.delete(x) },
  rmdir(p) { const [d, x] = parent(p), n = find(p); if (!n.dir) throw fail('ENOTDIR'); if (n.dir.size) throw fail('ENOTEMPTY'); d.dir.delete(x) },
  ftruncate(fd, size) { const { n } = handles.get(fd); room(n, size); if (size > n.size) n.data.fill(0, n.size, size); n.size = size },
  truncate(p, size) { const n = find(p); room(n, size); if (size > n.size) n.data.fill(0, n.size, size); n.size = size },
  chmod() {}, fchmod() {}, chown() {}, fchown() {}, lchown() {}, fsync() {}, utimes(p, _, m) { find(p).at = m * 1000 },
  readlink() { throw fail('EINVAL') }, symlink() { throw fail('ENOSYS') }, link() { throw fail('ENOSYS') },
}
globalThis.fs = { constants: O, writeSync: (fd, b) => ops.write(fd, b, 0, b.length, null) }
for (const [name, f] of Object.entries(ops)) globalThis.fs[name] = (...a) => { const done = a.pop(); let r; try { r = f(...a) } catch (e) { return done(e) } done(null, r) }
for (const d of ['/tmp', '/home']) ops.mkdir(d)
globalThis.process = { getuid: () => 1, getgid: () => 1, geteuid: () => 1, getegid: () => 1, getgroups: () => [], pid: 1, ppid: 1, umask: () => 0o22, cwd: () => '/', chdir() {} }
