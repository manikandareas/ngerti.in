import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { ChatMedia, ChatMediaContext } from './chatMedia'
import { ChatRowContext } from './rowDisclosure'

import type { RowRequest } from './virtualRowNavigation'
import type { ReactNode, RefObject } from 'react'

export type VirtualRow = { key: string; node: ReactNode; anchors?: readonly string[] }
export function VirtualRows(props: Parameters<typeof Rows>[0]) {
  const cache = useMemo(() => new ChatMedia(), [props.scope])

  useLayoutEffect(() => {
    cache.attach()

    return () => cache.detach()
  }, [cache])

  return (
    <ChatMediaContext value={cache}>
      <Rows key={props.scope} {...props} />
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
}: {
  rows: readonly VirtualRow[]
  scrollRef?: RefObject<HTMLDivElement | null>
  gap: number
  estimate?: number
  full?: boolean
  scope?: string
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const [margin, setMargin] = useState(0)
  const [finding, setFinding] = useState(false)
  const [focused, setFocused] = useState<string | null>(null)
  const canVirtualize = Boolean(scrollRef && rows.length > 40)
  const enabled = canVirtualize && !full && !finding
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef?.current ?? null,
    getItemKey: (index) => rows[index].key,
    estimateSize: () => estimate,
    enabled,
    gap,
    overscan: 6,
    scrollMargin: margin,
    rangeExtractor: (range) => {
      const indices = defaultRangeExtractor(range)
      const pinned = focused ? rows.findIndex((row) => row.key === focused) : -1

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
      const offset =
        list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop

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
  if (!canVirtualize)
    return (
      <>
        {rows.map((row) => (
          <ChatRowContext key={row.key} value={JSON.stringify([scope, row.key])}>
            {row.node}
          </ChatRowContext>
        ))}
      </>
    )
  if (!enabled)
    return (
      <div ref={listRef} data-virtual-chat-rows="" className="flex flex-col" style={{ gap }}>
        {rows.map((row) => (
          <ChatRowContext key={row.key} value={JSON.stringify([scope, row.key])}>
            {row.node}
          </ChatRowContext>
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
            transform: `translateY(${item.start - margin}px)`,
          }}
        >
          <ChatRowContext value={JSON.stringify([scope, rows[item.index].key])}>
            {rows[item.index].node}
          </ChatRowContext>
        </div>
      ))}
    </div>
  )
}
