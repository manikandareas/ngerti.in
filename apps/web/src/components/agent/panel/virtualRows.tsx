import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { ChatLightboxProvider } from './chatLightbox'
import { ChatMedia, ChatMediaContext } from './chatMedia'
import { ChatRowContext } from './rowDisclosure'

import type { RowRequest } from './virtualRowNavigation'
import type { ReactNode, RefObject } from 'react'

export type VirtualRow = {
  key: string
  node?: ReactNode
  /** Lazy row factory so off-screen virtual rows skip JSX allocation on parent renders. */
  render?: () => ReactNode
  /** Per-row height estimate used before the first measurement. */
  estimate?: number
  anchors?: readonly string[]
}

const VIRTUALIZE_THRESHOLD = 24

function renderRowContent(row: VirtualRow): ReactNode {
  return row.render ? row.render() : row.node
}

export function VirtualRows(props: Parameters<typeof Rows>[0]) {
  const cache = useMemo(() => new ChatMedia(), [props.scope])

  useLayoutEffect(() => {
    cache.attach()

    return () => cache.detach()
  }, [cache])

  return (
    <ChatMediaContext value={cache}>
      <ChatLightboxProvider>
        <Rows key={props.scope} cache={cache} {...props} />
      </ChatLightboxProvider>
    </ChatMediaContext>
  )
}

function Rows({
  rows,
  scrollRef,
  gap,
  estimate = 180,
  full = false,
  scope = '',
  cache,
}: {
  rows: readonly VirtualRow[]
  scrollRef?: RefObject<HTMLDivElement | null>
  gap: number
  estimate?: number
  full?: boolean
  scope?: string
  cache?: ChatMedia
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const [margin, setMargin] = useState(0)
  const [finding, setFinding] = useState(false)
  const [focused, setFocused] = useState<string | null>(null)
  const canVirtualize = Boolean(scrollRef && rows.length > VIRTUALIZE_THRESHOLD)
  const enabled = canVirtualize && !full && !finding
  const keyToIndex = useMemo(() => {
    const map = new Map<string, number>()

    for (let i = 0; i < rows.length; i += 1) map.set(rows[i].key, i)

    return map
  }, [rows])
  const measureElement = useCallback(
    (element: Element, entry: ResizeObserverEntry | undefined) => {
      const raw = entry?.borderBoxSize?.[0]?.blockSize ?? element.getBoundingClientRect().height
      const height = Math.round(raw)
      const indexAttr = element.getAttribute('data-index')

      if (cache && indexAttr !== null) {
        const row = rows[Number(indexAttr)]

        if (row && height > 0) cache.rememberRowHeight(row.key, height)
      }

      return height
    },
    [cache, rows],
  )
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef?.current ?? null,
    getItemKey: (index) => rows[index].key,
    estimateSize: (index) => {
      const row = rows[index]

      return (row && cache?.rowHeights.get(row.key)) ?? row?.estimate ?? estimate
    },
    measureElement,
    enabled,
    gap,
    overscan: 4,
    scrollMargin: margin,
    rangeExtractor: (range) => {
      const indices = defaultRangeExtractor(range)
      const pinned = focused ? (keyToIndex.get(focused) ?? -1) : -1

      return pinned >= 0 && !indices.includes(pinned)
        ? [...indices, pinned].sort((a, b) => a - b)
        : indices
    },
  })

  useLayoutEffect(() => {
    // Older rows mount with an estimate while scrolling up. Preserve the visible
    // row when those estimates resolve, but let a visible row grow in place.
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) =>
      item.end <= (instance.scrollOffset ?? 0)
  }, [virtualizer])

  useLayoutEffect(() => {
    const list = listRef.current
    const scroller = scrollRef?.current

    if (!enabled || !list || !scroller) return
    const measure = () => {
      const offset = Math.round(
        list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop,
      )

      setMargin((previous) => (Math.abs(previous - offset) < 1 ? previous : offset))
    }

    measure()
    const observer = new ResizeObserver(measure)

    observer.observe(scroller)
    // The header can change as earlier history is requested.
    if (list.parentElement) observer.observe(list.parentElement)

    return () => observer.disconnect()
  }, [enabled, scrollRef])
  useLayoutEffect(() => {
    const list = listRef.current

    if (!enabled || !list) return
    const reveal = (event: Event) => {
      const { id, align } = (event as CustomEvent<RowRequest>).detail
      const index = rows.findIndex((row) => row.key === id || row.anchors?.includes(id))

      if (index < 0) return
      event.preventDefault()
      virtualizer.scrollToIndex(index, { align })
    }

    list.addEventListener('ngertiin:reveal-chat-row', reveal)

    return () => list.removeEventListener('ngertiin:reveal-chat-row', reveal)
  }, [enabled, rows, virtualizer])
  useLayoutEffect(() => {
    const list = listRef.current

    if (!list || !canVirtualize) return
    const find = (event: Event) => setFinding((event as CustomEvent<boolean>).detail)

    list.addEventListener('ngertiin:chat-find-mode', find)

    return () => list.removeEventListener('ngertiin:chat-find-mode', find)
  }, [canVirtualize])
  // Always keep one stable container element so crossing the virtualization
  // threshold does not swap Fragment -> div and remount every message.
  if (!enabled)
    return (
      <div ref={listRef} data-virtual-chat-rows="" className="flex flex-col" style={{ gap }}>
        {rows.map((row) => (
          <div key={row.key} className="flex flex-col" style={{ gap, contain: 'layout style' }}>
            <ChatRowContext value={JSON.stringify([scope, row.key])}>
              {renderRowContent(row)}
            </ChatRowContext>
          </div>
        ))}
      </div>
    )
  const items = virtualizer.getVirtualItems()

  return (
    <div
      ref={listRef}
      data-virtual-chat-rows=""
      style={{
        position: 'relative',
        overflowAnchor: 'none',
        height: virtualizer.getTotalSize(),
        width: '100%',
      }}
    >
      {items.map((item) => (
        <div
          key={item.key}
          data-index={item.index}
          ref={virtualizer.measureElement}
          onFocusCapture={() => setFocused(rows[item.index].key)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null)
          }}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            gap,
            contain: 'layout style',
            transform: `translateY(${Math.round(item.start - margin)}px)`,
          }}
        >
          <ChatRowContext value={JSON.stringify([scope, rows[item.index].key])}>
            {renderRowContent(rows[item.index])}
          </ChatRowContext>
        </div>
      ))}
    </div>
  )
}
