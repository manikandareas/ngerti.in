import { useContext, useLayoutEffect, useRef, useState } from 'react'

import { ChatMediaContext, usePreviewUrl } from './chatMedia'

import type { ChatImage } from './paragraphImages'

function Thumbnail({
  image,
  active,
  select,
}: {
  image: ChatImage
  active: boolean
  select: () => void
}) {
  const cache = useContext(ChatMediaContext)
  const button = useRef<HTMLButtonElement>(null)
  const src = usePreviewUrl(image.url, { target: button })
  const hasCachedBytes = Boolean(
    src &&
      cache?.seenImages.has(image.url) &&
      (cache.peekObjectUrl(image.url) || !image.url.startsWith('/_workspace/file-bytes/')),
  )
  const [loadedUrl, setLoadedUrl] = useState<string | null>(() =>
    hasCachedBytes ? image.url : null,
  )
  const isReady = Boolean(src) && (hasCachedBytes || loadedUrl === image.url)

  return (
    <button
      ref={button}
      type="button"
      aria-pressed={active}
      aria-label={image.fileName}
      tabIndex={active ? 0 : -1}
      onClick={select}
      className="relative min-h-0 min-w-0 overflow-hidden rounded-lg bg-surface-sunken focus-visible:outline-line-focus"
    >
      {!isReady && <span aria-hidden="true" className="chat-image-wave" />}
      {src && (
        <img
          src={src}
          alt=""
          decoding={hasCachedBytes ? 'sync' : 'async'}
          referrerPolicy="no-referrer"
          data-ready={hasCachedBytes ? 'cached' : isReady ? 'true' : undefined}
          onLoad={() => {
            if (cache) {
              if (cache.seenImages.size >= 256)
                cache.seenImages.delete(cache.seenImages.values().next().value ?? '')
              cache.seenImages.add(image.url)
            }
            setLoadedUrl(image.url)
          }}
          className="chat-image-preview absolute inset-0 size-full object-cover"
        />
      )}
    </button>
  )
}

export function GalleryThumbnails({
  id,
  images,
  active,
  select,
}: {
  id: string
  images: ChatImage[]
  active: number
  select: (index: number) => void
}) {
  const cache = useContext(ChatMediaContext)
  const strip = useRef<HTMLSpanElement>(null)
  const previous = useRef<number | null>(null)

  useLayoutEffect(() => {
    const el = strip.current

    if (!el) return
    const saved = cache?.galleries.get(id)

    const reveal = () => {
      // Keep the transcript still when navigating with the keyboard or lightbox.
      const box = el.getBoundingClientRect()
      const item = el.children[active].getBoundingClientRect()

      el.scrollTop += Math.min(0, item.top - box.top) + Math.max(0, item.bottom - box.bottom)
      el.scrollLeft += Math.min(0, item.left - box.left) + Math.max(0, item.right - box.right)
    }

    if (previous.current === null && saved) {
      el.scrollTop = saved.top
      el.scrollLeft = saved.left
    } else reveal()
    previous.current = active
    let width = el.clientWidth
    const resize = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      reveal()
    })

    resize.observe(el)
    if (!cache) return () => resize.disconnect()
    const state = { selected: active, top: el.scrollTop, left: el.scrollLeft }

    cache.galleries.delete(id)
    cache.galleries.set(id, state)
    if (cache.galleries.size > 128)
      cache.galleries.delete(cache.galleries.keys().next().value ?? '')
    const remember = () => {
      state.top = el.scrollTop
      state.left = el.scrollLeft
    }

    el.addEventListener('scroll', remember, { passive: true })

    return () => {
      resize.disconnect()
      el.removeEventListener('scroll', remember)
    }
  }, [active, cache, id])

  return (
    <span
      ref={strip}
      className="chat-gallery-strip"
      onKeyDown={(event) => {
        const delta = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]

        if (!delta) return
        event.preventDefault()
        event.stopPropagation()
        const next = Math.max(0, Math.min(images.length - 1, active + delta))

        select(next)
        const target = event.currentTarget.children[next]

        if (target instanceof HTMLButtonElement) target.focus({ preventScroll: true })
      }}
    >
      {images.map((image, i) => (
        <Thumbnail
          key={String(i) + image.url}
          image={image}
          active={i === active}
          select={() => select(i)}
        />
      ))}
    </span>
  )
}
