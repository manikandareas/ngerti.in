import { postChannelMessage } from '@/lib/agent/channel-chat'
import { runTurn } from '@/lib/agent/conversation-turn'
import { agentConversations } from '@/lib/agent/db/shared'
import { turnRunner } from '@/lib/agent/turn-runner'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { pauseAllocation } from '@/lib/metering/stop'
import { logEvent } from '@/lib/observability'

import { failWaiting, handoff } from './handoff'
import { generationOf } from './progress'
import { operations, waiting } from './store'

import type { Operation } from './store'
import type { Allocation } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

type Delivery = NonNullable<Awaited<ReturnType<typeof handoff>>>

async function postOnce({ pending, row }: Delivery) {
  if (!pending.post) return
  const { teamId, userId, channelId: sessionId } = row

  if (!sessionId) throw stale()
  const channel = await agentConversations().findOne({ teamId, userId, sessionId, kind: 'channel' })

  if (!channel || !(await postChannelMessage(channel, pending.post, undefined, 'introduction')))
    throw stale()
}

async function deliver(job: Delivery, release: () => void) {
  const { row, pending, target } = job
  const { teamId, userId, connectionId } = row
  const { message } = pending
  const targetSessionId = target.sessionId

  if (message.chat) {
    await turnRunner.launchQueuedChatTurn(target, { ...message, chat: message.chat }, release)

    return
  }
  await postOnce(job)
  await runTurn(
    {
      userId,
      teamId,
      targetSessionId,
      trigger: message.trigger,
      providerConnectionId: connectionId,
    },
    target,
    message.source,
    [message],
  )
  release()
}

async function failed(id: string, error: unknown) {
  await cloudTransaction(async (tx) => {
    const row = await operations().findOne(
      { _id: id, runId: { $exists: false } },
      { session: tx.session },
    )

    if (!row || !['queued', 'cancel_requested'].includes(row.state)) return
    const reason = error instanceof AppError ? error.code : 'runtime_changed'

    await failWaiting(tx, row, row.selectionId && !row.dispatching ? 'chief_changed' : reason)
  })
}

async function launch(row: Operation) {
  if (!row.targetId) return
  if (row.source === 'routine' && row.streamId) {
    // The heartbeat scheduler retains its guarded turn and session claim.
    // Reserve this position for it without launching a second ordinary turn.
    try {
      await handoff(row._id)
    } catch (error) {
      await failed(row._id, error)
    }

    return
  }
  const release = await turnRunner.claimAgentRunForSession(row.userId, row.targetId)

  if (!release) return
  let released = false
  const finish = () => {
    if (!released) release()
    released = true
  }

  try {
    const delivery = await handoff(row._id)

    if (!delivery) {
      finish()

      return
    }
    await deliver(delivery, finish)
  } catch (error) {
    finish()
    await failed(row._id, error)
  }
}

function timedOut(row: Operation, now: Date) {
  return row.dispatching && row.dispatchedAt && now.getTime() - row.dispatchedAt.getTime() > 60_000
}

function waitState(tx: Transaction, row: Operation, machine: Allocation | null) {
  if (row.state === 'cancel_requested') return 'canceled'
  if (machine?.state === 'unknown') return 'reconciling'
  if (machine?.desired !== 'running' || machine.hardStop <= tx.now || row.deadline <= tx.now)
    return 'failed'
  if (machine.state === 'provisioning')
    return machine.supplierOperationId ? 'connecting' : 'preparing'
  if (machine.state === 'ready' || machine.state === 'running') {
    if (row.source === 'manual') return 'completed'
    if (timedOut(row, tx.now)) return 'failed'

    return 'queued'
  }

  return 'failed'
}

async function refresh(tx: Transaction, row: Operation, machine: Allocation | null) {
  const state = waitState(tx, row, machine)

  if (state === 'failed' || state === 'canceled') {
    await failWaiting(tx, row, 'cloud_capacity_unavailable')

    return
  }
  if (state !== row.state) {
    const deadline = state === 'queued' && machine ? machine.hardStop : row.deadline

    await operations().updateOne(
      { _id: row._id },
      { $set: { state, changedAt: tx.now, deadline } },
      { session: tx.session },
    )
  }

  return state === 'queued' ? row : undefined
}

type Scope = Pick<Operation, 'allocationId' | 'generation'>

async function advance(scope: Scope) {
  return cloudTransaction(async (tx) => {
    const opts = { session: tx.session }
    const machine = await cloudStore().allocations.findOne(
      { _id: scope.allocationId, generation: scope.generation, live: true },
      opts,
    )
    const rows = await operations()
      .find(
        {
          ...scope,
          state: { $in: [...waiting, 'cancel_requested', 'reconciling'] },
          runId: { $exists: false },
        },
        opts,
      )
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
    let first: Operation | undefined

    for (const row of rows) {
      const next = await refresh(tx, row, machine)

      first ??= next
    }
    if (machine?.state === 'provisioning') {
      const open = await operations().findOne({ ...scope, state: { $in: waiting } }, opts)

      if (!open) await pauseAllocation(tx, machine)
    }
    if (first && !first.dispatching && machine?.state === 'ready') return first
  })
}

const launches = new Map<string, Promise<void>>()

export async function pendingDispatch() {
  await Promise.all(launches.values())
}

// A committed chat on a ready machine can wake just its queue. Always select
// the oldest eligible request, including work from other sources.
export function wakeReadyQueue({ allocationId, generation }: Scope) {
  if (launches.has(allocationId)) return
  void dispatchNext({ allocationId, generation })
}

// The sweep must still advance timeouts and cancellations during a launch.
function dispatchNext(scope: Scope) {
  const { allocationId } = scope
  const next = advance(scope)

  if (!launches.has(allocationId)) {
    const dispatch = next
      .then((row) =>
        row
          ? launch(row).catch(() => {
              logEvent('error', 'cloud.dispatch_failed', { ref: row.ref })
            })
          : undefined,
      )
      .catch(() => {
        logEvent('error', 'cloud.advance_failed', { generation: scope.generation })
      })
      .finally(() => {
        launches.delete(allocationId)
      })

    launches.set(allocationId, dispatch)
  }

  return next
}

export async function sweepOperations() {
  const scopes = new Map<string, Scope>()

  for await (const row of operations().find({
    state: { $in: [...waiting, 'cancel_requested', 'reconciling'] },
    runId: { $exists: false },
  })) {
    const scope = { allocationId: row.allocationId, generation: row.generation }

    scopes.set(`${row.allocationId}:${String(row.generation)}`, scope)
  }
  for (const scope of scopes.values()) await dispatchNext(scope)
}

export async function idleComputers() {
  const { allocations } = cloudStore()

  for await (const row of allocations.find({
    state: 'ready',
    desired: 'running',
    idleUntil: { $lte: new Date() },
  })) {
    await cloudTransaction(async (tx) => {
      const machine = await allocations.findOne(
        {
          _id: row._id,
          generation: row.generation,
          state: 'ready',
          desired: 'running',
          idleUntil: { $lte: tx.now },
        },
        { session: tx.session },
      )

      if (!machine) return
      const pending = await operations().findOne(
        { ...generationOf(machine), state: { $in: waiting }, deadline: { $gt: tx.now } },
        { session: tx.session },
      )

      if (!pending) await pauseAllocation(tx, machine, machine.idleUntil)
    })
  }
}
