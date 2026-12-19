import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

import { rememberedChatPosition, useChatScrollMemory } from '../agent/panel/chatScrollMemory'
import { useComposerOverlay } from '../agent/panel/composerOverlay'
import { AUTO_SCROLL_BOTTOM_THRESHOLD } from '../agent/panel/model'

import { stillStuck } from './followBottom'

import type { RefObject } from 'react'

/**
 * Keeps a scroller at its bottom while it or its content changes size (a post,
 * the typing bubble, an image or code block that lays out later, a taller
 * composer), as long as the reader is at or near the bottom, with the same
 * threshold a conversation uses. Only the reader scrolling up lets go
 * (stillStuck). Returns a jump back.
 *
 * Its end keeps room for the bars floating above `composer` (a status banner,
 * the reply bar), so the newest post stays whole above them.
 *
 * While it follows, the bottom is the anchor, so the browser's scroll anchoring
 * is off: when a full chat drops its oldest post as a reply lands, anchoring
 * would move the view up by that post, which reads as the reader leaving.
 */
export function useStickToBottom(
  ref: RefObject<HTMLDivElement | null>,
  composer: HTMLElement | null,
  positionKey: string,
  ready: boolean,
) {
  const stuck = useRef(!rememberedChatPosition(positionKey))

  useChatScrollMemory(ref, positionKey, ready)
  const room = useComposerOverlay(composer)

  // The scroller's box shrinks by it, so a reader at the bottom stays there.
  useLayoutEffect(() => {
    if (ref.current) ref.current.style.paddingBottom = `calc(1rem + ${String(room)}px)`
  }, [ref, room])

  // At the bottom in the commit that opens the chat, before the first paint:
  // ResizeObserver below handles subsequent growth without forcing layout on every render.
  useLayoutEffect(() => {
    const scroller = ref.current

    if (ready && stuck.current && scroller) scroller.scrollTop = scroller.scrollHeight
  }, [ref, ready, positionKey])

  useEffect(() => {
    const scroller = ref.current
    const content = scroller?.firstElementChild

    if (!scroller || !content) return
    let lastTop = scroller.scrollTop
    let lastAnchor = stuck.current ? 'none' : ''
    const setAnchor = (next: string) => {
      if (next === lastAnchor) return
      lastAnchor = next
      scroller.style.overflowAnchor = next
    }
    const onScroll = () => {
      const top = scroller.scrollTop
      const distance = scroller.scrollHeight - top - scroller.clientHeight

      stuck.current = stillStuck(stuck.current, distance, top, lastTop, AUTO_SCROLL_BOTTOM_THRESHOLD)
      setAnchor(stuck.current ? 'none' : '')
      lastTop = top
    }
    const follow = new ResizeObserver(() => {
      if (stuck.current) scroller.scrollTop = scroller.scrollHeight
    })

    scroller.style.overflowAnchor = lastAnchor
    scroller.addEventListener('scroll', onScroll, { passive: true })
    follow.observe(content)
    follow.observe(scroller)

    return () => {
      scroller.removeEventListener('scroll', onScroll)
      follow.disconnect()
    }
  }, [ref])

  return useCallback(() => {
    const scroller = ref.current

    stuck.current = true
    if (!scroller) return
    scroller.style.overflowAnchor = 'none'
    scroller.scrollTop = scroller.scrollHeight
  }, [ref])
}
