import { config } from '@/config'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { writeTrigger } from '@/lib/agent/trigger-history'
import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { activePeriod, currentMember, sameSeat, stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { flashTariff } from '@/lib/metering/journal'

import { openIncident } from './incidents'
import { allowance, blocked, disabled, GLOBAL, policy } from './policy'
import { adminStore } from './store'

import type { Incident, Policy } from './store'
import type { AgentConversation } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Allocation } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

const reasons = {
  managed_ai_exhausted: 'No AI credits remain.',
  computer_quota_reached: 'No Computer time remains.',
  usage_pending: 'Earlier usage is still pending.',
  workspace_suspended: 'Cloud work is paused.',
  billing_action_required: 'Review the Cloud allowance.',
  ai_consent_required: 'Review the current AI consent.',
}

async function routineAccount(tx: Transaction, m: Allocation) {
  const { accounts } = cloudStore()
  const opts = { session: tx.session }
  const member = { teamId: m.teamId, userId: m.userId }
  const { seat, legacy, consent } = await currentMember(tx, member)
  const account = await accounts.findOne({ _id: m.teamId }, opts)

  if (
    legacy ||
    account?.authority !== 'cloud' ||
    !sameSeat(seat, m) ||
    !sameSeat(account.seat, seat)
  )
    throw stale()

  return { seat, account, consent }
}

async function refusal(tx: Transaction, m: Allocation): Promise<Incident['reason']> {
  const { seat, account, consent } = await routineAccount(tx, m)
  const ai = m.modelPayer === 'cloud'
  const global = await policy(tx, GLOBAL)
  const team = await policy(tx, m.teamId)
  const service = ai ? 'ai' : 'all'

  if (
    config.cloud.stopped ||
    m.quarantinedAt ||
    account.suspended ||
    disabled(global, service, tx.now) ||
    disabled(team, service, tx.now) ||
    blocked(team, m.userId, tx.now) ||
    (ai && !config.cloud.managedAI)
  )
    return 'workspace_suspended'
  if (ai && !consent) return 'ai_consent_required'
  const period = await activePeriod(tx, seat)

  if (!period || period.frozen) return 'billing_action_required'

  return allowanceRefusal(tx, m, period._id, team)
}

async function allowanceRefusal(
  tx: Transaction,
  m: Allocation,
  periodId: string,
  team: Policy,
): Promise<Incident['reason']> {
  const ai = m.modelPayer === 'cloud'
  const member = { teamId: m.teamId, userId: m.userId }
  const opts = { session: tx.session }
  const { buckets } = cloudStore()

  for (const unit of ['ai_nano_usd', 'computer_seconds'] as const) {
    if (unit === 'ai_nano_usd' && !ai) continue
    if (unit === 'computer_seconds' && m.state !== 'paused') continue
    const b = await buckets.findOne({ ...member, periodId, unit }, opts)
    const minimum = unit === 'ai_nano_usd' ? flashTariff(0, 1, 1) : 1

    if (b && allowance(b, team) >= minimum) continue
    if (b && allowance({ ...b, held: 0 }, team) >= minimum) return 'usage_pending'

    return unit === 'ai_nano_usd' ? 'managed_ai_exhausted' : 'computer_quota_reached'
  }
}

// Run before claiming a worker, opening the session or waking the Computer.
// A blocked revision can never be retried automatically after a top-up.
export async function guardCloudRoutine(
  trigger: AgentTrigger,
  task: Pick<AgentConversation, 'teamId' | 'userId' | 'runtimeId'>,
) {
  const triggerId = trigger._id

  if (!config.cloud.enabled || !task.teamId || !task.runtimeId || !triggerId) return
  const { teamId, userId, runtimeId } = task
  const member = { teamId, userId }
  const revision = trigger.configRevision ?? 0
  const source = digest(triggerId.toHexString(), revision)
  const result = await cloudTransaction(async (tx) => {
    const opts = { session: tx.session }
    const { allocations, holds } = cloudStore()
    const m = await allocations.findOne(
      { deviceId: parseLocalRuntimeId(runtimeId)?.deviceId ?? runtimeId },
      { ...opts, sort: { generation: -1 } },
    )

    if (!m) return
    if (
      !m.live ||
      m.teamId !== teamId ||
      m.userId !== userId ||
      trigger.teamId !== teamId ||
      trigger.userId !== userId
    )
      throw stale()
    const reason = await refusal(tx, m)
    const { notifications } = adminStore()
    const prior = await notifications.findOne(
      { ...member, _id: digest(teamId, userId, source, 'inbox') },
      opts,
    )

    if (prior) return prior
    if (!reason) return
    const hold = await holds.findOne(
      {
        ...member,
        periodId: m.periodId,
        unit: reason === 'computer_quota_reached' ? 'computer_seconds' : 'ai_nano_usd',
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
      next: 'review_balance',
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
  })

  if (result)
    throw new AppError(403, result.reason, `${reasons[result.reason]} Reference ${result.ref}.`)
}
