import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { closeMovedSession } from '@/lib/claude-code-preview/conversation-runtime-move'
import { agentConversations, agentMessages } from '../db/shared'
import { updateConversationSettings } from '../db/settings-history'
import { claimAgentRunForSession } from '../run-admission'
import { currentPick } from '../thread-runtime'
import { acquireCheckoutLease } from './checkout-leases'
import { selectCheckoutRepository } from './repositories'
import { sameCheckout } from './restores'
import { applyRewind, verifyRewind, compensateRewind, rewindReceipt } from './rewind-checkpoint'
import { requireTaskCheckout } from './task-binding'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'
import {
  history,
  owner,
  changed,
  incomplete,
  result,
  assertIdle,
  assertIsolated,
  projectHistory,
} from './history-preview'
import type { Operation } from './history-preview'

async function transition(scope: ProjectScope, row: Operation, task: AgentConversation) {
  const now = new Date()

  await withTransaction(async (session) => {
    // Dropping the native session changes where the effective settings come from.
    const stored = await updateConversationSettings(
      {
        ...owner(scope, row.sessionId),
        projectRecoveryId: row._id,
        messageCount: row.messageCount,
        runtimeId: row.checkout.runtimeId,
        'workspace.path': row.checkout.path,
        'inputRequests.status': { $ne: 'open' },
      },
      {
        $set: {
          initialSessionConfig: currentPick(task),
          projectHistory: {
            mode: row.mode,
            operationId: row._id,
            turns: row.turns,
            changedAt: now,
          },
          transcriptUpdatedAt: now,
          lastActiveAt: now,
        },
        $unset: {
          projectRecoveryId: '',
          claudeCodePreview: '',
          claudeCodePreviewContext: '',
          claudeCodePreviewWorkLost: '',
          compactionSummary: '',
          compactionMessageCount: '',
        },
      },
      { actorId: scope.ownerId, via: 'session_lost' },
      session,
    )

    if (!stored.matchedCount) throw changed()
    if (row.mode !== 'restart')
      await agentMessages().updateMany(
        { userId: scope.ownerId, sessionId: row.sessionId, index: { $gte: row.from } },
        { $set: { excludedFromContext: true } },
        { session },
      )
    const done = await history().updateOne(
      { _id: row._id, ...scope, state: 'applying' },
      { $set: { state: 'complete', changedAt: now } },
      { session },
    )

    if (!done.matchedCount) throw changed()
  })
  closeMovedSession(scope.teamId, row.sessionId)
}

export async function applyHistory(scope: ProjectScope, sessionId: string, operationId: string) {
  const query = { ...scope, sessionId, _id: operationId }
  const row = await history().findOne(query)

  if (!row) throw new AppError(404, 'project_history_missing', 'History operation not found.')
  if (row.state === 'complete' || row.state === 'cancelled') return result(row)
  const release = await claimAgentRunForSession(scope.ownerId, sessionId, true)

  if (!release) throw new AppError(409, 'task_busy', 'Wait for the current turn to finish.')
  const filter = owner(scope, sessionId)
  let lease: Awaited<ReturnType<typeof acquireCheckoutLease>> | undefined
  let unresolved = row.state !== 'preview'

  try {
    const { task, checkout } = await requireTaskCheckout(scope, sessionId)

    if (
      !sameCheckout(checkout, row.checkout) ||
      task.runtimeId !== row.checkout.runtimeId ||
      task.avatar ||
      task.kind === 'channel'
    )
      throw changed()
    if (!unresolved) {
      const last = await agentMessages().findOne(
        { sessionId, userId: scope.ownerId },
        { sort: { index: -1 }, projection: { messageId: 1 } },
      )

      if (
        row.createdAt.getTime() < Date.now() - 600_000 ||
        task.messageCount !== row.messageCount ||
        last?.messageId !== (row.lastId ?? undefined) ||
        task.projectHistory?.operationId !== (row.priorId ?? undefined) ||
        task.archivedAt ||
        task.projectRecoveryId
      )
        throw changed()
    } else if (task.projectRecoveryId !== operationId) throw changed()
    await assertIdle(task, scope)
    if (row.mode === 'files') {
      lease = await acquireCheckoutLease(scope, checkout, 'mutation', operationId)
      await assertIsolated(scope, checkout)
      for (const point of row.checkpoints) {
        if (
          !sameCheckout(
            point.checkout,
            selectCheckoutRepository(checkout, point.checkout.selectedRepository),
          )
        )
          throw changed()
        if (!unresolved) await verifyRewind(scope, point, 'before')
      }
    }
    if (!unresolved) {
      await withTransaction(async (session) => {
        const held = await agentConversations().updateOne(
          {
            ...filter,
            projectRecoveryId: { $exists: false },
            messageCount: row.messageCount,
            runtimeId: checkout.runtimeId,
            'workspace.path': checkout.path,
            'projectHistory.operationId': row.priorId ?? { $exists: false },
            $or: [
              { runtimeOperation: { $exists: false } },
              { 'runtimeOperation.expiresAt': { $lte: new Date() } },
            ],
          },
          { $set: { projectRecoveryId: operationId } },
          { session },
        )

        if (!held.modifiedCount) throw changed()
        const claimed = await history().updateOne(
          { ...query, state: 'preview' },
          { $set: { state: 'applying' } },
          { session },
        )

        if (!claimed.matchedCount) throw changed()
      })
      unresolved = true
    }
    try {
      if (row.state === 'compensating' || row.state === 'recovery') throw incomplete()
      for (const point of row.checkpoints) {
        await lease!.assertHeld()
        if (row.state === 'preview') await applyRewind(scope, point)
        else {
          const prior = await rewindReceipt(scope, point.operationId)

          if (prior?.status !== 'succeeded') throw incomplete()
          await verifyRewind(scope, point, 'after')
        }
      }
      await lease?.assertHeld()
      if (lease) {
        await assertIsolated(scope, checkout)
        for (const point of row.checkpoints) await verifyRewind(scope, point, 'after')
      }
      await transition(scope, row, task)
      unresolved = false

      return result({ ...row, state: 'complete' })
    } catch (error) {
      // The database commit might have succeeded even if its reply was lost.
      const current = await history().findOne(query)

      if (current?.state === 'complete') {
        unresolved = false

        return result(current)
      }
      const rolling = await history().updateOne(
        { ...query, state: { $in: ['applying', 'compensating', 'recovery'] } },
        { $set: { state: 'compensating' } },
      )

      if (!rolling.matchedCount) throw incomplete()
      if (
        !(await compensateRewind(scope, row.checkpoints, async () => {
          await lease?.assertHeld()
        }))
      ) {
        await history().updateOne(
          { ...query, state: 'compensating' },
          { $set: { state: 'recovery' } },
        )
        throw incomplete()
      }
      await withTransaction(async (session) => {
        await history().updateOne(
          { ...query, state: 'compensating' },
          { $set: { state: 'cancelled', changedAt: new Date() } },
          { session },
        )
        await agentConversations().updateOne(
          { ...filter, projectRecoveryId: operationId },
          { $unset: { projectRecoveryId: '' } },
          { session },
        )
      })
      unresolved = false
      if (row.state !== 'preview') return result({ ...row, state: 'cancelled' })
      throw error
    }
  } finally {
    try {
      if (unresolved) await lease?.unknown()
      else await lease?.release()
    } finally {
      release()
    }
  }
}

export {
  historyPreviewInput,
  historyApplyInput,
  rewindFinished,
  projectHistory,
  previewHistory,
} from './history-preview'
