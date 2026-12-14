import { useCallback, useEffect } from 'react'
import type { BoardCardItem, BoardColumnItem } from './types'
import type { PointerEvent as ReactPointerEvent } from 'react'

import { useBoardDragPreview } from './useBoardDragPreview.ts'

const ACTIVATE_PX = 4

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
export function useBoardDrag(options: {
  columns: BoardColumnItem[]
  cards: BoardCardItem[]
  disabled?: boolean
  onDragStart?: () => void
  onMoveCard: (cardId: string, columnId: string, beforeId: string | null) => void
  onMoveColumn: (columnId: string, index: number) => void
}) {
  const {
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
  } = useBoardDragPreview(options)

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
