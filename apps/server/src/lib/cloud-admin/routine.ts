import { config } from '@/config'
import { boundProviderConnectionId } from '@/lib/agent/db/credential-source'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { activePeriod, currentMember, sameSeat, stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { isManagedConnection } from '@/lib/managed-ai/catalog'
import { flashTariff } from '@/lib/metering/journal'

import { allowance, blocked, disabled, GLOBAL, policy } from './policy'
import { recordBlockedRoutine, reasons } from './routine-block'

import type { Incident, Policy } from './store'
import type { AgentConversation } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Allocation } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export { reasons } from './routine-block'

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
  task: Pick<AgentConversation, 'teamId' | 'userId' | 'runtimeId'> &
    Partial<Parameters<typeof boundProviderConnectionId>[0]>,
  blockedReason?: keyof typeof reasons,
) {
  const triggerId = trigger._id

  if (!config.cloud.enabled || !task.teamId || !task.runtimeId || !triggerId) return
  const { teamId, userId, runtimeId } = task
  const selected = task.sessionId
    ? await boundProviderConnectionId({ ...task, sessionId: task.sessionId })
    : task.providerConnectionId
  const managed = Boolean(selected && isManagedConnection(selected))

  if (
    managed &&
    trigger.proactive &&
    (!trigger.placementRevision || trigger.proactive.cloudApproval !== trigger.placementRevision)
  ) {
    const { pauseTrigger } = await import('@/lib/agent/trigger-executor-authorization')
    const message = 'Review Computer time and enable check-ins to use your Cloud plan.'

    await pauseTrigger(trigger, message, new Date())
    throw new AppError(409, 'routine_binding_changed', message)
  }
  const result = await cloudTransaction(async (tx) => {
    const opts = { session: tx.session }
    const { allocations } = cloudStore()
    const m = await allocations.findOne(
      { deviceId: parseLocalRuntimeId(runtimeId)?.deviceId ?? runtimeId },
      { ...opts, sort: { generation: -1 } },
    )

    if (!m) return
    if (
      m.teamId !== teamId ||
      m.userId !== userId ||
      trigger.teamId !== teamId ||
      trigger.userId !== userId
    )
      throw stale()
    if (blockedReason || !m.live || m.cleanupAfter) {
      await routineAccount(tx, m)

      return recordBlockedRoutine(tx, m, trigger, blockedReason ?? 'cloud_capacity_unavailable')
    }
    const reason = await refusal(tx, managed ? { ...m, modelPayer: 'cloud' } : m)

    return recordBlockedRoutine(tx, m, trigger, reason)
  })

  if (result)
    throw new AppError(403, result.reason, `${reasons[result.reason]} Reference ${result.ref}.`)
}
