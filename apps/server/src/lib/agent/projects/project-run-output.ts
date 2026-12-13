import { agentMessages } from '../db/shared'
import { appendTranscriptMessages } from '../db'
import { recoverDeliveryInterruptedReply } from '../db/transcript'
import { logError } from '@/lib/observability'
import { recoverSessionOutput } from '@/lib/claude-code-preview/session-execution-state'
import { projectRuns } from './project-run-store'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'
import type { NativeProjectExecution, ProjectRun } from './project-run-store'

import {
  currentTask,
  currentBinding,
  probe,
  idleForCheckpoint,
  matchesExecution,
} from './observed-execution'

const outputDue = () => ({
  outputRecoverySettled: { $ne: true },
  $or: [
    { outputRecoveryCheckedAt: { $exists: false } },
    { outputRecoveryCheckedAt: { $lte: new Date(Date.now() - 10_000) } },
  ],
})

export async function reconcileProjectOutput(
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
export async function reconcileReadyProjectOutput(scope: ProjectScope, sessionId: string) {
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
