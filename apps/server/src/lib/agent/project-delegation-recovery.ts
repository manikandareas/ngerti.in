import { getSessionBypass, initializeSessionBypass } from './auto-mode/store'
import { agentConversations, getConversationBySessionId } from './db'
import { workLinks } from './work-binding'
import { delegationThreadId, deliverDelegation } from './thread-bridge'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'

/** Reuse the existing durable delivery id; never create another Task or assume
 * that a prompt reached the native runtime. Inherited Flow settings are already
 * stamped on the shell. An explicit model selection requires a deliberate retry. */
export async function recoverProjectDelegations() {
  const tasks = await agentConversations()
    .find({
      'delegation.cancelledAt': { $exists: false },
      'delegation.pendingPrompt': { $exists: true },
      $or: [
        { 'workspace.projectId': { $exists: true }, 'delegation.ready': true },
        { 'delegation.flow': true, 'delegation.ready': true },
        { 'delegation.flow': true, 'delegation.inherited': true },
      ],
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
      if (request.flow) {
        const link = await workLinks().findOne({
          userId: task.userId,
          teamId: task.teamId,
          sourceId: actor.sessionId,
          targetId: task.sessionId,
          action: 'create',
        })

        if (
          link?.failedAt ||
          task.workStop ||
          !parent.avatar ||
          (request.inherited && parent.runtimeId !== task.runtimeId)
        )
          continue
        if (!request.ready && request.inherited) {
          await initializeSessionBypass(
            task.sessionId,
            task.userId,
            await getSessionBypass(parent.sessionId, task.userId),
          )
          await agentConversations().updateOne(
            {
              userId: task.userId,
              teamId: task.teamId,
              sessionId: task.sessionId,
              'delegation.cancelledAt': { $exists: false },
              'delegation.pendingPrompt': request.pendingPrompt,
            },
            { $set: { 'delegation.ready': true } },
          )
        }
      }
      const latest = await getConversationBySessionId(task.sessionId)

      if (!latest?.delegation?.pendingPrompt || latest.delegation.cancelledAt) continue
      await deliverDelegation(actor, parent, latest, request.pendingPrompt)
    } catch (error) {
      logError('agent.project_delegation.recovery_failed', error, { session_id: task.sessionId })
    }
  }
}

export { markProjectDelegationAccepted } from './project-delegation-status'
