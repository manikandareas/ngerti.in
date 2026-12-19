import { parseAtlasError } from '../api/errors.ts'
import { api } from '../api.ts'
import { PDF_PREVIEW_BYTES_MAX } from '../components/agent/panel/transferDownloads.ts'
import { t } from '../i18n/index.ts'
import { runtimeFilePreview } from '../lib/runtimeFileLink.ts'

export type Source = {
  teamId: string
  sessionId: string
  messageId?: string
  historical?: boolean
  runtimeId: string
  label: string
  conversationTitle?: string
  /** The open file was read from this computer rather than the agent's workspace. */
  local?: boolean
}
type Directory = { entries: { name: string; kind: 'directory' | 'file' }[]; truncated: boolean }
type Transfer = Awaited<ReturnType<typeof api.atlasTransferRuntimeFile>>
type MediaKind = 'image' | 'video' | 'audio' | 'pdf'
export type Result = {
  source: Source | null
  directory: Directory | null
  preview: ReturnType<typeof runtimeFilePreview>
  loading: boolean
  /** Played or rendered from the transfer store; saved from there too. */
  media?: { kind: MediaKind; url: string; transfer: Transfer }
  /** Over the inline limit and not media: offered as a download instead. */
  tooLarge?: boolean
  /** Over the transfer store's limit as well: nothing to offer. */
  overLimit?: boolean
  error?: string
  errorCode?: string
}

export type InitialConversation = {
  runtimeId?: string | null
  runtimeLabel?: string | null
  title?: string | null
}
export type LoadedRecord = {
  key: string
  at: number
  ok: boolean
  refreshKey: number
  retry: number
  hasBlob: boolean
}
const FILES_STALE_MS = 30_000

export function isWarmFilesHit(
  prev: LoadedRecord | null,
  key: string,
  refreshKey: number,
  retry: number,
): boolean {
  return Boolean(
    prev &&
      prev.key === key &&
      prev.ok &&
      prev.refreshKey === refreshKey &&
      prev.retry === retry &&
      !prev.hasBlob &&
      Date.now() - prev.at < FILES_STALE_MS,
  )
}

export function loadedEntry(
  key: string,
  ok: boolean,
  refreshKey: number,
  retry: number,
  hasBlob = false,
): LoadedRecord {
  return { key, at: Date.now(), ok, refreshKey, retry, hasBlob }
}

const MEDIA: [MediaKind, RegExp][] = [
  ['image', /\.(png|jpe?g|gif|webp|bmp|svg)$/i],
  ['video', /\.(mp4|mov|m4v|webm)$/i],
  ['audio', /\.(mp3|m4a|aac|wav|ogg|oga|flac|opus)$/i],
  ['pdf', /\.pdf$/i],
]

export const mediaKind = (name: string) => MEDIA.find(([, pattern]) => pattern.test(name))?.[0]
export const tooLargeError = (error: unknown) => parseAtlasError(error).code === 'file_too_large'

// The inline read caps at 512 KiB, so media goes through the transfer store:
// the runtime uploads it once, and it plays (with seeking) from a presigned
// URL. A PDF is read whole by the main process, since the viewer needs its
// type and the store sends no CORS headers for a renderer fetch.
export async function transferMedia(
  target: Source,
  path: string,
  kind: MediaKind,
  linkedPath: string,
) {
  const transfer = await (
    !target.historical && path === linkedPath
      ? api.atlasTransferLinkedFile
      : api.atlasTransferRuntimeFile
  )(target.teamId, target.runtimeId, target.sessionId, path)

  if (kind !== 'pdf') return { kind, url: transfer.url, transfer }
  const { groupId, fileId } = transfer
  const bytes = await api.fileTransferReadOne({
    teamId: target.teamId,
    groupId,
    fileId,
    maxBytes: PDF_PREVIEW_BYTES_MAX,
  })

  if (!bytes) throw new Error(t('Preview unavailable'))

  return {
    kind,
    url: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })),
    transfer,
  }
}

// The file a chat link named may be on this computer or the agent's, and the
// pane says which: a local copy can differ from the agent's. Anything browsed
// from there on is the agent's workspace.
export async function readFile(target: Source, path: string, linkedPath: string) {
  const args = [target.teamId, target.runtimeId, target.sessionId, path] as const

  if (target.historical || path !== linkedPath)
    return { file: await api.atlasReadRuntimeFile(...args), shown: target }
  const file = await api.atlasReadLinkedFile(...args)

  return {
    file,
    shown:
      file.origin === 'this-computer'
        ? { ...target, label: t('This computer'), local: true }
        : target,
  }
}
