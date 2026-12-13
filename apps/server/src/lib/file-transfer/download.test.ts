import { expect, test } from 'bun:test'
import { unzipSync } from 'fflate'
import { ObjectId } from 'mongodb'

import { downloadFile } from './download'
import { downloadZip } from './download-zip'

import { useModels } from '@/lib/test/doubles/models'
import { useStorage } from '@/lib/test/doubles/storage'

const teamId = new ObjectId()
const groupId = new ObjectId()
const fileId = new ObjectId()
let reads = 0
let fileName = 'clip.mp4'

useModels({
  fileTransferGroups: () => ({
    findOne: async (query: { _id: ObjectId; teamId: ObjectId }) =>
      query._id.equals(groupId) && query.teamId.equals(teamId)
        ? { _id: groupId, expiresAt: new Date(Date.now() + 60_000) }
        : null,
  }),
  fileTransferItems: () => ({
    findOne: async (query: { _id: ObjectId; groupId: ObjectId; status: string }) =>
      query._id.equals(fileId) && query.groupId.equals(groupId) && query.status === 'ready'
        ? { fileName, bucket: 'test', region: 'local', objectKey: 'object', actualSize: 20 }
        : null,
    find: ({ groupId: target, status }: { groupId: ObjectId; status: string }) => ({
      toArray: async () =>
        target.equals(groupId) && status === 'ready'
          ? [
              {
                fileName: 'notes.txt',
                relPath: 'C:\\..\\folder\\notes.txt',
                objectKey: 'first',
                declaredSize: 2,
              },
              {
                fileName: 'notes.txt',
                relPath: '/folder/notes.txt',
                objectKey: 'second',
                declaredSize: 2,
              },
            ]
          : [],
    }),
  }),
})
useStorage({
  getStorageProvider: () => ({
    openDownload: async (ref: { key: string }, range?: string) => {
      reads++
      if (range === 'bytes=20-')
        throw Object.assign(new Error('InvalidRange'), { $metadata: { httpStatusCode: 416 } })
      const bytes = ref.key === 'second' ? Uint8Array.of(26, 27) : Uint8Array.of(24, 25)

      return {
        body: new Response(bytes).body,
        size: bytes.length,
        contentRange: range === 'bytes=3-4' ? 'bytes 3-4/20' : undefined,
      }
    },
  }),
})

function request(file = fileId, range?: string) {
  return new Request(`http://test/download?fileId=${file.toHexString()}&mode=preview`, {
    headers: range ? { range } : undefined,
  })
}

test('ready files are scoped, stream ranges and serve HTML as an attachment', async () => {
  const scope = { teamId, userId: 'owner' }

  await expect(
    downloadFile({ ...scope, teamId: new ObjectId() }, groupId.toHexString(), request()),
  ).rejects.toThrow('File transfer not found')
  await expect(downloadFile(scope, groupId.toHexString(), request(new ObjectId()))).rejects.toThrow(
    'Downloadable file not found',
  )
  const multipart = await downloadFile(
    scope,
    groupId.toHexString(),
    request(fileId, 'bytes=0-1,3-4'),
  )

  expect(multipart.status).toBe(416)
  expect(reads).toBe(0)

  const unsatisfiable = await downloadFile(
    scope,
    groupId.toHexString(),
    request(fileId, 'bytes=20-'),
  )

  expect(unsatisfiable.status).toBe(416)
  expect(unsatisfiable.headers.get('content-range')).toBe('bytes */20')
  const media = await downloadFile(scope, groupId.toHexString(), request(fileId, 'bytes=3-4'))

  expect(media.status).toBe(206)
  expect(media.headers.get('content-range')).toBe('bytes 3-4/20')
  expect(media.headers.get('content-type')).toBe('video/mp4')
  expect(media.headers.get('content-disposition')).toBeNull()
  expect([...new Uint8Array(await media.arrayBuffer())]).toEqual([24, 25])
  const openHtml = new Request(`http://test/download?fileId=${fileId.toHexString()}&mode=html`)

  await expect(downloadFile(scope, groupId.toHexString(), openHtml)).rejects.toThrow(
    'Only HTML files',
  )

  fileName = 'preview.html'
  const html = await downloadFile(scope, groupId.toHexString(), request())

  expect(html.headers.get('content-type')).toBe('application/octet-stream')
  expect(html.headers.get('content-disposition')).toStartWith('attachment; filename="preview.html"')
  expect(html.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'")
  await html.body?.cancel()
  const document = await downloadFile(scope, groupId.toHexString(), openHtml)

  expect(document.headers.get('content-type')).toBe('text/html; charset=utf-8')
  expect(document.headers.get('content-disposition')).toBeNull()
  expect(document.headers.get('content-security-policy')).toStartWith(
    "sandbox allow-scripts; default-src 'none'",
  )
  expect(document.headers.get('cross-origin-opener-policy')).toBe('same-origin')
  await document.body?.cancel()
})

test('ZIP uses one object at a time and preserves bytes with safe unique names', async () => {
  const before = reads
  const response = await downloadZip({ teamId, userId: 'owner' }, groupId.toHexString(), request())

  expect(response.headers.get('content-type')).toBe('application/zip')
  expect(response.headers.get('content-disposition')).toContain('attachment; filename="files.zip"')
  expect(reads - before).toBe(1)
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()))

  expect(reads - before).toBe(2)
  expect(files).toEqual({
    'folder/notes.txt': Uint8Array.of(24, 25),
    'folder/notes (1).txt': Uint8Array.of(26, 27),
  })
})
