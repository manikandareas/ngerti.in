import { posix } from 'node:path'

import { Zip, ZipPassThrough } from 'fflate'

import { guardDownload } from './cloud-links'
import { checkStoredItem, loadGroup } from './service-shared'
import type {TransferScope} from './service-shared';

import { AppError } from '@/lib/errors'
import { getStorageProvider } from '@/lib/storage'
import { contentDisposition } from '@/lib/storage/s3-provider'
import { fileTransferItems } from '@/models'

function zipComponent(part: string): string {
  const safe = part.replace(/[\p{Cc}:*?"<>|]/gu, '_')
  let end = safe.length

  while (end > 0 && (safe[end - 1] === ' ' || safe[end - 1] === '.')) end--

  return safe.slice(0, end)
}

export async function downloadZip(scope: TransferScope, groupId: string, request: Request) {
  const group = await loadGroup(scope, groupId)
  const files = await fileTransferItems().find({ groupId: group._id, status: 'ready' }).toArray()

  if (files.length === 0) throw new AppError(404, 'file_not_found', 'No downloadable files found')

  const provider = getStorageProvider(scope.teamId.toHexString())

  for (const file of files) checkStoredItem(group, file, provider)
  const body = new TransformStream<Uint8Array, Uint8Array>()
  const writer = body.writable.getWriter()
  const abort = new AbortController()
  const signal = AbortSignal.any([abort.signal, request.signal, AbortSignal.timeout(180_000)])

  void writer.closed.catch(() => abort.abort())

  async function writeArchive() {
    const output: Uint8Array[] = []
    const entries = new Set<string>()
    const zip = new Zip((error, bytes) => {
      if (error) throw error
      output.push(bytes)
    })

    async function flush() {
      for (const chunk of output) await writer.write(chunk)
      output.length = 0
    }
    try {
      for (const file of files) {
        const path =
          (file.relPath || file.fileName)
            .replace(/\\/g, '/')
            .replace(/^[a-z]:/i, '')
            .split('/')
            .map(zipComponent)
            .filter(Boolean)
            .join('/') || 'file'
        const ext = posix.extname(path)
        const stem = path.slice(0, path.length - ext.length)
        let name = path
        let n = 1

        while (entries.has(name.toLowerCase())) {
          name = `${stem} (${n})${ext}`
          n++
        }
        entries.add(name.toLowerCase())

        signal.throwIfAborted()
        const object = await provider.openDownload(
          { bucket: file.bucket, region: file.region, key: file.objectKey },
          undefined,
          signal,
        )
        const entry = new ZipPassThrough(name)

        zip.add(entry)
        const reader = object.body.getReader()
        let written = 0

        try {
          for (;;) {
            const { value, done } = await reader.read()

            if (done) break
            written += value.byteLength
            if (written > file.declaredSize)
              throw new Error('Transfer entry exceeded its admitted size')
            entry.push(value)
            await flush()
          }
        } finally {
          await reader.cancel().catch(() => undefined)
        }
        if (written !== file.declaredSize) throw new Error('Transfer entry was incomplete')
        entry.push(new Uint8Array(), true)
        await flush()
      }
      zip.end()
      await flush()
      await writer.close()
    } catch (error) {
      zip.terminate()
      await writer.abort(error).catch(() => undefined)
    }
  }
  void writeArchive()

  return new Response(guardDownload(body.readable, scope, group), {
    headers: {
      'cache-control': 'no-store, no-transform',
      'content-type': 'application/zip',
      'content-disposition': contentDisposition(`${group.label || 'files'}.zip`),
      'content-security-policy': "sandbox; default-src 'none'",
      'x-content-type-options': 'nosniff',
    },
  })
}
