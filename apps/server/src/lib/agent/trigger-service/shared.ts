import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import { getConversationBySessionId } from '../db'
import { loopScheduleSchema } from '../routine-loop-config'
import { agentTriggers, isRetiredTriggerShape } from '../trigger-db'
import { isSessionRoutine } from '../trigger-db-types'

import type { TriggerActorContext } from '../trigger-access'
import type { AgentTrigger, TriggerSource, TriggerSourceContext, TriggerType } from '../trigger-db'

/** Who is performing a trigger mutation, and on whose behalf. */
export type TriggerCallerContext = {
  source: TriggerSource
  sourceContext?: TriggerSourceContext
} & TriggerActorContext

export type CreateTriggerInput = {
  name: string
  triggerType: TriggerType
  cronExpression?: string
  timeZone?: string
  onceAt?: Date
  projectPolicy?: unknown
  /** Existing conversation every fire is delivered into. Every Trigger has one. */
  targetSessionId: string
  messageTemplate: string
  /** Auto-disable after this time (hourly expiry sweep). */
  expiresAt?: Date
  /** Idempotency key: creating again with the same key returns the existing trigger. */
  dedupeKey?: string
  /** Ordinary trigger creation defaults to enabled. */
  enabled?: boolean
  /** Webhook flood guard: min seconds between runs (default from config; 0 disables). */
  minIntervalSeconds?: number
  heartbeatIntervalSeconds?: number
  loopSchedule?: unknown
  groupRoutineExecutor?: unknown
}

export type UpdateTriggerPatch = {
  name?: string
  messageTemplate?: string
  enabled?: boolean
  cronExpression?: string
  timeZone?: string
  minIntervalSeconds?: number
  heartbeatIntervalSeconds?: number
  loopSchedule?: unknown
  groupRoutineExecutor?: unknown
  /** Local active hours of a Bot's proactive Routine. */
  proactiveActiveHours?: unknown
  /** Whether new email wakes a Bot's proactive Routine ("Watch new email"). */
  proactiveMail?: boolean
}

/** A Trigger is created in a Task its creator owns, and that Task's owner owns it from then on. */
export async function assertBindableSession(
  sessionId: string,
  teamId: string | undefined,
  ownerUserId: string,
) {
  const target = await getConversationBySessionId(sessionId)

  if (!teamId || !target || target.teamId !== teamId || target.userId !== ownerUserId) {
    throw new AppError(
      400,
      'invalid_target_session',
      'targetSessionId must be a Task you own in this team',
    )
  }

  return target
}

export function validateMinInterval(triggerType: TriggerType, seconds: number): void {
  if (triggerType !== 'webhook') {
    throw new AppError(
      400,
      'invalid_min_interval',
      'minIntervalSeconds is only valid for webhook triggers',
    )
  }
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86400) {
    throw new AppError(
      400,
      'invalid_min_interval',
      'minIntervalSeconds must be an integer between 0 and 86400',
    )
  }
}

export function validateHeartbeatInterval(triggerType: TriggerType, seconds: number | undefined) {
  if (
    triggerType === 'heartbeat' &&
    typeof seconds === 'number' &&
    Number.isInteger(seconds) &&
    seconds >= 60 &&
    seconds <= 31_536_000
  )
    return seconds
  throw new AppError(
    400,
    'invalid_heartbeat_interval',
    'Heartbeat requires an interval of 60 to 31536000 seconds',
  )
}

export function validateLoopSchedule(triggerType: TriggerType, schedule: unknown) {
  if (triggerType !== 'loop')
    throw new AppError(400, 'invalid_loop_schedule', 'A Loop schedule requires a Loop Routine')
  const parsed = loopScheduleSchema.safeParse(schedule)

  if (!parsed.success)
    throw new AppError(
      400,
      'invalid_loop_schedule',
      parsed.error.issues[0]?.message ?? 'Invalid Loop schedule',
    )

  return parsed.data
}

export type SerializedTrigger = ReturnType<typeof serializeTrigger>

/**
 * Fields older rows still carry from the removed provider-wiring, cleanup and
 * Watch Group layers. Nothing reads them anymore; they are kept off the API so
 * no client acts on them.
 */
const RETIRED_TRIGGER_FIELDS = [
  'monitoringIdentity',
  'legacyMonitoringProvider',
  'legacyProviderChecked',
  'watchGroupId',
  'watchGroupPartitionKey',
  'watchGroupMemberKeys',
  'providerWiring',
  'providerWiringFinalizedAt',
  'cleanupStatus',
  'cleanupError',
  'cleanupErrorCode',
  'cleanupStartedAt',
  'cleanupUpdatedAt',
] as const

