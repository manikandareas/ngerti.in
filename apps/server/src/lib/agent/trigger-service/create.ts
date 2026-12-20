import { requireScopedPeerManagement } from '../bot-management'
import { intersectTriggerCredentialAccess } from '../trigger-credential-access'
import { credentialSource } from '../db/credential-source'
import { ObjectId } from 'mongodb'

import { isValidCronExpression } from '@/lib/cron'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { assertCanCreateTrigger } from '../trigger-access'
import { routinePlacement } from '../routine-placement'
import { requireGroupRoutineExecutor } from '../group-routine'
import { agentTriggers, generateWebhookSecret } from '../trigger-db'
import { isSessionRoutine } from '../trigger-db-types'
import { isProactiveRoutine } from '../proactive'
import { changedBy, writeTrigger } from '../trigger-history'
import { scheduleCronTrigger } from '../trigger-scheduler'

import { validateCreateTriggerShape } from './create-validation'
import { assertTriggerCreationQuota, resolveTriggerCredentialSelection } from './quota'
import {
  assertBindableSession,
  serializeTrigger,
  isDuplicateKeyError,
  validateMinInterval,
  validateHeartbeatInterval,
  validateLoopSchedule,
} from './shared'

import type { AgentTrigger } from '../trigger-db'
import type { CreateTriggerInput, SerializedTrigger, TriggerCallerContext } from './shared'

/**
 * Create a trigger and (for cron) register it with the scheduler. Returns the
 * serialized trigger including the webhook secret — the only time it is
 * exposed on the create path. Rolls the insert back if the scheduler rejects
 * the cron registration so MongoDB never holds an enabled-but-unscheduled row.
 */
export async function createTrigger(
  input: CreateTriggerInput,
  ctx: TriggerCallerContext,
): Promise<SerializedTrigger> {
  // Keep the role check at the service boundary so HTTP, Agent tools, and
  // automation cannot disagree about who may create a team Trigger.
  await assertCanCreateTrigger(ctx)

  const name = input.name.trim().slice(0, 100)

  if (!name) throw new AppError(400, 'invalid_request', 'name is required')

  validateCreateTriggerShape(input, ctx)
  const proactive = isProactiveRoutine(input)
  const target = await assertBindableSession(input.targetSessionId, ctx.teamId, ctx.userId)

  await requireScopedPeerManagement(ctx, target)
  const projectBinding = await (
    await import('../projects/routine-binding')
  ).bindProjectRoutine(target, input, ctx)
  const heartbeatInterval =
    input.triggerType === 'heartbeat' || input.heartbeatIntervalSeconds !== undefined
      ? validateHeartbeatInterval(input.triggerType, input.heartbeatIntervalSeconds)
      : undefined
  const loopSchedule =
    input.triggerType === 'loop' || input.loopSchedule !== undefined
      ? validateLoopSchedule(input.triggerType, input.loopSchedule)
      : undefined
  const groupRoutine =
    isSessionRoutine(input.triggerType) && target.kind === 'channel' && target.group === true

  if (
    (heartbeatInterval || loopSchedule) &&
    ((target.kind === 'channel' && !groupRoutine) || target.archivedAt)
  )
    throw new AppError(
      400,
      'invalid_target_session',
      'Choose an active Task or Bot for this Routine',
    )
  if (!groupRoutine && input.groupRoutineExecutor !== undefined)
    throw new AppError(
      400,
      'invalid_routine_executor',
      'Only a Group Chat Routine can choose its Bot',
    )
  const groupRoutineExecutor = groupRoutine
    ? await requireGroupRoutineExecutor(target, input.groupRoutineExecutor)
    : undefined

  const messageTemplate = input.messageTemplate.trim()

  if (!messageTemplate) throw new AppError(400, 'invalid_request', 'messageTemplate is required')

  let cronExpression: string | undefined

  if (input.triggerType === 'cron' && !input.onceAt) {
    if (typeof input.cronExpression !== 'string' || !isValidCronExpression(input.cronExpression)) {
      throw new AppError(
        400,
        'invalid_request',
        'cronExpression must be a valid 5-field cron expression',
      )
    }
    cronExpression = input.cronExpression.trim()
  }

  if (
    input.expiresAt !== undefined &&
    !(input.expiresAt instanceof Date && !Number.isNaN(input.expiresAt.getTime()))
  ) {
    throw new AppError(400, 'invalid_request', 'expiresAt must be a valid date')
  }
  if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) {
    throw new AppError(400, 'invalid_request', 'expiresAt must be in the future')
  }
  if (input.minIntervalSeconds !== undefined)
    validateMinInterval(input.triggerType, input.minIntervalSeconds)

  const dedupeKey = projectBinding?.continueAtReset
    ? 'usage-reset-' + target.sessionId + '-' + String(input.onceAt?.getTime())
    : input.dedupeKey

  // Idempotency: a dedupeKey that already exists returns the existing trigger
  // instead of erroring, so automation retries are no-ops.
  if (dedupeKey) {
    const existing = await findDedupedTrigger(dedupeKey, input, ctx)

    if (existing) return serializeTrigger(existing, true)
  }

  if (input.enabled !== false && !proactive) await assertTriggerCreationQuota(ctx)

  const now = new Date()

  const webhookSecret = input.triggerType === 'webhook' ? generateWebhookSecret() : undefined
  let credentials = await resolveTriggerCredentialSelection(ctx)

  if (ctx.sessionId && ctx.sessionId !== target.sessionId) {
    const targetScope = (await credentialSource(target)).credentialAccess

    if (targetScope)
      credentials = {
        credentialMode: 'selected',
        executionCredentialAccess: credentials.executionCredentialAccess
          ? intersectTriggerCredentialAccess(credentials.executionCredentialAccess, targetScope)
          : targetScope,
      }
  }

  const placementRevision = projectBinding
    ? undefined
    : await routinePlacement(target, groupRoutineExecutor)
  const doc: AgentTrigger & { _id: ObjectId } = {
    _id: new ObjectId(),
    // Keep userId for backwards compatibility while making ownership and
    // execution identity explicit for all newly-created rows.
    userId: ctx.userId,
    ...(input.onceAt ? { onceAt: input.onceAt } : {}),
    ...(projectBinding ? { projectBinding } : {}),
    ...(placementRevision ? { placementRevision } : {}),
    ...credentials,
    executionAuthorizationStatus: 'unchecked',
    ...(ctx.teamId ? { teamId: ctx.teamId } : {}),
    name,
    triggerType: input.triggerType,
    ...(cronExpression ? { cronExpression } : {}),
    ...(!proactive && input.timeZone ? { timeZone: input.timeZone } : {}),
    ...(heartbeatInterval
      ? {
          heartbeatIntervalSeconds: heartbeatInterval,
          heartbeatNextAt: new Date(now.getTime() + heartbeatInterval * 1000),
        }
      : {}),
    ...(loopSchedule
      ? { loopSchedule, heartbeatNextAt: now, loopProgress: { runs: 0, budgetUsed: 0 } }
      : {}),
    ...(webhookSecret ? { webhookSecret } : {}),
    targetSessionId: input.targetSessionId,
    ...(groupRoutineExecutor ? { groupRoutineExecutor } : {}),
    messageTemplate,
    enabled: input.enabled ?? true,
    ...(ctx.source !== 'user' ? { source: ctx.source } : {}),
    ...(ctx.sourceContext ? { sourceContext: ctx.sourceContext } : {}),
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
    ...(dedupeKey ? { dedupeKey } : {}),
    ...(proactive ? { proactive: { mail: true } } : {}),
    ...(input.minIntervalSeconds !== undefined
      ? { minIntervalSeconds: input.minIntervalSeconds }
      : {}),
    configRevision: 1,
    createdAt: now,
    updatedAt: now,
  }

  const insertedId = doc._id

  try {
    await writeTrigger({ after: doc, by: changedBy(ctx) }, async (session) => {
      await agentTriggers().insertOne(doc, { session })

      return true
    })
  } catch (err) {
    // Lost the dedupe race to a concurrent creator — return theirs.
    if (dedupeKey && isDuplicateKeyError(err)) {
      const existing = await findDedupedTrigger(dedupeKey, input, ctx)

      if (existing) return serializeTrigger(existing, true)
    }
    throw err
  }
  const triggerId = insertedId.toString()

  if (input.triggerType === 'cron' && (cronExpression || input.onceAt) && doc.enabled) {
    try {
      if (input.onceAt) await (await import('../trigger-scheduler')).scheduleOneTime(doc)
      else if (cronExpression) await scheduleCronTrigger(triggerId, cronExpression, input.timeZone)
    } catch (err) {
      // Roll back the insert so a scheduler failure doesn't leave an enabled
      // trigger in MongoDB that the cron worker never picks up.
      await writeTrigger(
        {
          before: doc,
          by: { actorId: 'system', via: 'rollback' },
          reason: 'Its schedule could not be registered',
        },
        async (session) =>
          (await agentTriggers().deleteOne({ _id: insertedId }, { session })).deletedCount > 0,
      ).catch((deleteErr: unknown) => {
        logError('agent.trigger.rollback_delete_failed', deleteErr, { trigger_id: triggerId })
      })
      throw err
    }
  }

  return serializeTrigger(doc, true)
}

