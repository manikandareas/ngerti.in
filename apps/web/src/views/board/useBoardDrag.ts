import { useMotionValue } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { BoardCardItem, BoardColumnItem, DragPreview } from './types'
import type { PointerEvent as ReactPointerEvent } from 'react'

type Pending = {
  kind: 'card' | 'column'
  id: string
  el: HTMLElement
  startX: number
  startY: number
}

const ACTIVATE_PX = 4
const EDGE_PX = 64
const MAX_SCROLL_STEP = 18

function edgeStep(pos: number, start: number, end: number) {
  if (pos < start + EDGE_PX) return -MAX_SCROLL_STEP * (1 - Math.max(0, pos - start) / EDGE_PX)
  if (pos > end - EDGE_PX) return MAX_SCROLL_STEP * (1 - Math.max(0, end - pos) / EDGE_PX)

  return 0
}

/**
 * Pointer-driven drag for board cards and columns. The dragged item follows the
 * pointer as an opaque overlay while siblings make room live (`preview`), which
 * native HTML5 drag cannot do: its ghost image is translucent and frozen.
 */
export function useBoardDrag({
  columns,
  cards,
  onMoveCard,
  onMoveColumn,
}: {
  columns: BoardColumnItem[]
  cards: BoardCardItem[]
  onMoveCard: (cardId: string, columnId: string, beforeId: string | null) => void
  onMoveColumn: (columnId: string, index: number) => void
}) {
  const [preview, setPreview] = useState<DragPreview | null>(null)
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const scroller = useRef<HTMLElement | null>(null)
  // Keyed `column:<id>`, `list:<id>`, `card:<id>`.
  const els = useRef(new Map<string, HTMLElement>())
  const pending = useRef<Pending | null>(null)
  const grab = useRef({ dx: 0, dy: 0 })
  const pointer = useRef({ x: 0, y: 0 })
  const previewRef = useRef<DragPreview | null>(null)
  const suppressClick = useRef(false)
  const latest = useRef({ columns, cards, onMoveCard, onMoveColumn })

  useLayoutEffect(() => {
    latest.current = { columns, cards, onMoveCard, onMoveColumn }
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

  // Edge auto-scroll while dragging: the board sideways, the hovered column's list vertically.
  useEffect(() => {
    if (!preview) return
    let frame = 0
    const tick = () => {
      const { x: px, y: py } = pointer.current
      const board = scroller.current

      if (board) {
        const rect = board.getBoundingClientRect()
        const step = edgeStep(px, rect.left, rect.right)

        if (step) board.scrollLeft += step
      }
      const current = previewRef.current

      if (current?.kind === 'card') {
        const list = els.current.get(`list:${current.columnId}`)

        if (list) {
          const rect = list.getBoundingClientRect()
          const step = edgeStep(py, rect.top, rect.bottom)

          if (step) list.scrollTop += step
        }
      }
      hitTest(px, py)
      frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)

    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart only when a drag begins or ends
  }, [preview === null])

  useEffect(() => {
    function onMove(e: PointerEvent) {
      const start = pending.current

      if (!start) return
      pointer.current = { x: e.clientX, y: e.clientY }
      if (!previewRef.current) {
        if (Math.hypot(e.clientX - start.startX, e.clientY - start.startY) < ACTIVATE_PX) return
        const rect = start.el.getBoundingClientRect()

        grab.current = { dx: start.startX - rect.left, dy: start.startY - rect.top }
        const card = latest.current.cards.find((item) => item.id === start.id)

        commitPreview(
          start.kind === 'card' && card
            ? {
                kind: 'card',
                id: start.id,
                columnId: card.column_id,
                beforeId: null,
                width: rect.width,
                height: rect.height,
              }
            : {
                kind: 'column',
                id: start.id,
                index: latest.current.columns.findIndex((col) => col.id === start.id),
                width: rect.width,
                height: rect.height,
              },
        )
        document.body.style.cursor = 'grabbing'
        document.body.style.userSelect = 'none'
      }
      x.set(e.clientX - grab.current.dx)
      y.set(e.clientY - grab.current.dy)
    }

    function finish(commit: boolean) {
      const current = previewRef.current

      pending.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      if (!current) return
      // The pointerup that ends a drag must not also open the card under it.
      suppressClick.current = true
      setTimeout(() => {
        suppressClick.current = false
      }, 0)
      if (commit) {
        const {
          columns: cols,
          cards: all,
          onMoveCard: moveCard,
          onMoveColumn: moveColumn,
        } = latest.current

        if (current.kind === 'card') {
          const source = all.find((card) => card.id === current.id)
          const sourceColumn = all.filter((card) => card.column_id === source?.column_id)
          const originalNext =
            sourceColumn[sourceColumn.findIndex((card) => card.id === current.id) + 1]?.id ?? null
          const unchanged =
            source?.column_id === current.columnId && originalNext === current.beforeId

          if (!unchanged) moveCard(current.id, current.columnId, current.beforeId)
        } else if (cols.findIndex((col) => col.id === current.id) !== current.index) {
          moveColumn(current.id, current.index)
        }
      }
      commitPreview(null)
    }

    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && previewRef.current) {
        e.stopPropagation()
        finish(false)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)

    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers read live values through refs
  }, [])

  function startDrag(kind: 'card' | 'column', id: string) {
    return (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return
      // Buttons, inputs and menus inside a card or header keep their own clicks.
      if ((e.target as HTMLElement).closest('button, input, select, textarea, a, [role="menu"]'))
        return
      pending.current = { kind, id, el: e.currentTarget, startX: e.clientX, startY: e.clientY }
      pointer.current = { x: e.clientX, y: e.clientY }
    }
  }

  // Builds a callback ref without touching `els` until React attaches it.
  const register = (key: string) => (el: HTMLElement | null) => {
    if (el) els.current.set(key, el)
    else els.current.delete(key)
  }

  return {
    preview,
    overlay: { x, y },
    bindScroller: (el: HTMLElement | null) => {
      scroller.current = el
    },
    bindColumn: (id: string) => register(`column:${id}`),
    bindList: (id: string) => register(`list:${id}`),
    bindCard: (id: string) => register(`card:${id}`),
    startDrag,
    /** True for the click that ends a drag. */
    shouldSuppressClick: () => suppressClick.current,
  }
}
