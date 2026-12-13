import { forgetTaskWindow, readTaskWindow } from '../../../lib/query/conversationWindow.ts'
import { historyWindowTooLarge } from '../../../lib/query/threadCache.ts'
import { useEffect } from 'react'

import { api } from '../../../api.ts'
import { isConversationUnavailable } from '../../../api/errors.ts'
import { getActiveDiagramId } from '../../../architecture/activeDiagram.ts'
import { publishRuntimeStates } from '../../../lib/agentRuntimeStates.ts'
import { trackError } from '../../../lib/analytics.ts'
import { shouldResumeRuntimeWakeup, wakeupTranscriptTail } from '../../../lib/runtimeWakeup.ts'

import {
  adoptStoredTranscript,
  fetchWakeupTranscriptTail,
  shouldDeferTranscriptCatchUp,
} from './conversationCatchUp.ts'
import { listsRuntimeState } from './listedRuntimeState.ts'
import { CONVERSATION_TAIL_LIMIT } from './model.ts'
import { fromPersistedMessages, transcriptSignature } from './persistence.ts'
import { getAgentLocale } from './textUtils.ts'
import { TIMELINE_CHANGED_EVENT } from './timelineEvents.ts'
import { toUiMessages } from './toUiMessages.ts'

import type { PanelCtx } from './ctx.ts'

// The only way a device learns about work it did not start: another device of
// the same user (or a trigger, or a Slack turn) ran a turn on this
// conversation. Runtime-agnostic on purpose — every runtime buffers its run
// the same way, so gating this on one of them just left the others stale.
const WAKEUP_POLL_MS = 4_000

// Sessions with a catch-up read in flight. Held outside the effect so a re-run
// (a new message, a stream ending) waits for the read it started before instead
// of piling a second one onto a stalled connection.
const polling = new Set<string>()

