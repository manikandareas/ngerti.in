import { useEffect } from 'react'

/**
 * Ref-counted so overlapping suspenders — a menu popup opened from a focused
 * search box, say — don't restore dragging while another still needs it off.
 */
let suspenders = 0
const suspendedElements = new Set<HTMLElement>()

function suspendDragRegions(): void {
  for (const el of document.querySelectorAll<HTMLElement>('.titlebar-drag')) {
    el.setAttribute('data-drag-suspended', '')
    suspendedElements.add(el)
  }
}

function restoreDragRegions(): void {
  for (const el of suspendedElements) {
    el.removeAttribute('data-drag-suspended')
  }
  suspendedElements.clear()
}

/**
 * Switch off titlebar drag regions while `active`.
 *
 * Scoped directly to the `.titlebar-drag` elements instead of mutating a class
 * on `<html>`, avoiding a full-document style invalidation every time a menu
 * or popover opens/closes.
 *
 * See the `data-drag-suspended` rule in styles/workspace.css.
 */
export function useSuspendTitlebarDrag(active: boolean): void {
  useEffect(() => {
    if (!active) return
    suspenders += 1
    if (suspenders === 1) suspendDragRegions()

    return () => {
      suspenders -= 1
      if (suspenders === 0) restoreDragRegions()
    }
  }, [active])
}
