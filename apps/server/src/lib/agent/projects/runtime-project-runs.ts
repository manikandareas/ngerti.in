import { createHash } from 'node:crypto'
import { agentConversations, agentMessages, liveAttachment } from '../db/shared'
import { appendTranscriptMessages } from '../db'
import { recoverDeliveryInterruptedReply } from '../db/transcript'
import { sameRuntimeUrl } from '../devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import {
  probeExecutionState,
  recoverSessionOutput,
} from '@/lib/claude-code-preview/session-execution-state'
import { acquireCheckoutLease, canRecoverProjectRunLease } from './checkout-leases'
import { captureProjectSnapshot } from './snapshots'
import { validateTaskWorkspace } from './task-binding'
import {
  beginCheckoutRun,
  nativeProjectExecution,
  nativeProjectRunKey,
  projectRuns,
} from './project-runs'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'
import type { NativeProjectExecution, ProjectRun } from './project-runs'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

export type RuntimeProjectObservation = {
  scope: ProjectScope
  sessionId: string
  runtimeId?: string
  nativeSessionId?: string
  runtimeUrl?: string
  snapshot?: SessionExecutionState
}
export type RuntimeProjectEnd = { complete: boolean; observation: RuntimeProjectObservation }
const pendingStates: ProjectRun['state'][] = ['capturing', 'awaiting_end', 'pending']

function sameCheckout(a: TaskCheckout, b: TaskCheckout) {
  return (
    a.path === b.path &&
    a.repositoryRoot === b.repositoryRoot &&
    a.workspaceId === b.workspaceId &&
    a.projectId === b.projectId &&
    a.runtimeId === b.runtimeId &&
    a.sessionId === b.sessionId &&
    a.computer.ownerId === b.computer.ownerId &&
    a.computer.deviceId === b.computer.deviceId &&
    JSON.stringify(a.repositories?.map((r) => [r.relativePath, r.path]) ?? []) ===
      JSON.stringify(b.repositories?.map((r) => [r.relativePath, r.path]) ?? [])
  )
}

async function currentTask(observation: RuntimeProjectObservation) {
  const { scope, sessionId, runtimeId, nativeSessionId, runtimeUrl } = observation

  if (!runtimeId || !nativeSessionId) return null
  const task = await agentConversations().findOne({
    sessionId,
    userId: scope.ownerId,
    teamId: scope.teamId,
    runtimeId,
  })
  const attachment = liveAttachment(task)

  if (
    !task?.workspace?.computer ||
    (task.workspace.state && task.workspace.state !== 'ready') ||
    attachment?.openabSessionId !== nativeSessionId ||
    (runtimeUrl && !sameRuntimeUrl(attachment.runtimeUrl, runtimeUrl))
  )
    return null

  return task
}

const boundCheckout = (task: AgentConversation): TaskCheckout => ({
  path: task.workspace!.path,
  repositoryRoot: null,
  sessionId: task.sessionId,
  runtimeId: task.runtimeId!,
  computer: task.workspace!.computer!,
  projectId: task.workspace!.projectId,
  workspaceId: task.workspace!.workspaceId,
})

function matchesExecution(
  observation: RuntimeProjectObservation,
  native: NativeProjectExecution,
  snapshot: SessionExecutionState | undefined,
  state: 'active' | 'finished',
) {
  return (
    observation.nativeSessionId === native.sessionId &&
    snapshot?.epoch === native.epoch &&
    snapshot.execution?.id === native.executionId &&
    snapshot.execution.state === state
  )
}

function idleForCheckpoint(snapshot: SessionExecutionState) {
  return (
    snapshot.state === 'idle' &&
    snapshot.actions?.send === true &&
    !snapshot.requestPending &&
    !snapshot.requests?.length &&
    !snapshot.automation?.running &&
    !snapshot.automation?.pending.length &&
    !snapshot.tools?.some(
      (tool) =>
        tool.terminal?.status === 'running' ||
        ['pending', 'in_progress', 'running'].includes(tool.status ?? ''),
    ) &&
    !Object.values(snapshot.asyncTasks ?? {}).some(
      (task) => !['completed', 'failed', 'cancelled', 'stopped'].includes(task.state),
    )
  )
}

