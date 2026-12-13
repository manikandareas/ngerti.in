import { ObjectId } from 'mongodb'
import { AppError } from '@/lib/errors'
import { agentTriggers } from '../trigger-db'
import type { AgentConversation } from '../db/shared'
import { occurrences, authorize } from './routine-binding'
import type { ProjectDelivery, Occurrence } from './routine-binding'

export async function record(
  occ: Occurrence,
  delivery: Omit<ProjectDelivery, 'at'>,
  from: ProjectDelivery['state'][],
) {
  const data = { ...delivery, at: new Date() }

  if (
    !(
      await occurrences().updateOne(
        { _id: occ._id, state: { $in: from } },
        {
          $set: {
            state: delivery.state,
            ...(delivery.resetAt ? { resetAt: delivery.resetAt } : {}),
          },
        },
      )
    ).modifiedCount
  )
    return false
  const where = {
    _id: new ObjectId(occ.triggerId),
    configRevision: occ.revision,
    userId: occ.userId,
    teamId: occ.teamId,
  }
  const done = ['completed', 'failed', 'blocked'].includes(data.state)
  // A paused schedule must not leave an already-running delivery stuck on
  // "started". A newer occurrence, including one on the same Task, takes priority.
  const { configRevision: revision, ...owner } = where

  await agentTriggers().updateOne(
    {
      ...owner,
      $or: [
        { configRevision: revision, projectDeliveryAt: { $exists: false } },
        { configRevision: revision, projectDeliveryAt: { $lte: occ.createdAt } },
        ...(done && from.includes('started')
          ? [
              {
                projectDeliveryAt: occ.createdAt,
                'projectDelivery.state': 'started' as const,
                'projectDelivery.sessionId': occ.sessionId,
              },
            ]
          : []),
      ],
    },
    {
      $set: {
        projectDelivery: data,
        projectDeliveryAt: occ.createdAt,
        ...(data.state === 'blocked' ? { missedRunAt: data.at } : {}),
      },
    },
  )
  if (done && occ.stamp.kind === 'scheduled') {
    const trigger = await agentTriggers().findOne({
      ...where,
      enabled: true,
      onceAt: { $exists: true },
    })

    if (trigger) {
      const { writeTrigger } = await import('../trigger-history')

      await writeTrigger(
        {
          before: trigger,
          after: { ...trigger, enabled: false },
          by: { actorId: 'system', via: 'routine_complete' },
        },
        async (session) =>
          (
            await agentTriggers().updateOne(
              { ...where, enabled: true },
              { $set: { enabled: false, updatedAt: new Date() }, $inc: { configRevision: 1 } },
              { session },
            )
          ).modifiedCount > 0,
      )
    }
  }

  return true
}
export function failure(reason: unknown) {
  if (reason instanceof AppError) {
    if (reason.code === 'routine_queue_held') return 'Stopped. Run again when the Task is ready.'
    if (reason.code === 'routine_usage_limit')
      return 'The selected agent has reached its usage limit.'
  }

  return 'Review the original Task, Computer access and selected connection.'
}

export async function projectOccurrenceForTurn(id: string, target: AgentConversation) {
  const occ = await occurrences().findOne({
    _id: id,
    sessionId: target.sessionId,
    userId: target.userId,
    teamId: target.teamId,
    state: { $in: ['preparing', 'queued', 'started'] },
  })

  if (!occ) return null
  try {
    const { binding, limit } = await authorize(occ, true)

    if (limit)
      throw new AppError(
        409,
        'routine_usage_limit',
        'The selected agent has reached its usage limit.',
      )
    if (
      !(await record(occ, { state: 'started', sessionId: occ.sessionId }, ['preparing', 'queued']))
    )
      return null

    return { trigger: occ.stamp, providerConnectionId: binding.providerConnectionId }
  } catch (reason) {
    await record(occ, { state: 'blocked', reason: failure(reason) }, ['preparing', 'queued'])

    return null
  }
}

export async function settleProjectOccurrence(
  id: string,
  state: 'queued' | 'completed' | 'failed',
) {
  const occ = await occurrences().findOne({ _id: id })

  if (occ)
    await record(
      occ,
      { state, sessionId: occ.sessionId },
      state === 'failed' ? ['queued', 'started'] : ['started'],
    )
}
