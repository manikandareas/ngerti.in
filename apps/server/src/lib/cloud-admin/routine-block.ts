import { ObjectId } from 'mongodb'

import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { writeTrigger } from '@/lib/agent/trigger-history'
import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { currentMember, sameSeat, stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'

import { openIncident } from './incidents'
import { adminStore } from './store'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Allocation } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'
import type { Operation } from '@/lib/cloud-compute/store'

export const reasons = {
  cloud_capacity_unavailable: 'The private Computer is unavailable.',
  managed_ai_exhausted: 'No AI credits remain.',
  computer_quota_reached: 'No Computer time remains.',
  usage_pending: 'Earlier usage is still pending.',
  workspace_suspended: 'Cloud work is paused.',
  billing_action_required: 'Review the Cloud allowance.',
  ai_consent_required: 'Review the current AI consent.',
}

export function routineReason(reason: string): keyof typeof reasons {
  switch (reason) {
    case 'managed_ai_exhausted':
    case 'computer_quota_reached':
    case 'usage_pending':
    case 'workspace_suspended':
    case 'billing_action_required':
    case 'ai_consent_required':
      return reason
    default:
      return 'cloud_capacity_unavailable'
  }
}

// Setup and dispatch failures follow the same no-catch-up policy as a preflight
// refusal. A changed Routine or a new team membership never inherits the notice.
export async function blockWaitingRoutine(tx: Transaction, row: Operation, code: string) {
  if (!row.trigger || !row.targetId) return
  const { teamId, userId, trigger, targetId } = row
  const opts = { session: tx.session }
  const current = await agentTriggers().findOne(
    {
      _id: new ObjectId(trigger.id),
      teamId,
      userId,
      targetSessionId: targetId,
      enabled: true,
      ...triggerConfigRevisionFilter(trigger.revision),
    },
    opts,
  )

  if (!current) return
  const machine = await cloudStore().allocations.findOne(
    { _id: row.allocationId, generation: row.generation },
    opts,
  )

  if (!machine || !sameSeat(machine, row)) return
  try {
    const { seat } = await currentMember(tx, { teamId, userId })

    if (!sameSeat(row, seat)) return
  } catch (error) {
    if (error instanceof AppError) return
    throw error
  }
  await recordBlockedRoutine(tx, machine, current, routineReason(code))
}

export async function recordBlockedRoutine(
  tx: Transaction,
  m: Allocation,
  trigger: AgentTrigger,
  reason?: keyof typeof reasons,
) {
  const triggerId = trigger._id

  if (!triggerId) throw stale()
  const { teamId, userId } = m
  const member = { teamId, userId }
  const revision = trigger.configRevision ?? 0
  const source = digest(triggerId.toHexString(), revision)
  const { holds } = cloudStore()
  const opts = { session: tx.session }
  const { notifications } = adminStore()
  const prior = await notifications.findOne(
    { ...member, _id: digest(teamId, userId, source, 'inbox') },
    opts,
  )

  if (prior && !prior.topic) return prior
  if (!reason) return
  const hold = await holds.findOne(
    {
      ...member,
      periodId: m.periodId,
      unit:
        reason === 'computer_quota_reached' || reason === 'cloud_capacity_unavailable'
          ? 'computer_seconds'
          : 'ai_nano_usd',
    },
    { ...opts, sort: { at: -1 } },
  )
  const item = await openIncident(tx, m, source, {
    kind: 'routine_blocked',
    trigger: trigger.triggerType,
    reason,
    allocationId: m._id,
    generation: m.generation,
    operationId: hold?.operationId,
    lastSuccess: trigger.lastRunAt,
    next: reason === 'cloud_capacity_unavailable' ? 'monitor' : 'review_balance',
  })
  const message = `${
    reasons[reason]
  } Review Cloud settings and re-enable the Routine to resume. Reference ${item.ref}.`
  const changed = await writeTrigger(
    {
      before: trigger,
      after: { ...trigger, enabled: false },
      by: { actorId: 'system', via: 'authorization' },
      reason: message,
    },
    async (session) => {
      const change = await agentTriggers().updateOne(
        { ...member, _id: triggerId, enabled: true, ...triggerConfigRevisionFilter(revision) },
        {
          $set: {
            enabled: false,
            executionAuthorizationStatus: 'invalid',
            executionAuthorizationCheckedAt: tx.now,
            executionAuthorizationError: message,
            updatedAt: tx.now,
            missedRunAt: tx.now,
          },
          $inc: { configRevision: 1 },
        },
        { session },
      )

      return change.modifiedCount === 1
    },
    tx.session,
  )

  if (!changed) throw stale()
  const notice = {
    ...member,
    joinedAt: m.joinedAt,
    triggerId: triggerId.toHexString(),
    ref: item.ref,
    reason,
    at: tx.now,
  }

  await notifications.insertMany(
    [
      {
        ...notice,
        _id: digest(teamId, userId, source, 'inbox'),
        kind: 'inbox',
        state: 'recorded',
      },
      { ...notice, _id: digest(teamId, userId, source, 'email'), kind: 'email', state: 'queued' },
    ],
    opts,
  )

  return notice
}
