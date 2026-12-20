import type { AgentCredentialAccess } from './db'
import type { TriggerCredentialMode } from './trigger-credential-access'
import type { ObjectId } from 'mongodb'
import type { LoopPacing, LoopProgress, LoopSchedule } from './routine-loop-config'
import type { ProactiveState } from './proactive'

export const SESSION_ROUTINE_TYPES = ['heartbeat', 'loop'] as const
type SessionRoutineType = (typeof SESSION_ROUTINE_TYPES)[number]
export type TriggerType = 'cron' | 'webhook' | SessionRoutineType

export function isSessionRoutine(kind: TriggerType): kind is SessionRoutineType {
  return kind === 'heartbeat' || kind === 'loop'
}

/**
 * Who created the trigger. 'user' = the desktop/web UI (and legacy rows with
 * no value), 'agent' = the removed agent trigger tools. 'agent' has no
 * current writer; 'automation' marks system-created rows such as a Bot's
 * proactive Routine.
 */
export type TriggerSource = 'user' | 'agent' | 'automation'
export type TriggerExecutionAuthorizationStatus = 'unchecked' | 'valid' | 'invalid'

export type TriggerSourceContext = {
  /** Agent conversation that created the trigger (jump back to the journal). */
  sessionId?: string
}

export type AgentTrigger = {
  _id?: ObjectId
  /**
   * Owner of the Task the Trigger belongs to, copied when it is created there.
   * The Trigger runs as this user and only this user may change it.
   */
  userId: string
  teamId?: string
  /**
   * `all` resolves the principal's credentials at run time; `selected` pins
   * the scope in `executionCredentialAccess`. Absent on rows written before
   * the field existed, which read as `all`.
   */
  credentialMode?: TriggerCredentialMode
  /**
   * The connector scope the user picked. Only meaningful under
   * `credentialMode: 'selected'`, where runtime access is this scope
   * intersected with the principal's current access.
   */
  executionCredentialAccess?: AgentCredentialAccess
  executionAuthorizationStatus?: TriggerExecutionAuthorizationStatus
  executionAuthorizationCheckedAt?: Date
  executionAuthorizationError?: string
  name: string
  triggerType: TriggerType
  cronExpression?: string
  timeZone?: string
  webhookSecret?: string
  /**
   * The existing conversation every fire is delivered into. It must belong to
   * the execution principal in the same team. Required on every new Trigger;
   * absent only on legacy rows created before that.
   */
  targetSessionId?: string
  /** Account, model, computer and folder approved when scheduling or resuming. */
  placementRevision?: string
  /** Project policy is pinned to the originating Task and verified on every delivery. */
  projectBinding?: import('./projects/routines').ProjectRoutineBinding
  projectDeliveryAt?: Date
  projectDelivery?: import('./projects/routines').ProjectDelivery
  onceAt?: Date
  /** Group Chat Routines keep their owner and target when their Bot changes. */
  groupRoutineExecutor?: string
  messageTemplate: string
  enabled: boolean
  source?: TriggerSource
  sourceContext?: TriggerSourceContext
  /** Auto-disable after this time (hourly expiry sweep). */
  expiresAt?: Date
  /** Idempotency key for automation callers: create with the same key returns the existing trigger. */
  dedupeKey?: string
  /**
   * Minimum seconds between webhook-triggered runs. A delivery sooner gets 429
   * with Retry-After, so the sender delivers it later. Unset or 0: no limit.
   * Cron runs are already rate-bound by their schedule and manual test-fires
   * are user-initiated, so only webhook deliveries consult this.
   */
  minIntervalSeconds?: number
  heartbeatIntervalSeconds?: number
  // The session Routine scheduler shares this durable cursor and claim with Loop.
  heartbeatNextAt?: Date
  heartbeatRequested?: boolean
  /** Survives an interrupted check and its new transport stream. */
  heartbeatOccurrence?: string
  heartbeatRequestKeys?: string[]
  heartbeatWaiting?: 'device' | 'setup' | 'recovery'
  lastCheckId?: string
  lastCheckFindings?: number
  lastCheckDelivered?: number
  lastCheckChannel?: string
  draftReview?: true
  /** A check deferred before its prompt (computer offline, user turn first) waits until then. */
  heartbeatDeferredUntil?: Date
  heartbeatRun?: {
    streamId: string
    occurrence?: string
    sessionId?: string
    scheduledFor: Date
    startedAt: Date
    manual?: boolean
    dispatchedAt?: Date
    noUpdate?: boolean
    reportRecorded?: boolean
    reportFailed?: boolean
    wake?: NonNullable<ProactiveState['wake']>
    /** Proactive signals this check read; consumed when it settles quiet or reported. */
    signalIds?: ObjectId[]
    configRevision?: number
    reading?: number
  }
  heartbeatOutcome?: 'quiet' | 'reported' | 'failed' | 'unknown'
  heartbeatCount?: number
  /** Present only on a Bot's system-created proactive Routine (`dedupeKey: proactive:<sessionId>`). */
  proactive?: ProactiveState
  loopSchedule?: LoopSchedule
  loopProgress?: LoopProgress
  loopPacing?: LoopPacing
  /**
   * Optimistic fence for execution-affecting edits. Legacy rows without this
   * field are revision 0; new triggers start at revision 1.
   */
  configRevision?: number
  lastRunAt?: Date
  /** When a scheduled fire last reached the worker, whatever the turn's outcome. */
  lastFiredAt?: Date
  /** Time of the latest fire that never ran; unset by the next turn that runs. */
  missedRunAt?: Date
  /**
   * Fires in a row whose turn failed for a reason that cannot pass with time.
   * Unset by a turn that runs and by the pause it leads to.
   */
  failedRunCount?: number
  createdAt: Date
  updatedAt: Date
}
