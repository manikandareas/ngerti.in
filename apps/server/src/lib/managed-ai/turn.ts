import { randomUUID } from 'node:crypto'

import { mintLlmProxyToken } from '@/lib/agent/providers/llm-proxy-token'
import { stripTrailingSlashes } from '@/lib/agent/text-scan'
import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { closeOperation } from '@/lib/cloud-compute/progress'
import { stale } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { closeHold, markPending } from '@/lib/metering/holds'
import { activeRun, beginRun, renewRun } from '@/lib/metering/runs'
import { logError } from '@/lib/observability'

import { checkManagedPlacement } from './connection'

import type { LlmProxyTokenClaims } from '@/lib/agent/providers/llm-proxy-token'
import type { ProviderConnection } from '@/lib/agent/providers/types'
import type { Lease } from '@/lib/metering/runs'

export type ManagedTurnContext = {
  sessionId: string
  runtimeId?: string
  controller: AbortController
  background?: boolean
  messageId?: string
  directTask?: boolean
  triggerId?: string
  channelId?: string
}

// The durable lease, never this process map, authorizes spend. The map exists
// for prompt cancellation and also fails closed if this worker is restarted.
const live = new Map<string, AbortController>()

const controllers = new Map<string, AbortController>()

export function abortManagedRun(id: string) {
  controllers.get(id)?.abort()
}

async function endTurn(lease: Lease, completed: boolean) {
  await cloudTransaction(async (tx) => {
    const { runs, holds, allocations } = cloudStore()
    const opts = { session: tx.session }
    const run = await runs.findOne(
      { _id: lease.runId, worker: lease.worker, fence: lease.fence, state: 'active' },
      opts,
    )

    if (!run) return
    const unsettled = await holds
      .find({ runId: run._id, state: { $in: ['reserved', 'dispatching', 'pending'] } }, opts)
      .toArray()

    for (const hold of unsettled) {
      if (hold.state === 'reserved') await closeHold(tx, hold, { kind: 'released' })
      else await markPending(tx, hold)
    }
    const success = completed && !run.refusal && !unsettled.length && tx.now < run.expiresAt

    await closeOperation(tx, run, success)
    await runs.updateOne(
      { _id: run._id },
      { $set: { state: success ? 'completed' : 'interrupted', completedAt: tx.now } },
      opts,
    )
    await allocations.updateOne(
      {
        _id: run.allocationId,
        generation: run.generation,
        state: 'running',
        desired: 'running',
        live: true,
      },
      { $set: { state: 'ready' } },
      opts,
    )
  })
}

export async function startManagedTurn(
  connection: ProviderConnection,
  streamId: string,
  baseUrl: string,
  ctx?: ManagedTurnContext,
) {
  if (!ctx || !connection.managed || (ctx.background && !ctx.triggerId))
    throw new AppError(
      403,
      'managed_turn_required',
      'Choose an authorized private chat or Routine.',
    )
  const { controller, runtimeId, sessionId, triggerId, channelId } = ctx

  controller.signal.throwIfAborted()
  checkManagedPlacement(connection, runtimeId)
  const { generation, allocationId, revision } = connection.managed
  const { teamId, ownerId: userId, connectionId } = connection
  const worker = randomUUID()
  const result = await beginRun(
    { teamId, actorId: userId, key: digest('managed', streamId), reason: 'managed_turn' },
    {
      sessionId,
      streamId,
      messageId: ctx.messageId,
      directTask: ctx.directTask,
      triggerId,
      generation,
      allocationId,
      worker,
      revision,
      connectionId,
      channelId,
    },
  )
  const lease = { teamId, userId, runId: result.id, generation, worker, fence: result.revision }
  const cancel = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let renewal: ReturnType<typeof setInterval> | undefined
  const stop = () => {
    cancel.abort()
  }
  const release = async (completed = true) => {
    if (live.get(lease.runId) !== cancel) return
    live.delete(lease.runId)
    controllers.delete(lease.runId)
    controller.signal.removeEventListener('abort', stop)
    clearTimeout(timer)
    clearInterval(renewal)
    const succeeded = completed && !cancel.signal.aborted

    stop()
    try {
      await endTurn(lease, succeeded)
    } catch (error) {
      // A failed write stays fenced. Recovery will interrupt the expired lease.
      logError('cloud.managed.release_failed', error)
    }
  }

  live.set(lease.runId, cancel)
  controllers.set(lease.runId, controller)
  controller.signal.addEventListener('abort', stop, { once: true })
  try {
    const { run } = await cloudTransaction((tx) => activeRun(tx, lease))
    const seconds = Math.floor((run.cutoff.getTime() - Date.now()) / 1000)

    if (seconds < 1 || run.binding.consentVersion !== connection.managed.version) throw stale()
    const proxyToken = await mintLlmProxyToken({
      runId: run._id,
      teamId,
      actorId: userId,
      connectionId,
      managed: { worker, generation, fence: run.fence },
      identity: digest(run.binding, run.allocationId, run.sessionId, run.joinedAt, run.cutoff),
      allowedModels: [run.binding.model],
      ttlSec: seconds,
    })

    controller.signal.throwIfAborted()
    timer = setTimeout(
      () => {
        controller.abort()
      },
      Math.max(0, run.cutoff.getTime() - Date.now()),
    )
    let pending = false

    renewal = setInterval(() => {
      if (cancel.signal.aborted || pending) return
      pending = true
      void renewRun(lease)
        .catch(() => {
          if (!cancel.signal.aborted) controller.abort()
        })
        .finally(() => {
          pending = false
        })
    }, 15_000)

    return {
      connection,
      adapterEnv: {
        NGERTIIN_LLM_PROXY_URL: `${stripTrailingSlashes(baseUrl)}/internal/llm-proxy/managed/custom-openai`,
        NGERTIIN_LLM_PROXY_TOKEN: proxyToken,
        NGERTIIN_LLM_PROXY_MODELS: run.binding.model,
      },
      release,
    }
  } catch (error) {
    await release(false)
    throw error
  }
}

export async function managedLease(claims: LlmProxyTokenClaims) {
  const { managed, actorId: userId, teamId, runId } = claims
  const controller = live.get(runId)

  if (!managed || !controller || controller.signal.aborted || claims.participants?.length)
    throw stale()
  const lease = { ...managed, userId, teamId, runId }
  const { run } = await cloudTransaction((tx) => activeRun(tx, lease))

  if (
    run.binding.payer !== 'cloud' ||
    !run.binding.processor ||
    run.binding.connection !== claims.connectionId ||
    claims.allowedModels?.length !== 1 ||
    run.binding.model !== claims.allowedModels[0] ||
    claims.identity !==
      digest(run.binding, run.allocationId, run.sessionId, run.joinedAt, run.cutoff)
  )
    throw stale()

  return { lease, run, signal: controller.signal }
}