type Acc = Pick<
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

    const poll = async () => {
      if (state.stopped || polling.has(sessionId)) return
      polling.add(sessionId)
      try {
        // Metadata probe: `activeRun` and `messageCount` do not depend on the
        // messages, so ask for none (a server that predates `messages=omit`
        // sends the one `tail` allows). The transcript tail is fetched below
        // only when the stored count has grown.
        // Reads with the runtime state are slow; the session list publishes it for what it lists.
        const listed = listsRuntimeState(teamId, sessionId)
        const probe = await api.agentGetConversation(sessionId, teamId, {
          tail: 1,
          messages: 'omit',
          ...(listed && { runtimeState: 'omit' as const }),
        })

        if (state.stopped) return
        const current = tabsRef.current.find((tab) => tab.sessionId === sessionId)

        if (!current) return
        if (probe.runtimeState) publishRuntimeStates([[sessionId, probe.runtimeState]])
        setTabs((tabs) =>
          tabs.map((tab) =>
            tab.sessionId === sessionId
              ? {
                  ...tab,
                  timelineEvents: probe.timelineEvents,
                  promptSuggestion: probe.promptSuggestion,
                  waitingAnswers: probe.waitingAnswers,
                  workspace: probe.workspace,
                  // The backend can move the conversation to another agent (fallback, #1149).
                  ...(probe.runtimeId && {
                    agentRuntime: probe.agentRuntime,
                    runtimeId: probe.runtimeId,
                    providerConnectionId: probe.providerConnectionId,
                    runtimeLabel: probe.runtimeLabel,
                  }),
                }
              : tab,
          ),
        )
        // An open response is only a transport. It cannot override runtime state.
        // A fresh retry briefly has no backend activeRun and the runtime is idle.
        // Keep rendering its live transport; a stored failed-attempt transcript
        // must not replace it. Runtime status above is still always refreshed.
        if (shouldDeferTranscriptCatchUp(current, probe.activeRun)) return
        const activeRun = probe.activeRun
        const stoppedStreamId = stoppedRunIdsRef.current.get(sessionId)

        if (activeRun && !shouldResumeRuntimeWakeup(activeRun, stoppedStreamId)) return
        if (!activeRun || activeRun.streamId !== stoppedStreamId) {
          stoppedRunIdsRef.current.delete(sessionId)
        }

        if (activeRun) {
          const startedAt = activeRun.startedAt ? Date.parse(activeRun.startedAt) : Date.now()

          setTabs((tabs) =>
            tabs.map((tab) =>
              tab.sessionId === sessionId
                ? {
                    ...tab,
                    streaming: true,
                    connected: false,
                    streamId: activeRun.streamId,
                    attachedStreamId: activeRun.streamId,
                    streamStartedAt: Number.isFinite(startedAt) ? startedAt : Date.now(),
                    phase: null,
                    error: null,
                  }
                : tab,
            ),
          )
          void window.api
            .agentStart({
              streamId: activeRun.streamId,
              sessionId,
              teamId,
              messages: toUiMessages(current.messages),
              baseIndex: current.historyBaseIndex,
              locale: getAgentLocale(),
              url: urlRef.current,
              kubeContext: kubeContextRef.current ?? undefined,
              diagramId: getActiveDiagramId() ?? undefined,
              resume: true,
              resumeFrom: 0,
              credentialAccess: current.credentialAccess,
            })
            .catch((error: unknown) => {
              stoppedRunIdsRef.current.set(sessionId, activeRun.streamId)
              const message = error instanceof Error ? error.message : String(error)

              trackError(
                {
                  source: 'agent_stream',
                  phase: 'runtime_wakeup_resume_failed',
                  message,
                  streamId: activeRun.streamId,
                  sessionId,
                },
                error,
              )
              setTabs((tabs) =>
                tabs.map((tab) =>
                  tab.sessionId === sessionId && tab.streamId === activeRun.streamId
                    ? {
                        ...tab,
                        streaming: false,
                        streamId: null,
                        streamStartedAt: null,
                        error: message,
                      }
                    : tab,
                ),
              )
            })

          return
        }
        const revision = probe.transcriptUpdatedAt
        const contentChanged = Boolean(revision && current.historyRevision !== revision)
        const retracted =
          contentChanged &&
          Boolean(current.agentRuntime) &&
          !current.unsaved &&
          !current.error &&
          !current.queued?.length &&
          !probe.activeRun &&
          probe.messageCount < (current.historyBaseIndex ?? 0) + current.messages.length
        const tail = retracted
          ? Math.max(1, Math.min(CONVERSATION_TAIL_LIMIT, probe.messageCount))
          : wakeupTranscriptTail(
              probe.messageCount,
              current.historyBaseIndex,
              current.messages.length,
              CONVERSATION_TAIL_LIMIT,
              contentChanged,
            )

        if (tail === 0) return
        const fetched = await fetchWakeupTranscriptTail(
          () => tabsRef.current.find((tab) => tab.sessionId === sessionId),
          (requestedTail) => readTaskWindow(sessionId, teamId, requestedTail),
          tail,
          CONVERSATION_TAIL_LIMIT,
        )

        if (!fetched || state.stopped) return
        const { detail, latest } = fetched
        const serverTail = fromPersistedMessages(detail.messages)
        const currentBase = latest.historyBaseIndex ?? 0
        const serverBase = detail.messagesFirstIndex ?? 0
        const retainedPrefixCount = retracted ? 0 : Math.max(0, serverBase - currentBase)
        const messages =
          retainedPrefixCount > 0 && latest.messages.length >= retainedPrefixCount
            ? [...latest.messages.slice(0, retainedPrefixCount), ...serverTail]
            : serverTail
        // Only discard history once the server-owned tail is durable. Never trim a live,
        // unsaved or failed local run; earlier rows remain accessible through the server cursor.
        const compact =
          Boolean(latest.agentRuntime) &&
          !latest.unsaved &&
          !latest.error &&
          !latest.queued?.length &&
          !detail.activeRun &&
          serverBase + serverTail.length === detail.messageCount &&
          detail.messageCount >= currentBase + latest.messages.length &&
          historyWindowTooLarge(messages)
        const next = {
          ...latest,
          messages: compact ? serverTail : messages,
          historyBaseIndex:
            !compact && retainedPrefixCount > 0 && latest.messages.length >= retainedPrefixCount
              ? currentBase
              : serverBase,
        }

        setTabs((tabs) =>
          tabs.map((tab) => {
            if (tab.sessionId !== sessionId || tab.streaming || tab.messages !== latest.messages)
              return tab
            if (!tab.agentRuntime && !tab.slackThread)
              lastSyncedRef.current.set(sessionId, transcriptSignature(next))

            return {
              ...adoptStoredTranscript(tab, {
                messages: next.messages,
                historyBaseIndex: next.historyBaseIndex,
              }),
              historyRevision: detail.transcriptUpdatedAt,
              ...(compact || retracted ? { historyWindowFull: false } : {}),
            }
          }),
        )
      } catch (error) {
        const current = tabsRef.current.find((tab) => tab.sessionId === sessionId)

        if (
          !state.stopped &&
          isConversationUnavailable(error) &&
          current &&
          !current.streaming &&
          !current.unsaved &&
          !current.queued?.length &&
          !uploadingTabsRef.current.has(current.id)
        ) {
          forgetTaskWindow(sessionId, teamId)
          setOpeningConversation({ sessionId, title: '', unavailable: true })
          setTabs((tabs) => tabs.filter((tab) => tab.sessionId !== sessionId))
        }
        // Transient failures retry on the next poll.
      } finally {
        polling.delete(sessionId)
      }
    }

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
