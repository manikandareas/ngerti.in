import { createContext } from 'react'

import { api } from '../../../api'
import { parseAtlasError } from '../../../api/errors.ts'

import type { FileTransferGroup } from '../../../types'

type Scope = { teamId: string; groupId: string; channelId?: string }
type Entry = { blob: Blob; expires: number; src?: string; users: number }
type Group = { value: FileTransferGroup; until: number }
type Failure = { kind: TransferFailure; reason: Error; until: number }

/** `gone` never comes back; `error` may load on a retry. */
export type TransferFailure = 'gone' | 'error'

const MiB = 1024 * 1024
const RETRY_AFTER_MS = 30_000
/** Past its lifetime a group is refused, then deleted: no retry brings it back. */
const GONE = new Set(['transfer_expired', 'transfer_not_found'])

export const transferFailure = (reason: unknown): TransferFailure =>
  GONE.has(parseAtlasError(reason).code ?? '') ? 'gone' : 'error'

const key = ({ teamId, channelId, groupId }: Scope) => JSON.stringify([teamId, channelId, groupId])

export function rememberBoundedId(set: Set<string>, id: string, limit: number) {
  if (set.has(id)) return
  if (set.size >= limit) {
    const oldest = set.values().next().value

    if (oldest !== undefined) set.delete(oldest)
  }
  set.add(id)
}

// One mounted conversation owns these bytes. Never persist signed URLs or share
// them between tabs, accounts or channels. Keep the same object URL across remounts so the browser can reuse decoded images.
export class ChatMedia {
  private groups = new Map<string, Group>()
  private failures = new Map<string, Failure>()
  private pending = new Map<string, Promise<FileTransferGroup>>()
  private files = new Map<string, { size: number; expires: number }>()
  private bytes = new Map<string, Entry>()
  private fetching = new Map<string, Promise<Blob | undefined>>()
  private posterListeners = new Map<string, Set<() => void>>()
  private total = 0
  private reserved = 0
  readonly seenImages = new Set<string>()
  readonly animatedIds = new Set<string>()
  readonly rowHeights = new Map<string, number>()
  readonly galleries = new Map<string, { selected: number; top: number; left: number }>()
  readonly ratios = new Map<string, number>()
  readonly controller = new AbortController()

  private disposal?: ReturnType<typeof setTimeout>
  attach() {
    clearTimeout(this.disposal)
  }
  detach() {
    this.disposal = setTimeout(() => {
      this.controller.abort()
      this.posterListeners.clear()
      for (const id of this.bytes.keys()) this.remove(id)
    }, 0)
  }

  rememberRowHeight(rowKey: string, height: number) {
    if (!Number.isFinite(height) || height <= 0) return
    this.rowHeights.delete(rowKey)
    this.rowHeights.set(rowKey, height)
    if (this.rowHeights.size > 512) {
      const oldest = this.rowHeights.keys().next().value

      if (oldest !== undefined) this.rowHeights.delete(oldest)
    }
  }

  hasAnimated(id: string): boolean {
    return this.animatedIds.has(id)
  }

  markAnimated(id: string) {
    rememberBoundedId(this.animatedIds, id, 512)
  }

