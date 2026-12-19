import { useContext, useEffect, useLayoutEffect, useState } from 'react'

import { ChatMediaContext, rememberBoundedId } from './chatMedia'

import type { ChatMedia } from './chatMedia'
import type { RefObject } from 'react'

const fallbackAnimatedIds = new Set<string>()

/**
 * Allows a mount animation to play at most once per conversation scope so
 * virtualized rows never blink or replay entrance motion when scrolled back into view.
 */
export function useAnimateOnce(id: string | undefined, eligible = true): boolean {
  const cache = useContext(ChatMediaContext)
  const [animate] = useState(() => {
    if (!eligible || !id) return false

    return cache ? !cache.hasAnimated(id) : !fallbackAnimatedIds.has(id)
  })

  useEffect(() => {
    if (!eligible || !id) return
    if (cache) cache.markAnimated(id)
    else rememberBoundedId(fallbackAnimatedIds, id, 512)
  }, [cache, id, eligible])

  return animate
}

export function usePreviewUrl(
  url: string,
  {
    enabled = true,
    poster = false,
    target,
  }: {
    enabled?: boolean
    poster?: boolean
    target?: RefObject<HTMLElement | null>
  } = {},
) {
  const cache = useContext(ChatMediaContext)
  const isWorkspaceBytes = url.startsWith('/_workspace/file-bytes/')
  const [source, setSource] = useState<{ url: string; src: string } | undefined>(() => {
    if (!enabled || !cache || !isWorkspaceBytes) return undefined
    const cachedSrc = cache.peekObjectUrl(url)

    return cachedSrc ? { url, src: cachedSrc } : undefined
  })

  useLayoutEffect(() => {
    if (!enabled || !cache || !isWorkspaceBytes) return
    let active = true
    let local: ReturnType<ChatMedia['acquire']> | undefined
    const apply = (blob?: Blob) => {
      if (!active) return
      if (blob) {
        local?.release()
        local = cache.acquire(url, blob)
      }
      const nextSrc = local?.src ?? url

      setSource((prev) =>
        prev?.url === url && prev.src === nextSrc ? prev : { url, src: nextSrc },
      )
    }
    let observer: IntersectionObserver | undefined
    let unsubscribePoster: (() => void) | undefined
    const start = () => {
      observer?.disconnect()
      if (!active) return
      const cached = cache.get(url)
      const request = poster || cached ? undefined : cache.load(url)

      if (request) void request.then(apply)
      else apply(cached)
    }

    if (poster) {
      unsubscribePoster = cache.subscribePoster(url, () => {
        const blob = cache.get(url)

        if (blob) apply(blob)
      })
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
      unsubscribePoster?.()
      active = false
      local?.release()
    }
  }, [url, enabled, cache, poster, isWorkspaceBytes, target])

  if (!enabled) return
  if (!cache || !isWorkspaceBytes) return poster ? undefined : url

  const resolved = source?.url === url ? source.src : cache.peekObjectUrl(url)

  return resolved && (!poster || resolved !== url) ? resolved : undefined
}
