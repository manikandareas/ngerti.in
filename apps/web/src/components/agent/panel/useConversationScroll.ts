import { useCallback, useLayoutEffect, useRef } from 'react'

import { captureChatPosition, restoreChatPosition } from './chatScrollMemory'
import { followNewContent } from './conversationFollow'
import { AUTO_SCROLL_BOTTOM_THRESHOLD, EARLIER_MESSAGES_SCROLL_THRESHOLD } from './model'
import { useConversationFollowEffects } from './useConversationFollowEffects'

import type { Message, Tab } from './model'
import type { RefObject, TouchEvent as ReactTouchEvent, WheelEvent as ReactWheelEvent } from 'react'

export function useConversationScroll({
  tab,
  restoringPosition,
  lastMsg,
  lastMsgIsOwn,
  lastStreamToken,
  localCommandToolToken,
  statusLabel,
  onLoadEarlier,
  ref,
  shouldFollowRef,
  unseenNewContentRef,
  autoScrollUntilRef,
  userScrollIntentVersionRef,
  userLockedScrollRef,
  touchStartYRef,
  setShowJumpToLatest,
}: {
  tab: Tab
  restoringPosition: RefObject<boolean>
  lastMsg: Message | undefined
  lastMsgIsOwn: boolean
  lastStreamToken: string
  statusLabel: string | null
  localCommandToolToken: string
  onLoadEarlier?: () => void
  ref: RefObject<HTMLDivElement | null>
  shouldFollowRef: RefObject<boolean>
  unseenNewContentRef: RefObject<boolean>
  autoScrollUntilRef: RefObject<number>
  userScrollIntentVersionRef: RefObject<number>
  userLockedScrollRef: RefObject<boolean>
  touchStartYRef: RefObject<number | null>
  setShowJumpToLatest: (show: boolean) => void
}) {
  const paging = useRef(false)
  const isNearBottom = useCallback((el: HTMLDivElement) => {
    return el.scrollHeight - el.scrollTop - el.clientHeight <= AUTO_SCROLL_BOTTOM_THRESHOLD
  }, [])
  const isAtBottom = useCallback((el: HTMLDivElement) => {
    return el.scrollHeight - el.scrollTop - el.clientHeight <= 2
  }, [])
  const scrollToBottom = useCallback(() => {
    const el = ref.current

    if (!el) return
    paging.current = false
    autoScrollUntilRef.current = Date.now() + 250
    el.scrollTop = el.scrollHeight
    shouldFollowRef.current = true
    userLockedScrollRef.current = false
    unseenNewContentRef.current = false
    setShowJumpToLatest(false)
  }, [
    autoScrollUntilRef,
    ref,
    setShowJumpToLatest,
    shouldFollowRef,
    unseenNewContentRef,
    userLockedScrollRef,
  ])
  const scrollToBottomAfterLayout = useCallback(() => {
    const intentVersion = userScrollIntentVersionRef.current
    const scrollIfStillFollowing = () => {
      if (userScrollIntentVersionRef.current !== intentVersion) return
      scrollToBottom()
    }
    let frames = 0
    let frameId = 0
    const tick = () => {
      scrollIfStillFollowing()
      frames += 1
      if (frames < 4) frameId = requestAnimationFrame(tick)
    }

    frameId = requestAnimationFrame(tick)
    const timeoutId = window.setTimeout(scrollIfStillFollowing, 150)

    return () => {
      cancelAnimationFrame(frameId)
      window.clearTimeout(timeoutId)
    }
  }, [scrollToBottom, userScrollIntentVersionRef])
  const hasEarlier = (tab.historyBaseIndex ?? 0) > 0
  // Preserve a logical row across prepends even if a measured row changes height.
  const earlierAnchorRef = useRef<ReturnType<typeof captureChatPosition>>(null)
  const captureEarlierAnchor = useCallback(() => {
    const el = ref.current

    earlierAnchorRef.current = el ? captureChatPosition(el) : null
  }, [ref])

  useLayoutEffect(() => {
    const el = ref.current
    const anchor = earlierAnchorRef.current

    earlierAnchorRef.current = null
    if (el && anchor) return restoreChatPosition(el, anchor)
  }, [ref, tab.historyBaseIndex])

  const maybeLoadEarlier = useCallback(
    (el: HTMLDivElement) => {
      if (
        !paging.current ||
        !onLoadEarlier ||
        !hasEarlier ||
        tab.loadingEarlier ||
        el.scrollTop >= EARLIER_MESSAGES_SCROLL_THRESHOLD
      )
        return
      captureEarlierAnchor()
      if (!earlierAnchorRef.current) return
      paging.current = false
      onLoadEarlier()
    },
    [onLoadEarlier, hasEarlier, tab.loadingEarlier, captureEarlierAnchor],
  )
  const handleUserScrollIntent = useCallback(() => {
    paging.current = true
    userScrollIntentVersionRef.current += 1
    autoScrollUntilRef.current = 0
  }, [autoScrollUntilRef, userScrollIntentVersionRef])
  const prepareHistoryJump = useCallback(() => {
    const el = ref.current

    handleUserScrollIntent()
    paging.current = false
    if (!el || el.scrollHeight <= el.clientHeight) return
    shouldFollowRef.current = false
    userLockedScrollRef.current = true
    setShowJumpToLatest(true)
  }, [handleUserScrollIntent, ref, setShowJumpToLatest, shouldFollowRef, userLockedScrollRef])
  const lockScrollToHistory = useCallback(() => {
    prepareHistoryJump()
    paging.current = true
    if (ref.current && ref.current.scrollTop <= 0) maybeLoadEarlier(ref.current)
  }, [prepareHistoryJump, maybeLoadEarlier, ref])
  const handleWheel = useCallback(
    (event: ReactWheelEvent<HTMLDivElement>) => {
      if (event.deltaY < 0) {
        lockScrollToHistory()

        return
      }
      handleUserScrollIntent()
    },
    [handleUserScrollIntent, lockScrollToHistory],
  )
  const handleTouchStart = useCallback(
    (event: ReactTouchEvent<HTMLDivElement>) => {
      touchStartYRef.current = event.touches[0]?.clientY ?? null
      handleUserScrollIntent()
    },
    [handleUserScrollIntent, touchStartYRef],
  )
  const handleTouchMove = useCallback(
    (event: ReactTouchEvent<HTMLDivElement>) => {
      const startY = touchStartYRef.current
      const currentY = event.touches[0]?.clientY

      if (startY != null && currentY != null && currentY - startY > 4) {
        lockScrollToHistory()

        return
      }
      handleUserScrollIntent()
    },
    [handleUserScrollIntent, lockScrollToHistory, touchStartYRef],
  )
  const followLatestOrMarkUnseen = useCallback(
    (ownSend = false) => {
      const el = ref.current
      const action = followNewContent({
        ownSend,
        lockedToHistory: userLockedScrollRef.current,
        following: shouldFollowRef.current,
        nearBottom: Boolean(el && isNearBottom(el)),
      })

      if (action === 'follow') return scrollToBottomAfterLayout()
      unseenNewContentRef.current = true
      setShowJumpToLatest(true)
    },
    [
      isNearBottom,
      ref,
      scrollToBottomAfterLayout,
      setShowJumpToLatest,
      shouldFollowRef,
      unseenNewContentRef,
      userLockedScrollRef,
    ],
  )
  const handleScroll = useCallback(() => {
    const el = ref.current

    if (!el || restoringPosition.current) return
    // A jump on the turn rail can land at the first row. Only a deliberate
    // scroll should advance into the previous page and move the rail.
    if (userLockedScrollRef.current) maybeLoadEarlier(el)
    const nearBottom = isNearBottom(el)
    const atBottom = isAtBottom(el)

    if (Date.now() < autoScrollUntilRef.current) {
      if (nearBottom) {
        shouldFollowRef.current = true
        userLockedScrollRef.current = false
        unseenNewContentRef.current = false
        setShowJumpToLatest(false)
      }

      return
    }
    if (atBottom) {
      shouldFollowRef.current = true
      userLockedScrollRef.current = false
      unseenNewContentRef.current = false
      setShowJumpToLatest(false)

      return
    }
    if (userLockedScrollRef.current) {
      shouldFollowRef.current = false
      setShowJumpToLatest(true)

      return
    }
    shouldFollowRef.current = nearBottom
    if (nearBottom) {
      unseenNewContentRef.current = false
      setShowJumpToLatest(false)
    } else {
      setShowJumpToLatest(unseenNewContentRef.current)
    }
  }, [
    autoScrollUntilRef,
    maybeLoadEarlier,
    restoringPosition,
    isAtBottom,
    isNearBottom,
    ref,
    setShowJumpToLatest,
    shouldFollowRef,
    unseenNewContentRef,
    userLockedScrollRef,
  ])

  useConversationFollowEffects({
    tab,
    lastMsg,
    lastMsgIsOwn,
    lastStreamToken,
    localCommandToolToken,
    statusLabel,
    shouldFollowRef,
    unseenNewContentRef,
    userLockedScrollRef,
    setShowJumpToLatest,
    scrollToBottomAfterLayout,
    followLatestOrMarkUnseen,
  })

  return {
    hasEarlier,
    scrollToBottom,
    captureEarlierAnchor,
    handleScroll,
    handleWheel,
    handleTouchStart,
    handleTouchMove,
    handleUserScrollIntent,
    lockScrollToHistory,
    prepareHistoryJump,
  }
}
