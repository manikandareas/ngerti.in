import type { Virtualizer } from '@tanstack/react-virtual'

type Align = 'start' | 'center' | 'end' | 'auto'
export type RowRequest = {
  id: string
  align: Align
  /** Jump without re-aligning over the next frames, for a caller that places the row itself. */
  once?: boolean
}

/** Reveal an offscreen anchor before an existing DOM-based jump/locate retries. */
export function revealVirtualRow(
  root: ParentNode,
  id: string,
  align: Align = 'center',
  once = false,
): boolean {
  for (const list of root.querySelectorAll('[data-virtual-chat-rows]')) {
    const event = new CustomEvent<RowRequest>('ngertiin:reveal-chat-row', {
      detail: { id, align, once },
      cancelable: true,
    })

    if (!list.dispatchEvent(event)) return true
  }

  return false
}

/** How far rows added or removed above `key` moved it. */
export function shiftAbove<Row extends { key: string }>(
  before: readonly Row[],
  after: readonly Row[],
  key: string,
  height: (row: Row) => number,
  gap: number,
): number {
  const from = before.findIndex((row) => row.key === key)
  const to = after.findIndex((row) => row.key === key)

  if (from < 0 || to < 0) return 0
  const had = before.slice(0, from)
  const has = after.slice(0, to)
  const missing = (rows: Row[], other: Row[]) => {
    const keys = new Set(other.map((row) => row.key))

    return rows.reduce((sum, row) => (keys.has(row.key) ? sum : sum + height(row) + gap), 0)
  }

  return missing(has, had) - missing(had, has)
}

/**
 * Whether a row that changed height should move the scroll position with it, so
 * what is being read stays in place. A visible row grows where it is.
 */
export function movesReader(
  end: number,
  instance: Virtualizer<HTMLDivElement, Element>,
  list: HTMLElement | null,
): boolean {
  const scroller = instance.scrollElement

  if (!scroller || !list) return false
  const top = scroller.scrollTop
  // Rows that grew hang below the list until it renders at its new height.
  const overflow = list.scrollHeight - list.offsetHeight

  // At the bottom the browser already holds the end of the chat in view.
  if (top + 1 >= scroller.scrollHeight - overflow - scroller.clientHeight) return false
  const own = instance as unknown as { scrollAdjustments: number }

  // The virtualizer adjusts from the offset of its last scroll event, which
  // would undo a position the chat set since then.
  if (Math.abs(top - (instance.scrollOffset ?? 0) - own.scrollAdjustments) > 1) {
    instance.scrollOffset = top
    own.scrollAdjustments = 0
  }

  return end <= (instance.scrollOffset ?? 0)
}