export function serializeTrigger(
  trigger: AgentTrigger,
  exposeSecret = false,
  exposeGroupInstructions = true,
) {
  const {
    _id,
    projectBinding,
    placementRevision: _placementRevision,
    projectDeliveryAt: _projectDeliveryAt,
    projectDelivery,
    webhookSecret,
    dedupeKey: _dedupeKey,
    executionCredentialAccess: _executionCredentialAccess,
    proactive,
    heartbeatDeferredUntil: _heartbeatDeferredUntil,
    heartbeatRun: _heartbeatRun,
    heartbeatRequested: _heartbeatRequested,
    heartbeatRequestKeys: _heartbeatRequestKeys,
    heartbeatOccurrence: _heartbeatOccurrence,
    heartbeatWaiting: _heartbeatWaiting,
    lastCheckId: _lastCheckId,
    lastCheckFindings: _lastCheckFindings,
    lastCheckDelivered: _lastCheckDelivered,
    lastCheckChannel: _lastCheckChannel,
    draftReview: _draftReview,
    heartbeatNextAt,
    loopPacing,
    ...rest
  } = trigger

  for (const field of RETIRED_TRIGGER_FIELDS) delete (rest as Record<string, unknown>)[field]

  return {
    id: _id?.toString(),
    ...(projectBinding && exposeGroupInstructions
      ? {
          projectPolicy: {
            target: projectBinding.target,
            ...(projectBinding.continueAtReset ? { continueAtReset: true } : {}),
            resumeAtReset: projectBinding.resumeAtReset,
            projectId: projectBinding.projectId,
          },
          ...(projectDelivery ? { projectDelivery } : {}),
        }
      : {}),
    ...(!proactive
      ? rest
      : {
          name: trigger.name,
          triggerType: trigger.triggerType,
          enabled: trigger.enabled,
          targetSessionId: trigger.targetSessionId,
          userId: trigger.userId,
          teamId: trigger.teamId,
          createdAt: trigger.createdAt,
          updatedAt: trigger.updatedAt,
          heartbeatIntervalSeconds: trigger.heartbeatIntervalSeconds,
          ...(exposeGroupInstructions
            ? {
                heartbeatOutcome: trigger.heartbeatOutcome,
                lastRunAt: trigger.lastRunAt,
                lastFiredAt: trigger.lastFiredAt,
              }
            : {}),
          messageTemplate: '',
          timeZone: undefined,
          cronExpression: undefined,
          proactive: {
            ...(exposeGroupInstructions
              ? {
                  mail: proactive.mail !== false,
                  ...(trigger.enabled &&
                  (trigger.heartbeatRun || trigger.heartbeatRequested || trigger.heartbeatWaiting)
                    ? {
                        checkState: trigger.heartbeatRun
                          ? 'checking'
                          : (trigger.heartbeatWaiting ?? 'queued'),
                      }
                    : trigger.lastCheckFindings
                      ? {
                          findings: trigger.lastCheckFindings,
                          delivered: trigger.lastCheckDelivered ?? 0,
                          channelId: trigger.lastCheckChannel,
                        }
                      : {}),
                  ...(trigger.draftReview ? { draftReview: true } : {}),
                  topics: (proactive.topics ?? [])
                    .filter(
                      (t) =>
                        t.priority === 'urgent' &&
                        !proactive.notUrgent?.some((item) => item.key === t.key),
                    )
                    .slice(-3)
                    .map(({ key, at, priority, summary }) => ({ key, at, priority, summary })),
                }
              : {}),
          },
        }),
    ...(!exposeGroupInstructions && trigger.groupRoutineExecutor
      ? {
          messageTemplate: '',
          ...(trigger.loopSchedule?.until
            ? { loopSchedule: { ...trigger.loopSchedule, until: undefined } }
            : {}),
        }
      : {}),
    ...(isSessionRoutine(trigger.triggerType)
      ? {
          nextRunAt:
            trigger.enabled && !(trigger.triggerType === 'loop' && trigger.heartbeatRun)
              ? (heartbeatNextAt ?? null)
              : null,
        }
      : {}),
    ...(trigger.triggerType === 'loop'
      ? {
          loopDelaySeconds: loopPacing?.delaySeconds ?? trigger.loopSchedule?.intervalSeconds,
          loopInProgress: !!trigger.heartbeatRun,
        }
      : {}),
    ...(!proactive && exposeSecret && webhookSecret ? { webhookSecret } : {}),
  }
}

/** Loads a trigger by id for management; retired database-alert rows read as missing. */
export async function findManagedTrigger(_id: ObjectId): Promise<AgentTrigger> {
  const trigger = await agentTriggers().findOne({ _id })

  if (!trigger || isRetiredTriggerShape(trigger)) {
    throw new AppError(404, 'not_found', 'Trigger not found')
  }

  return trigger
}

export function parseTriggerId(triggerId: string): ObjectId {
  if (!ObjectId.isValid(triggerId)) throw new AppError(400, 'invalid_id', 'Invalid triggerId')

  return new ObjectId(triggerId)
}

export function isDuplicateKeyError(err: unknown): boolean {
  return (err as { code?: number })?.code === 11000
}
