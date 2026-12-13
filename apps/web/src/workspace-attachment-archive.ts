import { Zip, ZipDeflate } from 'fflate'

const MAX_ARCHIVE_BYTES = 100 * 1024 * 1024

export const MAX_ARCHIVE_ENTRIES = 65_535
const INPUT_CHUNK_BYTES = 256 * 1024

export type AttachmentEntry = { file: File; relativePath: string }

export async function zipWorkspaceAttachments(entries: AttachmentEntry[], name: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  if (entries.length > MAX_ARCHIVE_ENTRIES) throw new Error('Too many files to put in one ZIP.')

  const chunks: BlobPart[] = []
  let bytes = 0
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    bytes += chunk.length
    if (bytes > MAX_ARCHIVE_BYTES) throw new Error('Attachment ZIP exceeds 100 MiB.')
    chunks.push(new Uint8Array(chunk))
  })
  const names = new Set<string>()

  try {
    for (const { file, relativePath } of entries) {
      signal?.throwIfAborted()
      if (file.size > 0xffff_ffff) throw new Error('A file is too large to put in one ZIP.')
      const base = relativePath
        .replace(/\\/g, '/')
        .split('/')
        .filter((part) => part && part !== '.' && part !== '..')
        .join('/') || 'file'
      const dot = base.lastIndexOf('.')
      const extension = dot > base.lastIndexOf('/') + 1 ? dot : base.length
      let entryName = base
      let copy = 2

      while (names.has(entryName)) {
        entryName = `${base.slice(0, extension)} (${copy})${base.slice(extension)}`
        copy++
      }
      names.add(entryName)

      const entry = new ZipDeflate(entryName, { level: 6 })

      zip.add(entry)
      for (let offset = 0; offset < file.size; offset += INPUT_CHUNK_BYTES) {
        signal?.throwIfAborted()
        const block = await file.slice(offset, offset + INPUT_CHUNK_BYTES).arrayBuffer()

        signal?.throwIfAborted()
        entry.push(new Uint8Array(block))
      }
      entry.push(new Uint8Array(), true)
    }
    signal?.throwIfAborted()
    zip.end()

    return new File(chunks, name, { type: 'application/zip' })
  } finally {
    zip.terminate()
  }
}
