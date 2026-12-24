import { createHash } from 'node:crypto'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { requireCurrentActors } from '@/lib/entitlements/membership'
import { AppError } from '@/lib/errors'
import { boundProviderConnectionId } from './db/credential-source'
import type { AgentConversation } from './db'
import type { PendingUserMessage } from './pending-message-types'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type { AgentTrigger } from './trigger-db'

/** The native account itself is checked by prepareTurnBinding on every dispatch.
 * Keep the schedule stable when the first successful turn records that identity. */
export async function routinePlacement(
  task: AgentConversation,
  executor?: string,
): Promise<string | undefined> {
  if (executor) {
    const { resolveGroupRoutineBot } = await import('./group-routine')
    const bot = await resolveGroupRoutineBot(task, executor)

    if (!bot)
      throw new AppError(
        409,
        'routine_executor_unavailable',
        'Choose an active Bot for this Routine.',
      )
    task = bot
  }
  if (!task.runtimeId) return undefined
  const workspace = task.workspace

  return createHash('sha256')
    .update(
      JSON.stringify([
        task.teamId,
        task.userId,
        task.sessionId,
        task.parentSessionId,
        task.runtimeId,
        task.runtimeMigration?.movedAt,
        await boundProviderConnectionId(task),
        storedPick(task.claudeCodePreview).model ?? task.initialSessionConfig?.model,
        workspace?.workspaceId,
        workspace?.path,
        workspace?.runtimeId,
        workspace?.computer?.ownerId,
        workspace?.computer?.deviceId,
      ]),
    )
    .digest('hex')
}

export async function checkQueuedPlacement(
  item: { placementRevision?: string; actorUserId?: string; receivedAt?: string },
  task: AgentConversation,
) {
  await requireCurrentActors(task.teamId, [task.userId, item.actorUserId ?? task.userId],
    item.receivedAt ? new Date(item.receivedAt) : task.createdAt)
  if (item.placementRevision && item.placementRevision !== (await routinePlacement(task)))
    throw new AppError(
      409,
      'runtime_changed',
      'The destination changed. Review the queued message before sending it again.',
    )
}

export async function checkRoutinePlacement(trigger: AgentTrigger, task: AgentConversation) {
  await requireCurrentActors(task.teamId, [task.userId, trigger.userId], trigger.updatedAt)
  if (trigger.projectBinding) return
  // Older schedules have no snapshot. A later explicit move requires the owner's review.
  if (
    !trigger.placementRevision &&
    (!task.runtimeMigration || task.runtimeMigration.movedAt <= trigger.updatedAt)
  )
    return
  try {
    if (trigger.placementRevision && trigger.placementRevision === (await routinePlacement(task)))
      return
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'parent_unavailable') throw error
  }
  const { pauseTrigger } = await import('./trigger-executor-authorization')
  const reason =
    'This Routine paused because its Bot, account, model or folder changed. Review the Task and enable the Routine to resume.'

  await pauseTrigger(trigger, reason, new Date())
  throw new AppError(409, 'routine_binding_changed', reason)
}

export function scheduledBatchSize(unread: PendingUserMessage[]) {
  const scheduled = unread.findIndex((row) => row.trigger || row.projectOccurrence)

  if (scheduled < 0) return
  const first = unread[0]!

  if (first.projectOccurrence) return 1
  // Keep unnumbered webhook alerts for the same Routine in one ordered batch.
  const boundary =
    scheduled ||
    unread.findIndex(
      (row, index) =>
        index > 0 &&
        (row.projectOccurrence ||
          row.trigger?.id !== first.trigger?.id ||
          row.trigger?.kind !== first.trigger?.kind ||
          row.trigger?.fireId !== first.trigger?.fireId ||
          row.placementRevision !== first.placementRevision),
    )

  return boundary < 0 ? unread.length : boundary
}

export async function routineAccount(
  task: AgentConversation,
  runtime: RuntimeInstance,
  connectionId?: string,
) {
  const { authorizePlacement, bindingChanged } =
    await import('@/lib/claude-code-preview/runtime-binding')

  if (!task.teamId || task.runtimeId !== runtime.id) throw bindingChanged()
  const model = storedPick(task.claudeCodePreview).model ?? task.initialSessionConfig?.model
  const { binding } = await authorizePlacement(runtime, {
    ownerId: task.userId,
    actorId: task.userId,
    teamId: task.teamId,
    connectionId,
    model,
  })

  if (task.runtimeBinding && task.runtimeBinding !== binding) throw bindingChanged()

  return { runtimeBinding: binding, model }
}
