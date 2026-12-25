// Fixed Linux file-stream operations for the private Computer. The host, never
// the HTTP caller, supplies the workspace. Every child is opened relative to a
// pinned directory with no symlink traversal, including during concurrent edits.
export const WORKSPACE_EXPORT_PROGRAM = String.raw`
import { open, opendir } from 'node:fs/promises'
import { constants as C } from 'node:fs'
import { createHash } from 'node:crypto'
const limit = 480 * 1024
const flags = C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK
const dirFlags = flags | C.O_DIRECTORY
const fd = handle => '/proc/self/fd/' + handle.fd
const tag = st => createHash('sha256').update([st.dev, st.ino, st.size, st.ctimeNs, st.mtimeNs].join('-')).digest('hex')
const blocked = /(?:token|passw(?:or)?d|cookie|credential|secret|config|private[-_ ]?key|session|auth|login|sign[-_ ]?in|api[-_ ]?key|\.pem|\.key)/i
const reserved = /^(?:imported|node_modules|vendor|cache|system|keys?|downloads?[-_ ]?cache|agents\.md|con|prn|aux|nul|(?:com|lpt)[0-9])(?:\.|$)/i
const visible = part => Boolean(part && part.length <= 100 && !part.startsWith('.') &&
  !/[\/\\:\x00-\x1f\x7f<>|?*"\ufffd]/.test(part) && !/[. ]$/.test(part) &&
  !blocked.test(part) && !reserved.test(part))
const doc = name => /\.(?:csv|tsv|txt|md|pdf|docx|xlsx|pptx|odt|ods|odp|png|jpe?g|webp|gif)$/i.test(name)
const eligible = st => st.isFile() && st.nlink === 1n && st.size <= 24n * 1024n * 1024n

async function index(root) {
  const files = []
  let total = 0, scanned = 0, omitted = 0
  async function visit(handle, parent, depth) {
    const names = []
    for await (const item of await opendir(fd(handle))) {
      if (++scanned > 2000) throw Error()
      if (visible(item.name) && (item.isDirectory() || item.isFile())) names.push(item)
    }
    names.sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    for (const item of names) {
      const path = parent + item.name
      if (path.length > 480 || (item.isDirectory() && depth >= 6)) { omitted++; continue }
      if (!item.isDirectory() && !doc(item.name)) continue
      const child = await open(fd(handle) + '/' + item.name, item.isDirectory() ? dirFlags : flags)
      try {
        if (item.isDirectory()) {
          await visit(child,path+'/',depth+1)
          continue
        }
        const st = await child.stat({bigint:true})
        const size = Number(st.size)
        if (!eligible(st) || files.length >= 256 || total + size > 64 * 1024 * 1024) { omitted++; continue }
        files.push({path,size,tag:tag(st)})
        total += size
      } finally { await child.close() }
    }
  }
  await visit(root,'',0)
  return {files,omitted}
}

async function chunk(dir,parts,offset,expected) {
  const part = parts.shift()
  if (!visible(part)) throw Error()
  const child = await open(fd(dir)+'/'+part,parts.length ? dirFlags : flags)
  try {
    if (parts.length) return await chunk(child,parts,offset,expected)
    const st = await child.stat({bigint:true})
    if (!doc(part) || !eligible(st) || tag(st) !== expected || offset >= Number(st.size)) throw Error()
    const bytes = Buffer.alloc(Math.min(limit,Number(st.size)-offset))
    const read = await child.read(bytes,0,bytes.length,offset)
    if (read.bytesRead !== bytes.length || tag(await child.stat({bigint:true})) !== expected) throw Error()
    return {data:bytes.toString('base64')}
  } finally { await child.close() }
}

try {
  let json = ''
  process.stdin.setEncoding('utf8')
  for await (const part of process.stdin) {
    json += part
    if (json.length > 16384) throw Error()
  }
  const input = JSON.parse(json)
  if (process.platform !== 'linux' || !input.workspace.startsWith('/') || input.workspace === '/') throw Error()
  const root = await open(input.workspace,dirFlags)
  try {
    if (input.action === 'exportIndex') console.log(JSON.stringify(await index(root)))
    else if (input.action === 'exportChunk' && input.path.length <= 480 && input.path.split('/').length <= 7 &&
      Number.isSafeInteger(input.size) && input.size >= 0 && input.size % limit === 0) {
      console.log(JSON.stringify(await chunk(root,input.path.split('/'),input.size,input.sha256)))
    } else throw Error()
  } finally { await root.close() }
} catch { console.log('{}') }
`
