import { randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { digest, mutate } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { admission } from '@/lib/cloud-admin/policy'
import { adminStore } from '@/lib/cloud-admin/store'
import { verifyConnection } from '@/lib/entitlements/model'
import { authorize, currentMember, sameSeat, stale, unavailable } from '@/lib/entitlements/scope'
import { AI_CONSENT_VERSION } from '@/lib/identity/ai-consent'

import { allocationFor } from './allocations'
import { requireManagedCredit } from './holds'

import type { Change } from '@/lib/billing/mutation'
import type { Allocation, Member, Run } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

const TURN_MS = 45 * 60_000
const LEASE_MS = 60_000

// Fixture IDs live outside the editable provider catalog. They can never be
// resolved into an upstream key, endpoint or legacy runtime by this module.
async function binding(
  tx: Transaction,
  machine: Allocation,
  sessionId: string,
): Promise<Run['binding']> {
  const { teamId, userId } = machine

  if (machine.modelPayer === 'none') throw stale()
  const chat = await agentConversations().findOneAndUpdate(
    {
      sessionId,
      teamId,
      userId,
      runtimeId: machine.deviceId,
      archivedAt: { $exists: false },
      kind: { $ne: 'channel' },
      generalAccess: 'none',
      'participantIds.0': { $exists: false },
      'claudeCodePreviewContext.activeChannelId': { $exists: false },
      'claudeCodePreviewContext.sharedChannel': { $ne: true },
      runtimeMigration: { $exists: false },
      runtimeOperation: { $exists: false },
      parentSessionId: { $exists: false },
    },
    { $set: { cloudFence: randomUUID() } },
    {
      session: tx.session,
      projection: { providerConnectionId: 1, settingsRevision: 1, chiefRevision: 1 },
    },
  )

  if (!chat?.providerConnectionId) throw unavailable()
  const connection = chat.providerConnectionId
  const revision = chat.settingsRevision ?? 0
  const chief = chat.chiefRevision === undefined ? {} : { chiefRevision: chat.chiefRevision }

  if (machine.modelPayer === 'cloud') {
    if (connection !== 'cloud-fixture:flash-v1') throw stale()

    return {
      connection,
      revision,
      ...chief,
      credentialVersion: 1,
      payer: 'cloud',
      model: 'flash-v1',
      consentVersion: AI_CONSENT_VERSION,
    }
  }
  if (machine.connection?.id !== connection) throw stale()
  await verifyConnection(tx, machine)

  return {
    connection,
    revision,
    ...chief,
    credentialVersion: machine.connection.version,
    payer: 'customer',
    model: machine.connection.model,
  }
}

type RunInput = {
  sessionId: string
  allocationId: string
  generation: number
  worker: string
  revision: number
}

export function beginRun(change: Change, input: RunInput) {
  const { sessionId, allocationId, generation, worker, revision } = input
  const member = { teamId: change.teamId, userId: change.actorId }

  return mutate(
    change,
    'run',
    [sessionId, allocationId, generation, worker, revision],
    async (tx) => {
      const { session, now } = tx
      const { accounts, runs, allocations } = cloudStore()
      const machine = await allocationFor(tx, member, allocationId, generation)
      const { account, period, seat } = await authorize(tx, member, revision, machine.modelPayer)

      if (
        !worker ||
        machine.state !== 'ready' ||
        machine.desired !== 'running' ||
        !sameSeat(machine, seat) ||
        machine.revision !== revision ||
        machine.periodId !== period._id ||
        machine.hardStop <= now
      )
        throw stale()
      if (
        machine.quarantinedAt ||
        (await adminStore().drains.findOne({ _id: digest(worker), active: true }, { session }))
      )
        throw stale()
      await admission(tx, seat, machine.modelPayer === 'cloud' ? 'ai' : 'all', 'begin_run')
      const selected = await binding(tx, machine, sessionId)

      if (selected.payer === 'cloud') await requireManagedCredit(tx, period)
      const cutoff = new Date(
        Math.min(now.getTime() + TURN_MS, machine.hardStop.getTime(), period.end.getTime()),
      )
      const run: Run = {
        ...seat,
        _id: randomUUID(),
        sessionId,
        actorId: member.userId,
        allocationId,
        generation,
        periodId: period._id,
        revision,
        fence: account.fence + 1,
        worker,
        startedAt: now,
        cutoff,
        expiresAt: new Date(Math.min(now.getTime() + LEASE_MS, cutoff.getTime())),
        state: 'active',
        binding: selected,
        spent: 0,
      }

      await accounts.updateOne({ _id: account._id }, { $inc: { fence: 1 } }, { session })
      await allocations.updateOne(
        { _id: allocationId },
        { $set: { state: 'running' } },
        { session },
      )
      await runs.insertOne(run, { session })

      return { id: run._id, revision: run.fence }
    },
    async (tx) => {
      await currentMember(tx, member)
    },
  )
}

export type Lease = Member & { runId: string; worker: string; fence: number; generation: number }

export async function activeRun(tx: Transaction, lease: Lease) {
  const { runId, teamId, userId, fence, generation, worker } = lease
  const run = await cloudStore().runs.findOneAndUpdate(
    {
      _id: runId,
      teamId,
      userId,
      fence,
      generation,
      worker,
      state: 'active',
      expiresAt: { $gt: tx.now },
    },
    { $set: { admissionFence: randomUUID() } },
    { session: tx.session },
  )

  if (!run) throw stale()
  const { seat, period } = await authorize(tx, run, run.revision, run.binding.payer)
  const machine = await allocationFor(tx, seat, run.allocationId, generation)

  if (
    !sameSeat(run, seat) ||
    !sameSeat(machine, seat) ||
    machine.state !== 'running' ||
    machine.quarantinedAt ||
    machine.desired !== 'running' ||
    machine.revision !== run.revision ||
    run.periodId !== period._id ||
    run.actorId !== userId ||
    digest(await binding(tx, machine, run.sessionId)) !== digest(run.binding)
  )
    throw stale()

  return { run, period }
}

export function renewRun(lease: Lease) {
  return cloudTransaction(async (tx) => {
    const { run } = await activeRun(tx, lease)
    const expiresAt = new Date(Math.min(tx.now.getTime() + LEASE_MS, run.cutoff.getTime()))

    await cloudStore().runs.updateOne(
      { _id: run._id },
      { $set: { expiresAt } },
      { session: tx.session },
    )

    return expiresAt
  })
}

export function finishRun(lease: Lease) {
  return cloudTransaction(async (tx) => {
    const { runs, holds, allocations } = cloudStore()
    const { session } = tx
    const { run } = await activeRun(tx, lease)

    if (
      await holds.findOne(
        { runId: run._id, state: { $in: ['reserved', 'dispatching', 'pending'] } },
        { session },
      )
    )
      throw stale()
    await runs.updateOne(
      { _id: run._id },
      { $set: { state: 'completed', completedAt: tx.now } },
      { session },
    )
    await allocations.updateOne(
      { _id: run.allocationId },
      { $set: { state: 'ready' } },
      { session },
    )
  })
}
