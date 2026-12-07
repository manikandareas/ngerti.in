import { useMotionValue } from 'framer-motion'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { BoardCardItem, BoardColumnItem, DragPreview } from './types'
import type { PointerEvent as ReactPointerEvent } from 'react'

type Pending = {
  kind: 'card' | 'column'
  id: string
  pointerId: number
  el: HTMLElement
  startX: number
  startY: number
}

const ACTIVATE_PX = 4
const EDGE_PX = 64
const MAX_SCROLL_STEP = 18

function edgeStep(pos: number, start: number, end: number) {
  if (end - start <= EDGE_PX * 2) return 0
  if (pos < start + EDGE_PX) return -MAX_SCROLL_STEP * (1 - Math.max(0, pos - start) / EDGE_PX)
  if (pos > end - EDGE_PX) return MAX_SCROLL_STEP * (1 - Math.max(0, end - pos) / EDGE_PX)

  return 0
}

function clearDragBodyStyles() {
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  document.body.style.removeProperty('-webkit-user-select')
}

/**
 * Pointer-driven drag for board cards and columns. The dragged item follows the
 * pointer as an opaque overlay while siblings make room live (`preview`), which
 * native HTML5 drag cannot do: its ghost image is translucent and frozen.
 */
export function useBoardDrag({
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

  useEffect(() => {
    function finish(commit: boolean) {
      const current = previewRef.current

      pending.current = null
      hitDirty.current = false
      clearDragBodyStyles()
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

    function onMove(e: PointerEvent) {
      const start = pending.current

      if (!start || e.pointerId !== start.pointerId) return
      pointer.current = { x: e.clientX, y: e.clientY }
      if (!previewRef.current) {
        if (Math.hypot(e.clientX - start.startX, e.clientY - start.startY) < ACTIVATE_PX) return
        if (latest.current.disabled) {
          pending.current = null

          return
        }
        const rect = start.el.getBoundingClientRect()

        grab.current = { dx: start.startX - rect.left, dy: start.startY - rect.top }
        if (start.kind === 'card') {
          const all = latest.current.cards
          const card = all.find((item) => item.id === start.id)

          if (!card) {
            pending.current = null

            return
          }
          const colCards = all.filter((item) => item.column_id === card.column_id)
          const initialBeforeId =
            colCards[colCards.findIndex((item) => item.id === card.id) + 1]?.id ?? null

          latest.current.onDragStart?.()
          commitPreview({
            kind: 'card',
            id: start.id,
            columnId: card.column_id,
            beforeId: initialBeforeId,
            width: rect.width,
            height: rect.height,
          })
        } else {
          const colIndex = latest.current.columns.findIndex((col) => col.id === start.id)

          if (colIndex < 0) {
            pending.current = null

            return
          }
          latest.current.onDragStart?.()
          commitPreview({
            kind: 'column',
            id: start.id,
            index: colIndex,
            width: rect.width,
            height: rect.height,
          })
        }
        document.body.style.cursor = 'grabbing'
        document.body.style.userSelect = 'none'
        document.body.style.setProperty('-webkit-user-select', 'none')
      }
      hitDirty.current = true
      x.set(e.clientX - grab.current.dx)
      y.set(e.clientY - grab.current.dy)
    }

    const onUp = (e: PointerEvent) => {
      if (pending.current && e.pointerId !== pending.current.pointerId) return
      finish(true)
    }
    const onCancel = (e?: Event) => {
      if (
        e &&
        'pointerId' in e &&
        pending.current &&
        (e as PointerEvent).pointerId !== pending.current.pointerId
      ) {
        return
      }
      finish(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && previewRef.current) {
        e.stopPropagation()
        finish(false)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('blur', onCancel)
    window.addEventListener('keydown', onKey, true)

    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('blur', onCancel)
      window.removeEventListener('keydown', onKey, true)
      clearDragBodyStyles()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers read live values through refs
  }, [])

  const startDrag = useCallback(
    (kind: 'card' | 'column', id: string) => (e: ReactPointerEvent<HTMLElement>) => {
      // Ignore secondary click, macOS Ctrl+Click (context menu), non-primary pointers, or busy state.
      if (e.button !== 0 || e.ctrlKey || !e.isPrimary || latest.current.disabled) return
      // Buttons, inputs and menus inside a card or header keep their own clicks.
      if ((e.target as HTMLElement).closest('button, input, select, textarea, a, [role="menu"]'))
        return
      pending.current = {
        kind,
        id,
        pointerId: e.pointerId,
        el: e.currentTarget,
        startX: e.clientX,
        startY: e.clientY,
      }
      pointer.current = { x: e.clientX, y: e.clientY }
    },
    [],
  )

  const register = useCallback((key: string) => {
    let cb = refCache.current.get(key)

    if (!cb) {
      cb = (el: HTMLElement | null) => {
        if (el) els.current.set(key, el)
        else {
          els.current.delete(key)
          refCache.current.delete(key)
        }
      }
      refCache.current.set(key, cb)
    }

    return cb
  }, [])

  const bindScroller = useCallback((el: HTMLElement | null) => {
    scroller.current = el
  }, [])

  const bindColumn = useCallback((id: string) => register(`column:${id}`), [register])
  const bindList = useCallback((id: string) => register(`list:${id}`), [register])
  const bindCard = useCallback((id: string) => register(`card:${id}`), [register])
  const shouldSuppressClick = useCallback(() => suppressClick.current, [])

  return {
    preview,
    overlay: { x, y },
    bindScroller,
    bindColumn,
    bindList,
    bindCard,
    startDrag,
    /** True for the click that ends a drag. */
    shouldSuppressClick,
  }
}
