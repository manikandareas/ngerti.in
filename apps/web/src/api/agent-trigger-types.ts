export type AgentTriggerType = 'cron' | 'webhook' | 'heartbeat' | 'loop'

// Who created the trigger: absent/'user' = this UI or the API. 'agent' (the
// removed agent trigger tools) only appears on older rows; 'automation' marks
// system-created rows such as a Bot's proactive check-in.
export type AgentTriggerSource = 'user' | 'agent' | 'automation'
export type AgentTrigger = {
  scheduleDescription?: string
  canDelete?: boolean
  canManage?: boolean
  nextRunAt?: string | null
  id: string
  userId: string
  createdByUserId?: string
  executionPrincipalUserId?: string
  executionAuthorizationStatus?: 'unchecked' | 'valid' | 'invalid'
  executionAuthorizationCheckedAt?: string
  executionAuthorizationError?: string
  teamId?: string
  name: string
  triggerType: AgentTriggerType
  cronExpression?: string
  timeZone?: string
  onceAt?: string
  webhookUrl?: string
  projectPolicy?: {
    projectId: string
    target: 'current' | 'new-worktree'
    resumeAtReset: boolean
    continueAtReset?: boolean
  }
  projectDelivery?: {
    state: 'preparing' | 'queued' | 'started' | 'completed' | 'failed' | 'blocked' | 'waiting'
    sessionId?: string
    at: string
    resetAt?: string
    reason?: string
  }
  /** Every fire is delivered into this conversation instead of a new one. */
  targetSessionId?: string
  messageTemplate: string
  enabled: boolean
  source?: AgentTriggerSource
  sourceContext?: { sessionId?: string }
  // Auto-disable time (expiry sweep) — set on time-boxed / automation triggers.
  expiresAt?: string
  // Webhook flood guard: min seconds between runs (unset = server default).
  minIntervalSeconds?: number
  heartbeatIntervalSeconds?: number
  groupRoutineExecutor?: string
  heartbeatOutcome?: 'quiet' | 'reported' | 'failed' | 'unknown'
  heartbeatCount?: number
  /** Present only on a Bot's proactive check-in Routine. */
  proactive?: {
    /** false when the owner turned off new-email signals. */
    mail?: boolean
    checkState?: 'queued' | 'checking' | 'device' | 'setup' | 'recovery'
    findings?: number
    delivered?: number
    channelId?: string
    draftReview?: boolean
    topics?: { key: string; priority: 'urgent' | 'normal'; at: string; summary?: string }[]
    notUrgent?: { key: string; at: string }[]
  }
  loopSchedule?: {
    intervalSeconds: number
    selfPaced?: { maxIntervalSeconds?: number }
    maxRuns?: number
    until?: { artifactName: string; exactText: string }
  }
  loopProgress?: {
    runs: number
    reason?: 'condition_met' | 'run_limit' | 'safety_limit'
    condition?: 'matched' | 'missing' | 'mismatch' | 'unavailable'
  }
  loopDelaySeconds?: number
  loopInProgress?: boolean
  lastRunAt?: string
  /** A scheduled fire last reached the worker, whatever the turn's outcome. */
  lastFiredAt?: string
  /** Due time of the latest scheduled fire that never ran; cleared by the next fire. */
  missedRunAt?: string
  createdAt: string
  updatedAt: string
  // Present only on the single-trigger GET and the create POST; stripped from
  // list responses to avoid shipping every secret on every refresh.
  webhookSecret?: string
}

export type UpdateAgentTriggerInput = {
  name?: string
  messageTemplate?: string
  cronExpression?: string
  /** Moves delivery to another conversation; a Trigger cannot be unbound. */
  targetSessionId?: string
  enabled?: boolean
  groupRoutineExecutor?: string
  /** Whether new email wakes the proactive check-in. */
  proactiveMail?: boolean
}

export type DeleteAgentTriggerResult = { ok: true; deleted: true }
