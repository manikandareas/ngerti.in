import { holdCodeQueue } from '@/lib/agent/code-queue'
import { liveAttachment } from '@/lib/agent/db/shared'
import { getLocalActiveAgentRun } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession, requestAgentRunCancellation } from '@/lib/agent/run-store'
import { sessionReleased } from '@/lib/agent/session-released'
import { abandonPendingPreviewWaits } from '@/lib/claude-code-preview/decision-waiter'
import { OpenAbConnectError } from '@/lib/claude-code-preview/openab-acp-connect'
import { cancelConversationRuntime } from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import { leaveMeeting } from '@/lib/meetings/recall'
import { logError } from '@/lib/observability'

import { agentRunKey, agentRuns } from './run-registry'

import type { AgentRun } from './types'
import type { AgentConversation } from '@/lib/agent/db'

/**
 * Deliver a cancellation request to a locally owned run without declaring it
 * finished. The producer/runtime remains responsible for appending terminal
 * frames and releasing the run's ownership after it has actually stopped.
 */
export function signalAgentRunCancellation(run: AgentRun): boolean {
  if (run.done) return false
  run.abortController.abort()

  return true
}

/**
 * Asks the turn holding a session to stop, on whichever replica runs it. A
 * runtime-started turn holds no claim, so nothing waits behind it.
 */
export async function cancelSessionRun(
  userId: string,
  sessionId: string,
  expected?: string,
): Promise<boolean> {
  const local = getLocalActiveAgentRun(userId, sessionId, { claimsOnly: true })
  const run = local && agentRuns.get(agentRunKey(userId, local.streamId))

  if (run) return (!expected || run.streamId === expected) && signalAgentRunCancellation(run)
  const shared = await getActiveAgentRunForSession(userId, sessionId)

  return Boolean(
    shared &&
    !shared.runtimeOwned &&
    (!expected || shared.streamId === expected) &&
    (await requestAgentRunCancellation(userId, shared.streamId)),
  )
}

/**
 * A conversation's Stop. It ends what a waiting message is behind: the
 * runtime's turn, and a run the backend still holds for the session, which a
 * dropped runtime connection can leave without the other. Then the queue goes.
 * A runtime that does not answer cannot be reached by anyone, so its turn
 * ends here: nothing stays parked on its cards.
 */
export async function stopConversationTurn(
  conversation: AgentConversation,
  expected?: string,
): Promise<'requested' | 'runtime_unreachable'> {
  const { userId, sessionId } = conversation

  if (conversation.workspace?.projectId) {
    const active =
      getLocalActiveAgentRun(userId, sessionId) ??
      (await getActiveAgentRunForSession(userId, sessionId))

    await holdCodeQueue(userId, sessionId, active?.streamId)
  }
  // The call's next sentence would start the turn again, so its bot leaves.
  // Not awaited: Stop never waits on Recall.
  if (conversation.meeting)
    void leaveMeeting(conversation.meeting.botId).catch((error: unknown) => {
      logError('meeting.leave_failed', error, { session_id: sessionId })
    })
  const runStopped = await cancelSessionRun(userId, sessionId, expected)

  if (expected && !runStopped)
    throw new AppError(409, 'run_changed', 'This run has changed. Check the current work.')

  try {
    // A ready Task can be queued before it ever opens a native session.
    // Its backend claim is cancelled above; there is no attachment to signal.
    if (!liveAttachment(conversation)) return 'requested'
    await cancelConversationRuntime(
      conversation,
      expected
        ? async () => {
            const active =
              getLocalActiveAgentRun(userId, sessionId) ??
              (await getActiveAgentRunForSession(userId, sessionId))

            return !active || active.streamId === expected
          }
        : undefined,
    )

    return 'requested'
  } catch (error) {
    if (error instanceof OpenAbConnectError) {
      await abandonPendingPreviewWaits({ userId, sessionId, reason: 'turn_cancelled' }).catch(
        () => undefined,
      )

      return 'runtime_unreachable'
    }
    if (!runStopped) throw error

    return 'requested'
  } finally {
    sessionReleased(userId, sessionId)
  }
}

/** An owner stopping from detail gets the same per-run and queue rules as the chat card.
 * The current owner can still stop a private session after the originating chat closes. */
export async function stopFromDetail(conversation: AgentConversation, userId: string) {
  const { teamId, sessionId } = conversation
  const runId = conversation.claudeCodePreviewContext?.activeTurnStreamId

  const sourceId = conversation.parentSessionId
  const originId = conversation.delegation?.originId

  if (
    teamId &&
    conversation.delegation?.flow &&
    sourceId &&
    originId &&
    runId &&
    userId === conversation.userId
  ) {
    const { latestWork, resolveWorkChat } = await import('@/lib/agent/work-chat')
    const link = await latestWork({ userId, teamId, sourceId, originId, targetId: sessionId })

    if (link && (await resolveWorkChat(link))) {
      const { stopAgentThread } = await import('@/lib/agent/thread-stop')
      const result = await stopAgentThread(
        { userId, teamId, sessionId: sourceId, locale: 'en' },
        sessionId,
        { linkId: link._id, streamId: runId },
      )

      return result.nativeStop
    }
  }

  return stopConversationTurn(conversation)
}
