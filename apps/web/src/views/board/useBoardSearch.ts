import { useEffect, useRef, useState } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'

import type { RefObject } from 'react'

// Typing pauses this long before the board moves: the cards also slide to their
// filtered places meanwhile, and until then they do not measure where they end up.
const SETTLE_MS = 300
const HIGHLIGHT_MS = 1600

const cardElement = (canvas: HTMLElement, id: string) =>
  canvas.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(id)}"]`)

/** Whether the middle of a card shows: neither its column's list nor the board has it scrolled away. */
function inView(canvas: HTMLElement, card: HTMLElement): boolean {
  const box = card.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2

  return [canvas, card.parentElement!].every((scroller) => {
    const view = scroller.getBoundingClientRect()

    return x >= view.left && x <= view.right && y >= view.top && y <= view.bottom
  })
}

/** Steps through the tickets a board search found, scrolling to one only when it is off screen. */
export function useBoardSearch(
  canvasRef: RefObject<HTMLElement | null>,
  query: string,
  /** Found ticket ids, in the order the columns show them. */
  matches: readonly string[],
) {
  const [current, setCurrent] = useState<string>()
  const [highlight, setHighlight] = useState<{ id: string }>()
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined)
  const index = Math.max(matches.indexOf(current ?? ''), 0)

  const show = (id: string | undefined) => {
    const canvas = canvasRef.current
    const card = id && canvas ? cardElement(canvas, id) : null

    if (!canvas || !card || !id) return
    if (!inView(canvas, card)) card.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    setCurrent(id)
    setHighlight({ id })
  }
  // A new search keeps the board where it is while any result is already showing.
  const settle = useStableCallback(() => {
    clearTimeout(pending.current)
    pending.current = undefined
    const canvas = canvasRef.current

    if (!canvas) return
    show(
      matches.find((id) => {
        const card = cardElement(canvas, id)

        return card !== null && inView(canvas, card)
      }) ?? matches[0],
    )
  })

  useEffect(() => {
    if (!query) return
    pending.current = setTimeout(settle, SETTLE_MS)

    return () => {
      clearTimeout(pending.current)
      pending.current = undefined
    }
  }, [query, settle])
  useEffect(() => {
    if (!highlight) return
    const timer = setTimeout(() => setHighlight(undefined), HIGHLIGHT_MS)

    return () => clearTimeout(timer)
  }, [highlight])

  return {
    position: matches.length ? index + 1 : 0,
    highlighted: highlight?.id,
    step: (by: 1 | -1) => {
      if (pending.current) settle()
      else show(matches[(index + by + matches.length) % matches.length])
    },
  }
}
