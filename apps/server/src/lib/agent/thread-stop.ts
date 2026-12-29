import { AppError } from '@/lib/errors'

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
export async function stopAgentThread(
  actor: ThreadActor,
  threadId: string,
  expected?: { linkId: string; streamId?: string },
) {
  const { source, target } = await authorizeThreadDelivery({ ...actor, targetSessionId: threadId })

  await requirePeerManagement(actor, source, target)
  if (target.avatar)
    throw new Error(
      'Only the person can stop a Bot’s entire conversation. Cancel the specific work instead.',
    )
  const scope = { sessionId: threadId, userId: actor.userId, teamId: actor.teamId }
  let workStop: typeof target.workStop

  if (target.delegation?.flow || expected) {
    const { latestWork, resolveWorkChat } = await import('./work-chat')
    const { activeRunForSession } = await import('./run-admission')
    const originId = expected
      ? target.delegation?.originId
      : source.claudeCodePreviewContext?.activeChannelId
    const link =
      originId &&
      (await latestWork({ ...scope, originId, targetId: threadId, sourceId: actor.sessionId }))
    const current = link && (await resolveWorkChat(link))
    const active = await activeRunForSession(actor.userId, threadId)

    if (
      !link ||
      !current ||
      !target.delegation?.flow ||
      (active && (active.actorUserId !== actor.userId || active.deferredHeartbeat)) ||
      (expected && (link._id !== expected.linkId || active?.streamId !== expected.streamId))
    )
      throw new AppError(409, 'run_changed', 'This run has changed. Check the current work.')
    if (
      !active &&
      !target.delegation.pendingPrompt &&
      !(await listPendingUserMessages(target.userId, threadId)).some(
        (message) => message.source === 'agent.thread',
      )
    )
      throw new AppError(409, 'run_changed', 'There is no active run to stop.')
    workStop = { linkId: link._id, streamId: active?.streamId, at: new Date(), state: 'requested' }
    await agentConversations().updateOne(scope, { $set: { workStop } })
  }
  if (target.delegation?.pendingPrompt) {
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
    if (target.workspace?.projectId)
      await requestProjectPreparationCancellation(actor.userId, `delegation-${threadId}`)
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

  const nativeStop =
    workStop && !workStop.streamId
      ? 'queued_only'
      : await stopConversationTurn(target, workStop?.streamId)

  if (workStop) {
    const { probeExecutionState } =
      await import('@/lib/claude-code-preview/session-execution-state')
    const native =
      nativeStop === 'requested' ? await probeExecutionState(target, 1_500).catch(() => null) : null
    const confirmed =
      nativeStop === 'queued_only'
        ? dropped.length > 0 || Boolean(target.delegation?.pendingPrompt)
        : native?.state === 'idle' && native.actions?.cancel === false

    if (confirmed || nativeStop === 'runtime_unreachable' || !native)
      await agentConversations().updateOne(
        { ...scope, 'workStop.linkId': workStop.linkId, 'workStop.at': workStop.at },
        { $set: { 'workStop.state': confirmed ? 'stopped' : 'unconfirmed' } },
      )
  }

  logEvent('info', 'agent.runtime.cancel_requested', {
    auth_source: expected ? 'linked_work' : 'agent_tool',
    user_id: actor.userId,
    team_id: actor.teamId,
    source_session_id: actor.sessionId,
    session_id: threadId,
    runtime_id: target.runtimeId,
    dropped_queued_messages: dropped.length,
  })

  return {
    threadId,
    status: target.workspace?.projectId || workStop ? 'stop_requested' : 'stopped',
    nativeStop,
    droppedQueuedMessages: dropped.length,
    queuedFollowUps: queued.filter((message) => Boolean(message.chat)).length,
    _links: { web: `/teams/${actor.teamId}/agent/${threadId}` },
  }
}
