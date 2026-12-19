import { createContext, useContext, useLayoutEffect, useState } from 'react'

import { api } from '../../../api'

import type { FileTransferGroup } from '../../../types'
import type { RefObject } from 'react'

type Scope = { teamId: string; groupId: string; channelId?: string }
type Entry = { blob: Blob; expires: number; src?: string; users: number }
type Group = { value: FileTransferGroup; until: number }

const MiB = 1024 * 1024
const key = ({ teamId, channelId, groupId }: Scope) => JSON.stringify([teamId, channelId, groupId])

// One mounted conversation owns these bytes. Never persist signed URLs or share
// them between tabs, accounts or channels. Keep the same object URL across remounts so the browser can reuse decoded images.
export class ChatMedia {
  private groups = new Map<string, Group>()
  private pending = new Map<string, Promise<FileTransferGroup>>()
  private files = new Map<string, { size: number; expires: number }>()
  private bytes = new Map<string, Entry>()
  private fetching = new Map<string, Promise<Blob | undefined>>()
  private total = 0
  private reserved = 0
  readonly seenImages = new Set<string>()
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
      for (const id of this.bytes.keys()) this.remove(id)
    }, 0)
  }

  peek(scope: Scope) {
    const hit = this.groups.get(key(scope))

    return hit && hit.until > Date.now() ? hit.value : undefined
  }

  resolve(scope: Scope, refresh = false) {
    const id = key(scope)
    const hit = this.peek(scope)

    if (!refresh && hit) return Promise.resolve(hit)
    const running = this.pending.get(id)

    if (running) return running
    const task = api
      .fileTransferResolve(scope)
      .then((group) => {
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

    if (!file || this.get(`${url}#poster`) || !video.videoWidth || !video.videoHeight) return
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
        if (blob) this.put(`${url}#poster`, blob, file.expires)
      },
      'image/jpeg',
      0.85,
    )
  }
}

export const ChatMediaContext = createContext<ChatMedia | null>(null)

export function usePreviewUrl(
  url: string,
  {
    enabled = true,
    poster = false,
    refresh = false,
    target,
  }: {
    enabled?: boolean
    poster?: boolean
    refresh?: boolean
    target?: RefObject<HTMLElement | null>
  } = {},
) {
  const cache = useContext(ChatMediaContext)
  const [source, setSource] = useState<{ url: string; src: string }>()

  useLayoutEffect(() => {
    if (!enabled || !cache || !url.startsWith('/_workspace/file-bytes/')) return
    let active = true
    let local: ReturnType<ChatMedia['acquire']> | undefined
    const apply = (blob?: Blob) => {
      if (!active) return
      if (blob) local = cache.acquire(url, blob)
      setSource({ url, src: local?.src ?? url })
    }
    let observer: IntersectionObserver | undefined
    const start = () => {
      observer?.disconnect()
      if (!active) return
      const cached = cache.get(url)
      const request = poster || cached ? undefined : cache.load(url)

      if (request) void request.then(apply)
      else apply(cached)
    }

    if (target?.current && typeof IntersectionObserver !== 'undefined' && !cache.get(url)) {
      observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) start()
        },
        { rootMargin: '800px' },
      )
      observer.observe(target.current)
    } else start()

    return () => {
      observer?.disconnect()
      active = false
      local?.release()
      setSource(undefined)
    }
  }, [url, enabled, cache, poster, refresh, target])
  if (!enabled) return
  if (!cache || !url.startsWith('/_workspace/file-bytes/')) return poster ? undefined : url

  return source?.url === url && (!poster || source.src !== url) ? source.src : undefined
}
