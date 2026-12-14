import { useMotionValue } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { BoardCardItem, BoardColumnItem, DragPreview } from './types'

type Pending = {
  kind: 'card' | 'column'
  id: string
  pointerId: number
  el: HTMLElement
  startX: number
  startY: number
}
const EDGE_PX = 64
const MAX_SCROLL_STEP = 18

function edgeStep(pos: number, start: number, end: number) {
  if (end - start <= EDGE_PX * 2) return 0
  if (pos < start + EDGE_PX) return -MAX_SCROLL_STEP * (1 - Math.max(0, pos - start) / EDGE_PX)
  if (pos > end - EDGE_PX) return MAX_SCROLL_STEP * (1 - Math.max(0, end - pos) / EDGE_PX)

  return 0
}

export function useBoardDragPreview({
  columns,
  cards,
  disabled = false,
  onDragStart,
  onMoveCard,
  onMoveColumn,
}: {
  columns: BoardColumnItem[]
  cards: BoardCardItem[]
  disabled?: boolean
  onDragStart?: () => void
  onMoveCard: (cardId: string, columnId: string, beforeId: string | null) => void
  onMoveColumn: (columnId: string, index: number) => void
}) {
  const [preview, setPreview] = useState<DragPreview | null>(null)
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const scroller = useRef<HTMLElement | null>(null)
  // Keyed `column:<id>`, `list:<id>`, `card:<id>`.
  const els = useRef(new Map<string, HTMLElement>())
  // Stable callback ref cache so React never detaches/re-attaches DOM refs on re-render.
  const refCache = useRef(new Map<string, (el: HTMLElement | null) => void>())
  const pending = useRef<Pending | null>(null)
  const grab = useRef({ dx: 0, dy: 0 })
  const pointer = useRef({ x: 0, y: 0 })
  const hitDirty = useRef(false)
  const previewRef = useRef<DragPreview | null>(null)
  const suppressClick = useRef(false)
  const latest = useRef({ columns, cards, disabled, onDragStart, onMoveCard, onMoveColumn })

  useLayoutEffect(() => {
    latest.current = { columns, cards, disabled, onDragStart, onMoveCard, onMoveColumn }
  })

  function commitPreview(next: DragPreview | null) {
    const prev = previewRef.current
    const same =
      prev &&
      prev.id === next?.id &&
      (prev.kind === 'card' && next.kind === 'card'
        ? prev.columnId === next.columnId && prev.beforeId === next.beforeId
        : prev.kind === 'column' && next.kind === 'column' && prev.index === next.index)

    if (same) return
    previewRef.current = next
    setPreview(next)
  }

  function hitTest(px: number, py: number) {
    const current = previewRef.current

    if (!current) return
    const { columns: cols, cards: all } = latest.current

    if (current.kind === 'column') {
      // Index among the other columns, by horizontal midpoints.
      const others = cols.filter((col) => col.id !== current.id)
      let index = others.length

      for (let i = 0; i < others.length; i++) {
        const rect = els.current.get(`column:${others[i].id}`)?.getBoundingClientRect()

        if (rect && px < rect.left + rect.width / 2) {
          index = i
          break
        }
      }
      commitPreview({ ...current, index })

      return
    }

    // Column under the pointer, or the nearest one horizontally.
    let columnId = current.columnId
    let best = Number.POSITIVE_INFINITY

    for (const col of cols) {
      const rect = els.current.get(`column:${col.id}`)?.getBoundingClientRect()

      if (!rect) continue
      const dist = px < rect.left ? rect.left - px : px > rect.right ? px - rect.right : 0

      if (dist < best) {
        best = dist
        columnId = col.id
      }
    }
    let beforeId: string | null = null

    for (const card of all) {
      if (card.column_id !== columnId || card.id === current.id) continue
      const rect = els.current.get(`card:${card.id}`)?.getBoundingClientRect()

      if (rect && py < rect.top + rect.height / 2) {
        beforeId = card.id
        break
      }
    }
    commitPreview({ ...current, columnId, beforeId })
  }

  // Edge auto-scroll & throttled hit-testing while dragging:
  // batches DOM reads before writes, and skips hitTest entirely when idle.
  useEffect(() => {
    if (!preview) return
    let frame = 0
    const tick = () => {
      const { x: px, y: py } = pointer.current
      const board = scroller.current
      const current = previewRef.current
      const list = current?.kind === 'card' ? els.current.get(`list:${current.columnId}`) : null

      // Phase 1: DOM reads
      const boardRect = board?.getBoundingClientRect()
      const listRect = list?.getBoundingClientRect()
      const stepX = boardRect ? edgeStep(px, boardRect.left, boardRect.right) : 0
      const stepY = listRect ? edgeStep(py, listRect.top, listRect.bottom) : 0

      // Phase 2: DOM writes
      let scrolled = false

      if (board && stepX) {
        const before = board.scrollLeft

        board.scrollLeft += stepX
        if (board.scrollLeft !== before) scrolled = true
      }
      if (list && stepY) {
        const before = list.scrollTop

        list.scrollTop += stepY
        if (list.scrollTop !== before) scrolled = true
      }

      // Phase 3: Hit-test only if pointer moved or container actually scrolled
      if (hitDirty.current || scrolled) {
        hitDirty.current = false
        hitTest(px, py)
      }
      frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)

    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart only when a drag begins or ends
  }, [preview === null])
  return {
    preview,
    x,
    y,
    scroller,
    els,
    refCache,
    pending,
    grab,
    pointer,
    hitDirty,
    previewRef,
    suppressClick,
    latest,
    commitPreview,
  }
}