const probe = async (task: AgentConversation) => probeExecutionState(task, 3000).catch(() => null)

const outputDue = () => ({
  outputRecoverySettled: { $ne: true },
  $or: [
    { outputRecoveryCheckedAt: { $exists: false } },
    { outputRecoveryCheckedAt: { $lte: new Date(Date.now() - 10_000) } },
  ],
})

async function reconcileProjectOutput(
  row: ProjectRun,
  task: AgentConversation,
  native: NativeProjectExecution,
) {
  if (row.origin !== 'interactive' || !row.promptMessageId) return
  const filter = { _id: row._id, ownerId: row.ownerId, teamId: row.teamId }

  try {
    if (
      !(
        await projectRuns().updateOne(
          { ...filter, ...outputDue() },
          { $set: { outputRecoveryCheckedAt: new Date() } },
        )
      ).modifiedCount
    )
      return
    const last = await agentMessages().findOne(
      { sessionId: row.sessionId, userId: row.ownerId },
      { sort: { index: -1 } },
    )
    const missing = last?.messageId === row.promptMessageId && last.role === 'user'
    const paused =
      last?.messageId === row.streamId &&
      last.role === 'assistant' &&
      last.parts.some((part) => (part as { id?: string })?.id === `${row.streamId}:delivery-paused`)

    if (missing || paused) {
      const text = await recoverSessionOutput(task, native)

      if (text) {
        const data = {
          sessionId: row.sessionId,
          teamId: row.teamId,
          userId: row.ownerId,
          title: '',
          firstMessage: task.firstMessage,
          preserveTitle: true,
          messages: [
            {
              id: row.streamId,
              role: 'assistant' as const,
              parts: [{ type: 'text', text }],
              fileRuntimeId: row.checkout.runtimeId,
            },
          ],
        }

        if (missing) await appendTranscriptMessages(data, row.promptMessageId)
        else await recoverDeliveryInterruptedReply(data, row.streamId, text)
      }
    }
    await projectRuns().updateOne(filter, { $set: { outputRecoverySettled: true } })
  } catch (error) {
    logError('agent.project_run.output_recovery_failed', error, { session_id: row.sessionId })
  }
}

/** A confirmed checkpoint does not mean its output was delivered. Retry this
 * independently while the exact native execution is still recoverable. */
async function reconcileReadyProjectOutput(scope: ProjectScope, sessionId: string) {
  const row = await projectRuns().findOne(
    {
      ...scope,
      sessionId,
      origin: 'interactive',
      promptMessageId: { $exists: true },
      nativeExecution: { $exists: true },
      state: { $in: ['ready', 'partial'] },
      endKind: 'recovered_observed',
      ...outputDue(),
    },
    { sort: { createdAt: -1 } },
  )
  const native = row?.nativeExecution

  if (!row || !native) return
  const observation = {
    scope,
    sessionId,
    runtimeId: row.checkout.runtimeId,
    nativeSessionId: native.sessionId,
  }
  const task = await currentTask(observation)
  const bound = task && currentBinding(task, row.checkout)
  const snapshot = bound ? await probe(task) : null

  if (
    task &&
    snapshot?.phase === 'idle' &&
    idleForCheckpoint(snapshot) &&
    matchesExecution(observation, native, snapshot, 'finished')
  ) {
    await reconcileProjectOutput(row, task, native)
  } else {
    // A missing runtime is not proof of an unavailable answer; back off.
    await projectRuns().updateOne(
      { _id: row._id, ...scope },
      {
        $set: {
          outputRecoveryCheckedAt: new Date(),
          ...(!bound ||
          snapshot?.phase === 'cancelled' ||
          (snapshot?.execution && !matchesExecution(observation, native, snapshot, 'finished'))
            ? { outputRecoverySettled: true }
            : {}),
        },
      },
    )
  }
}

function currentBinding(task: AgentConversation, checkout: TaskCheckout) {
  return (
    task.workspace?.path === checkout.path &&
    task.workspace.workspaceId === checkout.workspaceId &&
    task.workspace.projectId === checkout.projectId &&
    task.workspace.computer?.ownerId === checkout.computer.ownerId &&
    task.workspace.computer.deviceId === checkout.computer.deviceId &&
    task.runtimeId === checkout.runtimeId
  )
}

