import { randomUUID } from 'node:crypto'
import { ObjectId } from 'mongodb'
import { AppError } from '@/lib/errors'
import { codeQueue } from '../code-queue'
import { credentialSource } from '../db/credential-source'
import { agentTriggers } from '../trigger-db'
import { requireTaskCheckout } from './task-binding'
import type { AgentConversation } from '../db/shared'
import type { AgentTrigger } from '../trigger-db'
import type { ConversationTriggerRun } from '../conversation-trigger-run'
import { occurrences, hash, unavailable, authorize } from './routine-binding'
import type { Occurrence } from './routine-binding'
import { record, failure } from './routine-occurrence'

type Dispatch = (
  target: AgentConversation,
  occurrenceId: string,
) => Promise<{ run: Promise<unknown> }>
export async function deliverProjectRoutine(
  trigger: AgentTrigger,
  stamp: ConversationTriggerRun,
  deliver: Dispatch,
  retryId?: string,
) {
  const binding = trigger.projectBinding

  if (
    !trigger._id ||
    !binding ||
    !trigger.teamId ||
    !trigger.targetSessionId ||
    !trigger.enabled ||
    !stamp.fireId
  )
    throw unavailable()
  if (binding.continueAtReset && stamp.kind !== 'scheduled')
    throw new AppError(
      409,
      'usage_reset_scheduled',
      'This continuation can only run once at the confirmed reset time.',
    )
  const sourceId = trigger.targetSessionId
  const _id = hash(JSON.stringify([stamp.id, stamp.kind, stamp.fireId]))
  const previous = async () => ({
    sessionId: (await occurrences().findOne({ _id }))?.sessionId ?? sourceId,
    run: Promise.resolve(),
  })
  let occ: Occurrence

  if (retryId) {
    if (_id !== retryId) throw unavailable()
    const resumed = await occurrences().findOneAndUpdate(
      { _id, state: 'waiting', resetAt: { $lte: new Date() }, revision: trigger.configRevision },
      { $set: { state: 'preparing' } },
      { returnDocument: 'after' },
    )

    if (!resumed) return previous()
    occ = resumed
  } else {
    const current = await codeQueue(trigger.userId, sourceId)

    occ = {
      _id,
      userId: trigger.userId,
      teamId: trigger.teamId,
      triggerId: stamp.id,
      stamp,
      sourceId,
      revision: trigger.configRevision ?? 0,
      createdAt: new Date(),
      state: 'preparing',
      sessionId: binding.target === 'current' ? sourceId : randomUUID(),
      stopSequence: current?.stopSequence ?? 0,
    }
    try {
      await occurrences().insertOne(occ)
    } catch (reason) {
      if ((reason as { code?: number }).code === 11000) return previous()
      throw reason
    }
  }
  try {
    const { scope, limit, task, quota } = await authorize(occ, false)

    if (limit) {
      const resetAt = limit.resetsAt ? new Date(limit.resetsAt) : undefined

      if (
        binding.resumeAtReset &&
        binding.accountKey &&
        !retryId &&
        stamp.kind === 'scheduled' &&
        resetAt &&
        resetAt.getTime() > Date.now()
      ) {
        await record(occ, { state: 'waiting', resetAt }, ['preparing'])
        await (await import('../trigger-scheduler')).scheduleUsageReset(_id, resetAt)

        return { sessionId: sourceId, run: Promise.resolve() }
      }
      throw new AppError(
        409,
        'routine_usage_limit',
        'The selected agent has reached its usage limit.',
      )
    }
    if (retryId && (!quota?.windows?.length || !quota.available || !binding.accountKey))
      throw unavailable()
    let destination = task

    if (binding.target === 'new-worktree') {
      const { createProjectFork } = await import('./forks')
      const credentials = (await credentialSource(task)).credentialAccess

      await createProjectFork(
        scope,
        sourceId,
        {
          forkSessionId: occ.sessionId,
          kind: 'fork',
          selectionOnly: true,
          selection: { mode: 'worktree' },
        },
        { title: trigger.name, credentials },
      )
      destination = (await requireTaskCheckout(scope, occ.sessionId)).task
      const childWorkspaceId = destination.workspace?.workspaceId

      if (!childWorkspaceId || childWorkspaceId === binding.workspaceId) throw unavailable()
      await occurrences().updateOne({ _id, state: 'preparing' }, { $set: { childWorkspaceId } })
    }
    const result = await deliver(destination, _id)

    await record(occ, { state: 'queued', sessionId: occ.sessionId }, ['preparing'])

    return { sessionId: occ.sessionId, run: result.run }
  } catch (reason) {
    await record(occ, { state: 'blocked', reason: failure(reason) }, ['preparing', 'waiting'])
    throw new AppError(409, 'project_routine_blocked', failure(reason))
  }
}

export async function resumeUsageOccurrence(id: string) {
  const occ = await occurrences().findOne({ _id: id, state: 'waiting' })

  if (!occ) return
  const trigger = await agentTriggers().findOne({
    _id: new ObjectId(occ.triggerId),
    enabled: true,
    configRevision: occ.revision,
    userId: occ.userId,
    teamId: occ.teamId,
  })

  if (!trigger || occ.stamp.kind !== 'scheduled') {
    await record(occ, { state: 'blocked', reason: 'Schedule changed.' }, ['waiting'])

    return
  }
  const { fireTrigger } = await import('../trigger-executor')
  const { run } = await fireTrigger(trigger, undefined, {
    runKind: 'scheduled',
    fireId: occ.stamp.fireId,
    retryId: id,
  })

  await run
}

export { bindProjectRoutine } from './routine-binding'

export type { ProjectRoutineBinding, ProjectDelivery } from './routine-binding'

export { projectOccurrenceForTurn, settleProjectOccurrence } from './routine-occurrence'
