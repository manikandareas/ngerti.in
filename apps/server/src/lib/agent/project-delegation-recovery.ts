import { agentConversations, getConversationBySessionId } from './db'
import { delegationThreadId, deliverDelegation } from './thread-bridge'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'

export async function markProjectDelegationAccepted(
  userId: string,
  teamId: string,
  sessionId: string,
  status: 'started' | 'queued',
) {
  await agentConversations().updateOne(
    {
      sessionId,
      userId,
      teamId,
      'delegation.pendingPrompt': { $exists: true },
    },
    {
      $unset: { 'delegation.pendingPrompt': '' },
      $set: { 'delegation.dispatchAcceptedAt': new Date(), 'delegation.dispatchStatus': status },
    },
  )
}

/** Reuse the existing durable delivery id; never create another Task or assume
 * that a prompt reached the native runtime. Only ready preparations qualify. */
export async function recoverProjectDelegations() {
  const tasks = await agentConversations()
    .find({
      'delegation.ready': true,
      'delegation.cancelledAt': { $exists: false },
      'delegation.pendingPrompt': { $exists: true },
      'workspace.projectId': { $exists: true },
      archivedAt: { $exists: false },
      lastActiveAt: { $lt: new Date(Date.now() - 15_000) },
    })
    .limit(50)
    .toArray()

  for (const task of tasks) {
    const request = task.delegation

    if (!request?.pendingPrompt || !task.parentSessionId || !task.teamId) continue
    try {
      const actor = {
        userId: task.userId,
        teamId: task.teamId,
        sessionId: task.parentSessionId,
        locale: task.metadata?.locale ?? 'en',
      }
      const parent = await getConversationBySessionId(actor.sessionId)

      if (
        !parent ||
        parent.archivedAt ||
        parent.userId !== task.userId ||
        parent.teamId !== task.teamId ||
        delegationThreadId(actor, request.requestId) !== task.sessionId ||
        !(await getTeamMembership(task.userId, task.teamId))
      )
        continue
      const latest = await getConversationBySessionId(task.sessionId)

      if (!latest?.delegation?.pendingPrompt || latest.delegation.cancelledAt) continue
      await deliverDelegation(actor, parent, latest, request.pendingPrompt)
    } catch (error) {
      logError('agent.project_delegation.recovery_failed', error, { session_id: task.sessionId })
    }
  }
}
