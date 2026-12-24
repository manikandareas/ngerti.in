import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { getStorageProvider } from '@/lib/storage'
import { contentDisposition } from '@/lib/storage/s3-provider'
import { fileTransferItems } from '@/models'

import { guardDownload } from './cloud-links'
import { checkStoredItem, loadGroup } from './service-shared'
import type {TransferScope} from './service-shared';

const mediaTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  flac: 'audio/flac',
  opus: 'audio/ogg',
}
const previewTypes = new Set(Object.values(mediaTypes))
const htmlPolicy =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

export async function downloadFile(scope: TransferScope, groupId: string, request: Request) {
  const url = new URL(request.url)
  const id = parseObjectId(url.searchParams.get('fileId') ?? '', 'fileId')
  const group = await loadGroup(scope, groupId)
  const file = await fileTransferItems().findOne({ _id: id, groupId: group._id, status: 'ready' })

  if (!file) throw new AppError(404, 'file_not_found', 'Downloadable file not found')

  const headers = new Headers({
    'accept-ranges': 'bytes',
    'cache-control': 'no-store, no-transform',
    'content-security-policy': "sandbox; default-src 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  })
  const extension = /\.([a-z0-9]+)$/i.exec(file.fileName)?.[1]?.toLowerCase() ?? ''
  const mode = url.searchParams.get('mode')

  if (mode === 'html') {
    if (extension !== 'html' && extension !== 'htm')
      throw new AppError(415, 'invalid_html_file', 'Only HTML files can open in the browser')
    headers.delete('accept-ranges')
    headers.set('content-type', 'text/html; charset=utf-8')
    headers.set('content-security-policy', htmlPolicy)
    headers.set('cross-origin-opener-policy', 'same-origin')
  } else {
    const declaredType = file.contentType?.split(';', 1)[0]?.trim().toLowerCase() ?? ''
    const media =
      mode === 'preview'
        ? ((previewTypes.has(declaredType) ? declaredType : undefined) ??
          (Object.hasOwn(mediaTypes, extension) ? mediaTypes[extension] : undefined))
        : undefined

    headers.set('content-type', media ?? 'application/octet-stream')
    if (!media) headers.set('content-disposition', contentDisposition(file.fileName))
  }

  const range = mode === 'html' ? undefined : (request.headers.get('range') ?? undefined)
  const invalidRange = () => {
    headers.delete('content-disposition')
    headers.set('content-range', `bytes */${file.actualSize ?? file.declaredSize}`)

    return new Response(null, { status: 416, headers })
  }

  if (range && !/^bytes=(?:\d{1,15}-\d{0,15}|-\d{1,15})$/.test(range)) return invalidRange()
  const provider = getStorageProvider(scope.teamId.toHexString())

  checkStoredItem(group, file, provider)

  try {
    const object = await provider.openDownload(
      { bucket: file.bucket, region: file.region, key: file.objectKey },
      range,
      AbortSignal.any([request.signal, AbortSignal.timeout(180_000)]),
    )

    if (object.contentRange) headers.set('content-range', object.contentRange)
    if (object.size !== undefined) headers.set('content-length', String(object.size))

    return new Response(guardDownload(object.body, scope, group), { status: object.contentRange ? 206 : 200, headers })
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata
      ?.httpStatusCode

    if (status === 416) return invalidRange()
    if (status === 404) throw new AppError(404, 'file_not_found', 'Downloadable file not found')
    throw new AppError(502, 'file_download_failed', 'File storage could not open this download')
  }
}