  subscribePoster(posterUrl: string, listener: () => void) {
    let listeners = this.posterListeners.get(posterUrl)

    if (!listeners) {
      listeners = new Set()
      this.posterListeners.set(posterUrl, listeners)
    }
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) this.posterListeners.delete(posterUrl)
    }
  }

  peek(scope: Scope) {
    const hit = this.groups.get(key(scope))

    return hit && hit.until > Date.now() ? hit.value : undefined
  }

  /** A virtual row remounts often: it must draw a known failure at once, not ask again. */
  peekFailure(scope: Scope) {
    const failure = this.failures.get(key(scope))

    return failure && failure.until > Date.now() ? failure : undefined
  }

  resolve(scope: Scope, refresh = false) {
    const id = key(scope)
    const hit = this.peek(scope)

    if (!refresh && hit) return Promise.resolve(hit)
    const failed = this.peekFailure(scope)

    if (!refresh && failed) return Promise.reject(failed.reason)
    const running = this.pending.get(id)

    if (running) return running
    const task = api
      .fileTransferResolve(scope)
      .then((group) => {
        this.failures.delete(id)
        const expires = Date.parse(group.expiresAt)

        if (expires > Date.now() && group.files.every((f) => f.status !== 'pending')) {
          if (this.groups.size >= 128) this.groups.delete(this.groups.keys().next().value ?? '')
          this.groups.set(id, { value: group, until: Math.min(expires, Date.now() + 300_000) })
          for (const f of group.files) {
            if (!f.downloadUrl?.startsWith('/_workspace/file-bytes/') || !f.size) continue
            if (this.files.size >= 512) this.files.delete(this.files.keys().next().value ?? '')
            this.files.set(f.downloadUrl, { size: f.size, expires })
          }
        }

        return group
      })
      .catch((reason: unknown) => {
        const kind = transferFailure(reason)

        if (this.failures.size >= 128) this.failures.delete(this.failures.keys().next().value ?? '')
        this.failures.set(id, {
          kind,
          reason: reason as Error,
          until: kind === 'gone' ? Infinity : Date.now() + RETRY_AFTER_MS,
        })
        throw reason
      })
      .finally(() => this.pending.delete(id))

    this.pending.set(id, task)

    return task
  }

  get(url: string) {
    const entry = this.bytes.get(url)

    if (!entry || entry.expires <= Date.now()) return

    this.bytes.delete(url)
    this.bytes.set(url, entry)

    return entry.blob
  }

  /** Synchronously return an already-allocated object URL for cached bytes so remounts paint on frame 1. */
  peekObjectUrl(url: string): string | undefined {
    const entry = this.bytes.get(url)

    if (!entry || entry.expires <= Date.now()) return undefined
    entry.src ??= URL.createObjectURL(entry.blob)

    return entry.src
  }

  private remove(url: string) {
    const entry = this.bytes.get(url)

    if (!entry) return
    this.bytes.delete(url)
    this.total -= entry.blob.size
    if (entry.src && !entry.users) URL.revokeObjectURL(entry.src)
  }

  acquire(url: string, blob: Blob) {
    const entry = this.bytes.get(url)

    if (entry?.blob !== blob) {
      const src = URL.createObjectURL(blob)

      return { src, release: () => URL.revokeObjectURL(src) }
    }
    entry.src ??= URL.createObjectURL(blob)
    const src = entry.src

    entry.users++

    return {
      src,
      release: () => {
        entry.users--
        if (!entry.users && this.bytes.get(url) !== entry) URL.revokeObjectURL(src)
      },
    }
  }

  private put(url: string, blob: Blob, expires: number) {
    if (this.controller.signal.aborted || blob.size > 16 * MiB) return
    this.remove(url)
    this.bytes.set(url, { blob, expires, users: 0 })
    this.total += blob.size
    for (const id of this.bytes.keys()) {
      if (this.total <= 64 * MiB && this.bytes.size <= 128) break
      this.remove(id)
    }
  }

  load(url: string) {
    const task = this.fetching.get(url)

    if (task) return task
    const file = this.files.get(url)

    // Keep native range requests for large videos. Don't start a second
    // full download when the memory budget is already in use.
    if (
      !file ||
      file.expires <= Date.now() ||
      file.size > 16 * MiB ||
      this.reserved + file.size > 32 * MiB
    )
      return
    this.reserved += file.size
    const request = fetch(url, { signal: this.controller.signal, redirect: 'error' })
      .then(async (response) => {
        if (!response.ok || Number(response.headers.get('content-length')) !== file.size) {
          await response.body?.cancel()

          return
        }
        const blob = await response.blob()

        if (blob.size !== file.size) return
        this.put(url, blob, file.expires)

        return blob
      })
      .catch((): undefined => undefined)
      .finally(() => {
        this.reserved -= file.size
        this.fetching.delete(url)
      })

    this.fetching.set(url, request)

    return request
  }

  rememberFrame(url: string, video: HTMLVideoElement) {
    const file = this.files.get(url)
    const posterUrl = `${url}#poster`

    if (!file || this.get(posterUrl) || !video.videoWidth || !video.videoHeight) return
    const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')

    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    const context = canvas.getContext('2d')

    if (!context) return
    if (video.readyState < 2) return
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(
      (blob) => {
        if (!blob) return
        this.put(posterUrl, blob, file.expires)
        const listeners = this.posterListeners.get(posterUrl)

        if (listeners) for (const listener of listeners) listener()
      },
      'image/jpeg',
      0.85,
    )
  }
}

export const ChatMediaContext = createContext<ChatMedia | null>(null)

export { useAnimateOnce, usePreviewUrl } from './useChatMedia'
