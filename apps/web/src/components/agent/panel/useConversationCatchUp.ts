import { useEffect } from 'react'
import { TIMELINE_CHANGED_EVENT } from './timelineEvents.ts'
import type { PanelCtx } from './ctx.ts'

import { createConversationPoll } from './conversationPoll.ts'

// The only way a device learns about work it did not start: another device of
// the same user (or a trigger, or a Slack turn) ran a turn on this
// conversation. Runtime-agnostic on purpose — every runtime buffers its run
// the same way, so gating this on one of them just left the others stale.
const WAKEUP_POLL_MS = 4_000

export type Acc = Pick<
  PanelCtx,
  | 'activeTab'
  | 'kubeContextRef'
  | 'lastSyncedRef'
  | 'setTabs'
  | 'setOpeningConversation'
  | 'stoppedRunIdsRef'
  | 'tabsRef'
  | 'teamId'
  | 'urlRef'
  | 'uploadingTabsRef'
  | 'visible'
>

export function useConversationCatchUp(acc: Acc): void {
  const {
    activeTab,
    kubeContextRef,
    lastSyncedRef,
    setTabs,
    setOpeningConversation,
    stoppedRunIdsRef,
    tabsRef,
    teamId,
    urlRef,
    uploadingTabsRef,
    visible,
  } = acc

  useEffect(() => {
    if (!visible || !activeTab?.sessionId) return
    // Until a runtime is attached, the backend has nothing to report: a turn this
    // tab is starting creates the session itself, and its first runtime frame
    // attaches the tab. Probing earlier reads "disconnected" ("Connection lost").
    if (
      !activeTab.claudeCodeRuntimeAttached &&
      (activeTab.messages.length === 0 || activeTab.streaming)
    )
      return
    const sessionId = activeTab.sessionId
    const state = { stopped: false }

    const poll = createConversationPoll(sessionId, state, {
      kubeContextRef,
      lastSyncedRef,
      setTabs,
      setOpeningConversation,
      stoppedRunIdsRef,
      tabsRef,
      teamId,
      urlRef,
      uploadingTabsRef,
    })

    void poll()
    const timer = window.setInterval(() => void poll(), WAKEUP_POLL_MS)
    const pollIfThisSession = (event: Event) => {
      if ((event as CustomEvent<string>).detail === sessionId) void poll()
    }

    window.addEventListener(TIMELINE_CHANGED_EVENT, pollIfThisSession)

    return () => {
      state.stopped = true
      window.clearInterval(timer)
      window.removeEventListener(TIMELINE_CHANGED_EVENT, pollIfThisSession)
    }
  }, [
    activeTab?.sessionId,
    activeTab?.claudeCodeRuntimeAttached,
    activeTab?.messages.length,
    activeTab?.streaming,
    kubeContextRef,
    lastSyncedRef,
    setTabs,
    setOpeningConversation,
    stoppedRunIdsRef,
    tabsRef,
    teamId,
    urlRef,
    uploadingTabsRef,
    visible,
  ])
}