async function verifyExecution(
  observation: RuntimeProjectObservation,
  checkout: TaskCheckout,
  native: NativeProjectExecution | undefined,
  state: 'active' | 'finished',
) {
  const task = await currentTask(observation)

  if (!task || !currentBinding(task, checkout)) return false
  if (!native) return true // Legacy local observer: no exact native identity, review-only baseline.
  const snapshot = await probe(task)

  return Boolean(
    snapshot &&
    matchesExecution(observation, native, snapshot, state) &&
    (state === 'active' ? snapshot.state === 'active' : idleForCheckpoint(snapshot)),
  )
}

async function unavailable(
  observation: RuntimeProjectObservation,
  checkout: TaskCheckout,
  streamId: string,
  reason: string,
) {
  const { scope, sessionId } = observation
  const native = nativeProjectExecution(observation.nativeSessionId, observation.snapshot)
  const nativeKey = native && nativeProjectRunKey(scope, checkout, native)
  const id =
    nativeKey ??
    createHash('sha256')
      .update(JSON.stringify([scope.teamId, scope.ownerId, sessionId, streamId]))
      .digest('hex')
  const now = new Date()

  await projectRuns()
    .updateOne(
      { _id: id, ...scope, sessionId },
      {
        $setOnInsert: {
          _id: id,
          ...scope,
          sessionId,
          streamId,
          checkout,
          origin: 'runtime',
          baselineKind: 'observed',
          state: 'unavailable',
          reason,
          ...(observation.nativeSessionId ? { nativeSessionId: observation.nativeSessionId } : {}),
          ...(nativeKey && native
            ? { nativeExecution: native, nativeKey, observedStreams: [streamId] }
            : {}),
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    )
    .catch((error) => {
      if ((error as { code?: number }).code !== 11000) throw error
    })
}

/** Runtime-owned turns are already executing by the time the observer sees them.
 * Capture an explicitly partial observation, or reuse the exact native execution's
 * existing baseline after reattachment. Never pretend late observation was pre-prompt. */
export async function beginObservedProjectRun(
  observation: RuntimeProjectObservation,
  streamId: string,
  stillActive: () => boolean,
) {
  const { scope, sessionId, runtimeId } = observation
  const task = await currentTask(observation)

  if (!task) return undefined
  let checkout: TaskCheckout | undefined

  try {
    checkout = await validateTaskWorkspace(scope, sessionId, runtimeId)
  } catch {
    await unavailable(observation, boundCheckout(task), streamId, 'runtime_checkout_unavailable')

    return undefined
  }
  if (!checkout) return undefined
  const native = nativeProjectExecution(observation.nativeSessionId, observation.snapshot)
  const nativeKey = native && nativeProjectRunKey(scope, checkout, native)
  const existing = nativeKey
    ? await projectRuns().findOne({ ...scope, sessionId, nativeKey })
    : null

  if (
    existing &&
    (!pendingStates.includes(existing.state) || !sameCheckout(existing.checkout, checkout))
  )
    return undefined
  // An active interactive owner may not have published its native identity yet.
  // Do not create a second receipt that would fence the real interactive baseline.
  const prior = existing
    ? null
    : await projectRuns().findOne({
        ...scope,
        sessionId,
        'checkout.path': checkout.path,
        state: { $in: pendingStates },
        nativeSessionId: observation.nativeSessionId,
        nativeKey: { $exists: false },
      })

  if (prior) return undefined
  let handle: Awaited<ReturnType<typeof beginCheckoutRun>>

  try {
    handle = await beginCheckoutRun(scope, checkout, streamId, undefined, captureProjectSnapshot, {
      origin: 'runtime',
      native,
      nativeSessionId: observation.nativeSessionId,
      existing: existing ?? undefined,
      stillActive: async () =>
        stillActive() &&
        (await verifyExecution(observation, checkout!, native, 'active')) &&
        stillActive(),
      recoveredEnd: Boolean(existing),
      verifyEnd: () => verifyExecution(observation, checkout!, native, 'finished'),
    })
  } catch (error) {
    if (!existing)
      await unavailable(
        observation,
        checkout,
        streamId,
        error instanceof AppError && error.code === 'project_checkout_busy'
          ? 'runtime_checkout_busy'
          : 'runtime_checkpoint_unavailable',
      )
    else if (!(
      error instanceof AppError &&
      ['project_checkout_busy', 'project_run_conflict'].includes(error.code)
    ))
      throw error

    return undefined
  }

  return {
    async finish(end: RuntimeProjectEnd) {
      const confirmed =
        end.complete &&
        end.observation.nativeSessionId === observation.nativeSessionId &&
        (!native || matchesExecution(end.observation, native, end.observation.snapshot, 'finished'))

      if (confirmed && (await verifyExecution(observation, checkout!, undefined, 'finished')))
        await handle.finished({})
      else await handle.interrupted()
    },
  }
}

/** A missing stream is not a terminal receipt. Only a current, exact runtime
 * execution identity permits delayed end capture. The resulting checkpoint
 * explicitly disclaims the unobserved gap and is not a restore-after-run target. */
export async function reconcileObservedProjectRuns(scope: ProjectScope, sessionId: string) {
  const rows = await projectRuns()
    .find({
      ...scope,
      sessionId,
      nativeKey: { $exists: true },
      state: { $in: pendingStates },
      $or: [{ state: 'pending' }, { updatedAt: { $lte: new Date(Date.now() - 90_000) } }],
      $and: [
        {
          $or: [
            { reconcileCheckedAt: { $exists: false } },
            { reconcileCheckedAt: { $lte: new Date(Date.now() - 10_000) } },
          ],
        },
      ],
    })
    .sort({ updatedAt: 1 })
    .limit(3)
    .toArray()

  for (const row of rows) {
    const native = row.nativeExecution

    if (!native || !(await canRecoverProjectRunLease(scope, row.checkout, row.streamId))) continue
    const claim = await projectRuns().updateOne(
      {
        _id: row._id,
        ...scope,
        state: { $in: pendingStates },
        $or: [
          { reconcileCheckedAt: { $exists: false } },
          { reconcileCheckedAt: { $lte: new Date(Date.now() - 10_000) } },
        ],
      },
      { $set: { reconcileCheckedAt: new Date() } },
    )

    if (!claim.modifiedCount) continue
    const observation: RuntimeProjectObservation = {
      scope,
      sessionId,
      runtimeId: row.checkout.runtimeId,
      nativeSessionId: native.sessionId,
    }
    const task = await currentTask(observation)

    if (!task || !currentBinding(task, row.checkout)) continue
    const snapshot = await probe(task)

    if (!snapshot || !idleForCheckpoint(snapshot)) continue
    try {
      const checkout = await validateTaskWorkspace(scope, sessionId, task.runtimeId)

      if (!checkout || !sameCheckout(checkout, row.checkout)) continue
      if (!matchesExecution(observation, native, snapshot, 'finished')) {
        // The current native execution proves idle, but not this recorded end.
        const lease = await acquireCheckoutLease(scope, checkout, 'run', row.streamId, undefined, {
          recoverRun: true,
          waitForSettlement: false,
        })

        try {
          await projectRuns().updateOne(
            { _id: row._id, ...scope, state: { $in: pendingStates } },
            {
              $set: {
                state: 'unavailable',
                reason: 'runtime_execution_changed',
                updatedAt: new Date(),
              },
            },
          )
        } finally {
          await lease.release()
        }
        continue
      }
      const handle = await beginCheckoutRun(
        scope,
        checkout,
        row.streamId,
        undefined,
        captureProjectSnapshot,
        {
          origin: 'runtime',
          native,
          nativeSessionId: native.sessionId,
          existing: row,
          recoveredEnd: true,
          verifyEnd: () => verifyExecution(observation, checkout, native, 'finished'),
        },
      )

      if (snapshot.phase === 'idle') await reconcileProjectOutput(row, task, native)
      await handle.finished({})
    } catch (error) {
      if (!(
        error instanceof AppError &&
        ['project_checkout_busy', 'project_run_conflict'].includes(error.code)
      ))
        logError('agent.project_checkpoint.reconcile_failed', error, {
          session_id: sessionId,
          stream_id: row.streamId,
        })
    }
  }
  await reconcileReadyProjectOutput(scope, sessionId)
}
