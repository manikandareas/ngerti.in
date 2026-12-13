import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import type { DragEvent as ReactDragEvent, PointerEvent } from 'react'

type DragConfig<Item> = {
  attribute: 'data-bot-pin-key' | 'data-code-task-key' | 'data-attachment-path'
  nativeType?: string
  onMove?: (key: string, x: number, y: number) => void
  onEnd?: () => void
  onDrop: (row: Item, target: Element | null, source: HTMLElement, x: number, y: number) => void
}

/** Pointer preview starts at 3px, before the OS starts its native drag session. */
export function useSidebarRowDrag<Item extends { key: string }>(
  items: Item[],
  config: DragConfig<Item>,
) {
  const [dragged, setDragged] = useState<string | null>(null)
  const pointer = useRef<{
    key: string
    x: number
    y: number
    grabX: number
    grabY: number
    moved: boolean
    source: HTMLElement
    row: HTMLElement
    id: number
  } | null>(null)
  const suppressClick = useRef(false)
  const native = useRef(false)
  const ghost = useRef<HTMLDivElement>(null)
  const point = useRef({ x: 0, y: 0 })
  const latest = useRef({ items, config })

  useLayoutEffect(() => {
    latest.current = { items, config }
  }, [items, config])

  useLayoutEffect(() => {
    positionGhost(ghost.current, pointer.current, point.current)
  }, [dragged])

  useEffect(() => {
    const end = () => {
      pointer.current?.row.style.removeProperty('opacity')
      pointer.current = null
      setDragged(null)
      latest.current.config.onEnd?.()
    }
    const start = (event: globalThis.DragEvent) => {
      const type = latest.current.config.nativeType

      if (!type || !event.dataTransfer?.types.includes(type)) return
      native.current = true
      const key = event.dataTransfer.getData(type)

      flushSync(() => setDragged(key))
    }
    const move = (event: globalThis.PointerEvent) => {
      const current = pointer.current

      if (!current || current.id !== event.pointerId) return
      if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < 3) return
      if (!current.moved) {
        try {
          current.source.setPointerCapture?.(current.id)
        } catch {
          /* Native cancellation may already have released this pointer. */
        }
      }
      current.row.style.opacity = '0.4'
      current.moved = true
      event.preventDefault()
      point.current = { x: event.clientX, y: event.clientY }
      positionGhost(ghost.current, current, point.current)
      suppressClick.current = true
      flushSync(() => setDragged(current.key))
      latest.current.config.onMove?.(current.key, event.clientX, event.clientY)
    }
    const up = (event: globalThis.PointerEvent) => {
      const current = pointer.current

      if (current && current.id !== event.pointerId) return
      if (current?.moved && !native.current) {
        const item = latest.current.items.find((row) => row.key === current.key)

        if (item)
          latest.current.config.onDrop(
            item,
            document.elementFromPoint(event.clientX, event.clientY),
            current.source,
            event.clientX,
            event.clientY,
          )
      }
      end()
      native.current = false
    }
    const cancel = () => {
      if (!native.current) end()
      else pointer.current = null
    }
    const drop = () => {
      native.current = false
      end()
    }

    window.addEventListener('dragstart', start)
    window.addEventListener('dragend', drop)
    window.addEventListener('drop', drop)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', drop)

    return () => {
      window.removeEventListener('dragstart', start)
      window.removeEventListener('dragend', drop)
      window.removeEventListener('drop', drop)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', drop)
    }
  }, [])

  return {
    dragged,
    setDragged,
    ghost,
    onDragStartCapture: (event: ReactDragEvent) => {
      if (!pointer.current) return
      // Own this pointer gesture; native drag cancels pointer events on macOS.
      event.preventDefault()
      event.stopPropagation()
    },
    onPointerDownCapture: (event: PointerEvent) => {
      suppressClick.current = false
      native.current = false
      // WebKit can send an accessibility click with no button held, plus a
      // move from the physical cursor. Only a pressed pointer starts a drag.
      // Subsequent native drag moves on macOS may still report buttons=0.
      if (event.button !== 0 || (event.buttons & 1) === 0) return
      const row = (event.target as HTMLElement).closest<HTMLElement>('[' + config.attribute + ']')
      const key = row?.getAttribute(config.attribute)

      if (key && row) {
        const bounds = row.getBoundingClientRect()

        pointer.current = {
          key,
          x: event.clientX,
          y: event.clientY,
          grabX: bounds.width ? (event.clientX - bounds.left) / bounds.width : 0.5,
          grabY: bounds.height ? (event.clientY - bounds.top) / bounds.height : 0.5,
          moved: false,
          source: event.currentTarget as HTMLElement,
          row,
          id: event.pointerId,
        }
      }
    },
    onClickCapture: (event: React.MouseEvent) => {
      if (!suppressClick.current) return
      event.preventDefault()
      event.stopPropagation()
      suppressClick.current = false
    },
  }
}

/** Preserve the point grabbed even when a list row becomes a compact preview. */
function positionGhost(
  ghost: HTMLDivElement | null,
  grab: { grabX: number; grabY: number } | null,
  point: { x: number; y: number },
) {
  if (!ghost || !grab) return
  const bounds = ghost.getBoundingClientRect()
  const x = point.x - grab.grabX * bounds.width
  const y = point.y - grab.grabY * bounds.height

  ghost.style.transform = `translate3d(${String(x)}px,${String(y)}px,0)`
}
