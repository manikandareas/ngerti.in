import { randomUUID } from 'node:crypto'
import { agentConversations } from '../db/shared'
import { claimAgentRunForSession } from '../run-admission'
import { AppError } from '@/lib/errors'
import { assertTaskIdle } from './task-idle'
import { runSettleActions } from './actions'
import { requireTaskCheckout } from './task-binding'
import { requireProject } from './store'

// Pending work is durable. The grace period also lets a second window undo the
// change before we lock the checkout or dispatch any cleanup commands.
const settlementGraceMs = 10_000
let sweepingSettlements = false

export async function sweepSettlements() {
  if (sweepingSettlements) return
  sweepingSettlements = true
  try {
    const due = await agentConversations()
      .find(
        {
          'projectOrganization.settlementStatus': 'pending',
          'projectOrganization.settledAt': { $lte: new Date(Date.now() - settlementGraceMs) },
          'projectSettlementActions.0': { $exists: true },
          archivedAt: { $exists: false },
          $or: [
            { runtimeOperation: { $exists: false } },
            { 'runtimeOperation.expiresAt': { $lte: new Date() } },
          ],
        },
        { projection: { _id: 1, userId: 1, teamId: 1, sessionId: 1, projectOrganization: 1 } },
      )
      .limit(20)
      .toArray()

    for (const task of due) {
      if (!task.teamId || !task.projectOrganization?.settledAt) continue
      const release = await claimAgentRunForSession(task.userId, task.sessionId, true)

      if (!release) continue
      const token = randomUUID()
      const filter = {
        _id: task._id,
        'projectOrganization.settledAt': task.projectOrganization.settledAt,
        'projectOrganization.settlementStatus': 'pending' as const,
        archivedAt: { $exists: false },
      }

      try {
        const locked = await agentConversations().findOneAndUpdate(
          {
            ...filter,
            $or: [
              { runtimeOperation: { $exists: false } },
              { 'runtimeOperation.expiresAt': { $lte: new Date() } },
            ],
          },
          { $set: { runtimeOperation: { token, expiresAt: new Date(Date.now() + 5 * 60_000) } } },
          { returnDocument: 'after' },
        )

        if (!locked) continue
        const scope = { ownerId: task.userId, teamId: task.teamId }
        let status: 'failed' | 'ready' = 'failed'

        try {
          await assertTaskIdle(locked)
          const { checkout } = await requireTaskCheckout(scope, task.sessionId)
          const project = await requireProject(scope, checkout.projectId!)
          const actions = project.settings.actions?.filter((action) => action.runOnSettle)

          if (
            !actions?.length ||
            JSON.stringify(actions) !== JSON.stringify(locked.projectSettlementActions)
          )
            throw new AppError(
              409,
              'settlement_changed',
              'Review the updated project actions before settling.',
            )
          await runSettleActions(
            scope,
            checkout,
            task.sessionId + ':' + task.projectOrganization.settledAt.toISOString(),
            actions,
          )
          status = 'ready'
        } catch (error) {
          if (error instanceof AppError && error.code === 'task_busy') continue
        }
        await agentConversations().updateOne(
          { ...filter, 'runtimeOperation.token': token },
          {
            $set: { 'projectOrganization.settlementStatus': status },
            $inc: { 'projectOrganization.revision': 1 },
          },
        )
      } finally {
        release()
        await agentConversations().updateOne(
          { _id: task._id, 'runtimeOperation.token': token },
          { $unset: { runtimeOperation: '' } },
        )
      }
    }
  } finally {
    sweepingSettlements = false
  }
}
