import { config } from '@/config'
import { countUnreadConversations, getConversationBySessionId } from '@/lib/agent/db'
import { findProposedPlanNumberForConversation } from '@/lib/agent/plans'
import { logError } from '@/lib/observability'

import { answerTokens } from './answers'
import { apnsCredentials, sendApns } from './apns'
import { currentDecision, watchedSource } from './decision-access'
import { pushDeviceStore } from './devices'
import { fcmProjectId, sendFcm, sendFcmBadge } from './fcm'
import { openAlerts } from './open-decisions'
import { createTurnNotifier } from './turn-notifier'
import { watcherCanRead } from './watchers'

import type { DecisionScope } from './answers'
import type { Alert } from './sender'
import type { BriefingAttempt, NudgeAudience } from './turn-notifier'
import type { NotifiableRun } from './turn-outcome'

export { BADGE_DEBOUNCE_MS } from './badge'
export { createTurnNotifier } from './turn-notifier'
export type { BriefingAttempt, TurnNotifierDeps } from './turn-notifier'
export type { NotifiableRun } from './turn-outcome'

let notifier: ReturnType<typeof createTurnNotifier> | null = null

function defaultNotifier() {
  notifier ??= createTurnNotifier({
    server: config.auth.publicBaseUrl,
    decisions: {
      current: currentDecision,
      watched: watchedSource,
      mint: answerTokens.mint,
      open: openAlerts(),
    },
    credentials: apnsCredentials,
    fcmProject: fcmProjectId,
    sendFcm,
    sendFcmBadge,
    devices: pushDeviceStore,
    send: sendApns,
    conversation: getConversationBySessionId,
    proposedPlanNumber: findProposedPlanNumberForConversation,
    unreadCount: (userId) => countUnreadConversations(userId),
    canRead: (conversation, userId) => watcherCanRead(conversation, userId),
    schedule: (work, delayMs) => {
      setTimeout(work, delayMs).unref()
    },
    now: Date.now,
  })

  return notifier
}

function background(event: string, work: () => Promise<void>): void {
  if (!apnsCredentials() && !fcmProjectId()) return
  void work().catch((error: unknown) => {
    logError(event, error)
  })
}

export function notifyAgentRunEnded(run: NotifiableRun): void {
  background('push.run_ended_failed', () => defaultNotifier().runEnded(run))
}

export function notifyApprovalRequested(run: NotifiableRun): void {
  background('push.approval_failed', () => defaultNotifier().approvalRequested(run))
}

export function notifyChannelQuestion(scope: Omit<DecisionScope, 'kind'>): void {
  background('push.question_failed', () =>
    defaultNotifier().questionRequested({ ...scope, kind: 'question' }),
  )
}

export function notifyQuestionClosed(sessionId: string, id: string, text?: string): void {
  background('push.question_closed_failed', () =>
    defaultNotifier().decisionClosed(sessionId, 'question', id, text),
  )
}

export function notifyPermissionClosed(sessionId: string, id: string, text?: string): void {
  background('push.permission_closed_failed', () =>
    defaultNotifier().decisionClosed(sessionId, 'permission', id, text),
  )
}

export function notifyRuntimeDecisions(
  sessionId: string,
  snapshot: import('@/lib/claude-code-preview/runtime-execution-snapshot').SessionExecutionState,
) {
  if (!Array.isArray(snapshot.requests)) return
  const ids = snapshot.requests.flatMap((item) =>
    item?.kind === 'agent-permission' ? [item.waitId] : [],
  )
  background('push.permissions_changed_failed', () =>
    defaultNotifier().decisionsClosed(sessionId, ids),
  )
}

/** Each user's devices, rate limited like any push; see sign-in-request.ts. */
export function notifyNudge(
  userIds: string[],
  push: Alert & { sessionId: string; teamId: string },
  audience?: NudgeAudience,
): void {
  for (const userId of userIds)
    background('push.nudge_failed', () => defaultNotifier().nudge(userId, push, audience))
}

export async function notifyBriefing(
  userId: string,
  push: Alert & { deliveryId: string; sessionId: string; teamId: string },
  attempt: BriefingAttempt,
) {
  return defaultNotifier().briefing(userId, push, attempt)
}

export function notifyBadgeChanged(userId: string): void {
  if (apnsCredentials() || fcmProjectId()) defaultNotifier().badgeChanged(userId)
}
