import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { writeDownload } from './download-stream.ts'
import type { FilePolicy } from './bridge-files.ts'

type Inspect = <T>(expression: string, awaitPromise: boolean) => Promise<T>
const limit = 100 * 1024 * 1024
const extensions = new Map([
  ['text/plain', 'txt'],
  ['application/pdf', 'pdf'],
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
  ['application/zip', 'zip'],
])

// In the tab's isolated world, read a public, same-origin link only once.
// The page supplies neither a disk path nor the name of the output file.
// No browser cookies, cross-origin redirects or host-side requests.
export async function downloadLink(
  inspect: Inspect,
  check: () => void,
  selector: string,
  files: FilePolicy,
  cancelled: AbortSignal,
) {
  if (!selector || selector.length > 512) throw new Error('Select one download link.')
  const signal = AbortSignal.any([cancelled, AbortSignal.timeout(30000)])
  const slot = `globalThis[${JSON.stringify(randomUUID())}]`
  const cancel = () => {
    void inspect(
      `(() => {
      const state=${slot}
      delete ${slot}
      state?.controller.abort()
      state?.reader?.cancel().catch(() => {})
    })()`,
      false,
    ).catch(() => {})
  }
  const guard = () => {
    signal.throwIfAborted()
    check()
  }
  guard()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const meta = await inspect<{ size: number; type: string } | null>(
      `(async () => {
      const matches=document.querySelectorAll(${JSON.stringify(selector)})
      const link=matches[0]
      if (matches.length!==1 || !link.matches('a[href]') || !link.getClientRects().length) return null
      const url=new URL(link.href)
      if (!['http:','https:'].includes(url.protocol) || url.origin!==location.origin ||
          url.username || url.password) return null
      const state=${slot}={controller:new AbortController()}
      const response=await fetch(url, {
        mode:'same-origin', redirect:'error', credentials:'omit', cache:'no-store',
        referrerPolicy:'no-referrer',
        signal: AbortSignal.any([state.controller.signal,AbortSignal.timeout(25000)])
      })
      const size=Number(response.headers.get('content-length'))
      if (response.status!==200 || !response.body || !Number.isSafeInteger(size) ||
          size<1 || size>${String(limit)} || response.headers.has('content-encoding')) return null
      state.reader=response.body.getReader()
      return {size,type:(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()}
    })()`,
      true,
    )
    guard()
    if (!meta || !Number.isSafeInteger(meta.size) || meta.size <= 0 || meta.size > limit)
      throw new Error('Select a public file with a known size up to 100 MiB on this site.')
    const name = `browser-${randomUUID()}.${extensions.get(meta.type) ?? 'bin'}`
    const path = join(homedir(), 'Downloads', 'Ngertiin', name)
    const grant = await files.authorize(path, 'Save', false, signal, meta.size)

    guard()
    if (grant.replace || grant.path !== path) throw new Error('A fresh download path is required.')
    let remaining = meta.size
    const body = new ReadableStream<Uint8Array>({
      async pull(out) {
        guard()
        const chunk = await inspect<string | null>(
          `(async()=>{
          const {done,value}=await ${slot}.reader.read()
          if (done) return null
          const reader=new FileReader()
          return new Promise((resolve,reject)=>{
            reader.onerror=()=>reject(reader.error)
            reader.onload=()=>resolve(reader.result.split(',')[1])
            reader.readAsDataURL(new Blob([value]))
          })
        })()`,
          true,
        )

        guard()
        if (chunk === null) {
          if (remaining) throw new Error('Incomplete download.')
          out.close()
          return
        }
        const bytes = Buffer.from(chunk, 'base64')

        remaining -= bytes.length
        if (remaining < 0) throw new Error('Unexpected file size.')
        out.enqueue(bytes)
      },
    })

    if (grant.save) await grant.save(body)
    else
      await writeDownload(body, path, meta.size, signal, false, async () => {
        guard()
        await grant.validate()
      })
    return { path: `~/Downloads/Ngertiin/${name}`, size: meta.size }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
  }
}
