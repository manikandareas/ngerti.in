import { forgetTaskWindow, readTaskWindow } from '../../../lib/query/conversationWindow.ts'
import { historyWindowTooLarge } from '../../../lib/query/threadCache.ts'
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
import { toUiMessages } from './toUiMessages.ts'

import type { Acc } from './useConversationCatchUp.ts'

// Sessions with a catch-up read in flight. Held outside the effect so a re-run
// (a new message, a stream ending) waits for the read it started before instead
// of piling a second one onto a stalled connection.
const polling = new Set<string>()

function sameJsonValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!sameJsonValue(a[i], b[i])) return false

    return true
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)

  if (leftKeys.length !== rightKeys.length) return false
  for (const key of leftKeys) {
    if (!Object.hasOwn(right, key) || !sameJsonValue(left[key], right[key])) return false
  }

  return true
}

export function createConversationPoll(
  sessionId: string,
  state: { stopped: boolean },
  {
    kubeContextRef,
    lastSyncedRef,
    setTabs,
    setOpeningConversation,
    stoppedRunIdsRef,
    tabsRef,
    teamId,
    urlRef,
    uploadingTabsRef,
  }: Omit<Acc, 'activeTab' | 'visible'>,
) {
  return async () => {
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
      setTabs((tabs) => {
        let changed = false
        const nextTabs = tabs.map((tab) => {
          if (tab.sessionId !== sessionId) return tab
          const runtimeChanged = Boolean(
            probe.runtimeId &&
              (tab.agentRuntime !== probe.agentRuntime ||
                tab.runtimeId !== probe.runtimeId ||
                tab.providerConnectionId !== probe.providerConnectionId ||
                tab.runtimeLabel !== probe.runtimeLabel),
          )
          const metaChanged =
            runtimeChanged ||
            !sameJsonValue(tab.timelineEvents, probe.timelineEvents) ||
            !sameJsonValue(tab.promptSuggestion, probe.promptSuggestion) ||
            !sameJsonValue(tab.waitingAnswers, probe.waitingAnswers) ||
            !sameJsonValue(tab.workspace, probe.workspace)

          if (!metaChanged) return tab
          changed = true

          return {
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
        })

        return changed ? nextTabs : tabs
      })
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
}