/**
 * The trigger an earlier create with the same dedupeKey produced, or null. A
 * key reused for a different owner, type or conversation is a caller bug, not
 * a retry, so it conflicts instead of returning someone else's trigger.
 */
async function findDedupedTrigger(
  dedupeKey: string,
  input: CreateTriggerInput,
  ctx: TriggerCallerContext,
): Promise<AgentTrigger | null> {
  const existing = await agentTriggers().findOne({ dedupeKey })

  if (!existing) return null
  const sameOwner = ctx.teamId
    ? existing.teamId === ctx.teamId
    : existing.userId === ctx.userId && existing.teamId === undefined

  if (
    !sameOwner ||
    existing.userId !== ctx.userId ||
    (existing.projectBinding &&
      (existing.name !== input.name.trim().slice(0, 100) ||
        existing.messageTemplate !== input.messageTemplate.trim() ||
        existing.cronExpression !== input.cronExpression?.trim() ||
        existing.onceAt?.getTime() !== input.onceAt?.getTime() ||
        existing.timeZone !== input.timeZone ||
        existing.projectBinding.target !==
          ((input.projectPolicy as { target?: string })?.target ?? 'current') ||
        !!existing.projectBinding.continueAtReset !==
          !!(input.projectPolicy as { continueAtReset?: unknown })?.continueAtReset ||
        existing.projectBinding.resumeAtReset !==
          ((input.projectPolicy as { resumeAtReset?: boolean })?.resumeAtReset ?? false))) ||
    existing.triggerType !== input.triggerType ||
    existing.targetSessionId !== input.targetSessionId ||
    (existing.groupRoutineExecutor !== undefined &&
      existing.groupRoutineExecutor !== (input.groupRoutineExecutor ?? 'auto'))
  ) {
    throw new AppError(
      409,
      'trigger_dedupe_conflict',
      'That trigger idempotency key is already attached to a different trigger',
    )
  }

  return existing
}
