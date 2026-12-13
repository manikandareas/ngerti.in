import { agentConversations } from './db'
import { requestProjectPreparationCancellation } from './projects/preparation'
import { logEvent } from '@/lib/observability'

import { listPendingUserMessages, takePendingUserMessages } from './pending-queue'
import { authorizeThreadDelivery } from './thread-bridge'
import { requirePeerManagement } from './bot-management'

import type { ThreadActor } from './thread-bridge'

/**
 * Stop another conversation the actor owns, as its own Stop button does. The
 * messages agents queued for it go first, or the stop would only start the
 * next of them; messages people sent stay.
 */
export async function stopAgentThread(actor: ThreadActor, threadId: string) {
  const { source, target } = await authorizeThreadDelivery({ ...actor, targetSessionId: threadId })

  await requirePeerManagement(actor, source, target)
  if (target.avatar)
    throw new Error(
      'Only the person can stop a Bot’s entire conversation. Cancel the specific work instead.',
    )
  if (target.workspace?.projectId && target.delegation?.pendingPrompt) {
    await agentConversations().updateOne(
      {
        sessionId: threadId,
        userId: actor.userId,
        teamId: actor.teamId,
        'delegation.pendingPrompt': { $exists: true },
      },
      {
        $set: { 'delegation.cancelledAt': new Date() },
        $unset: { 'delegation.pendingPrompt': '' },
      },
    )
    await requestProjectPreparationCancellation(actor.userId, 'delegation-' + threadId)
  }
  const queued = target.workspace?.projectId
    ? []
    : await listPendingUserMessages(target.userId, threadId)
  const dropped = await takePendingUserMessages(
    target.userId,
    threadId,
    queued.filter((message) => message.source === 'agent.thread'),
  )
  // Lazy so importing the tools does not pull in the route graph.
  const { stopConversationTurn } = await import('@/routes/agent/run-cancel')

  const nativeStop = await stopConversationTurn(target)

  logEvent('info', 'agent.runtime.cancel_requested', {
    auth_source: 'agent_tool',
    user_id: actor.userId,
    team_id: actor.teamId,
    source_session_id: actor.sessionId,
    session_id: threadId,
    runtime_id: target.runtimeId,
    dropped_queued_messages: dropped.length,
  })

  return {
    threadId,
    status: target.workspace?.projectId ? 'stop_requested' : 'stopped',
    nativeStop,
    droppedQueuedMessages: dropped.length,
    _links: { web: `/teams/${actor.teamId}/agent/${threadId}` },
  }
}
