import { createHash } from 'node:crypto'

import { countUnreadConversations, getConversationBySessionId } from '@/lib/agent/db'
import { findProposedPlanNumberForConversation } from '@/lib/agent/plans'
import { logError } from '@/lib/observability'

import { createPushAdmitter } from './admit'
import { SESSION_ALERT_APS, apnsCredentials, sendApns } from './apns'
import { sendAndroidBadge } from './badge'
import { pushDeviceStore } from './devices'
import { fcmProjectId, sendFcm, sendFcmBadge } from './fcm'
import { createPushSender } from './sender'
import { approvalToolName, classifyTurn, conversationTitle, outcomeBody } from './turn-outcome'
import { watcherCanRead } from './watchers'

import type { ApnsCredentials, ApnsRequest, ApnsResponse } from './apns'
import type { PushDevice, PushDeviceStore } from './devices'
import type { FcmRequest, FcmResponse } from './fcm'
import type { PushConversation } from './notification-identity'
import type { Alert } from './sender'
import type { NotifiableRun, TurnOutcome } from './turn-outcome'

export type { NotifiableRun } from './turn-outcome'

export type TurnNotifierDeps = {
  fcmProject?: () => string | null
  sendFcm?: (projectId: string, request: FcmRequest) => Promise<FcmResponse>
  sendFcmBadge?: typeof sendFcmBadge
  credentials: () => ApnsCredentials | null
  devices: PushDeviceStore
  send: (credentials: ApnsCredentials, request: ApnsRequest) => Promise<ApnsResponse>
  conversation: (sessionId: string) => Promise<PushConversation | null>
  proposedPlanNumber: (
    sessionId: string,
    scope: { teamId?: string; userId: string },
    since: Date,
  ) => Promise<number | null>
  unreadCount: (userId: string) => Promise<number>
  canRead: (conversation: PushConversation, userId: string) => Promise<boolean>
  schedule: (work: () => void, delayMs: number) => void
  now: () => number
}

export const BADGE_DEBOUNCE_MS = 5_000

export type BriefingAttempt = {
  remaining?: string[]
  begin: (keys: string[]) => Promise<void>
  complete: (key: string) => Promise<void>
}
const deviceKey = (device: PushDevice) =>
  createHash('sha256')
    .update(JSON.stringify([device.userId, device.platform, device.deviceId]))
    .digest('hex')

type Delivery = {
  run: NotifiableRun
  body: (conversation: PushConversation | null) => Promise<string | null> | string | null
}

export function createTurnNotifier(deps: TurnNotifierDeps) {
  const { admit, trackedKeys } = createPushAdmitter(deps.now)
  const badgePending = new Set<string>()
  const { send, reachable, alertUser } = createPushSender(deps)

  async function deliver({ run, body }: Delivery): Promise<void> {
    if (!deps.credentials() && !deps.fcmProject?.()) return
    const conversation = await deps.conversation(run.sessionId)
    const teamId = run.trace?.teamId ?? conversation?.teamId
    let text: Promise<string | null> | undefined

    await Promise.all(
      (conversation?.watcherIds ?? []).map(async (userId) => {
        if (!(await deps.canRead(conversation!, userId))) return
        const devices = await reachable(userId)

        if (devices.length === 0) return
        text ??= Promise.resolve(body(conversation))
        const content = await text

        if (content === null || !admit(userId, run.sessionId)) return
        await run.activityRecorded
        await alertUser(
          userId,
          devices,
          {
            title: conversationTitle(conversation),
            body: content,
            sessionId: run.sessionId,
            teamId,
            aps: SESSION_ALERT_APS,
          },
          conversation,
        )
      }),
    )
  }

  async function refreshBadge(userId: string): Promise<void> {
    badgePending.delete(userId)
    const devices = await deps.devices.listForUser(userId)

    if (devices.length === 0) return
    const badge = await deps.unreadCount(userId)
    const project = deps.fcmProject?.()

    if (project && deps.sendFcmBadge)
      await sendAndroidBadge(devices, project, userId, badge, deps.sendFcmBadge, (token) =>
        deps.devices.removeToken(token),
      )
    await send(devices, { accountId: userId, aps: { badge } }, 'badge')
  }

  async function planNumber(run: NotifiableRun, conversation: PushConversation | null) {
    return deps.proposedPlanNumber(
      run.sessionId,
      {
        teamId: run.trace?.teamId ?? conversation?.teamId,
        userId: run.trace?.userId ?? run.userId,
      },
      new Date(run.createdAt),
    )
  }

  return {
    trackedKeys,
    async runEnded(run: NotifiableRun): Promise<void> {
      const outcome: TurnOutcome | null = classifyTurn({
        frames: run.frames,
        aborted: run.abortController.signal.aborted,
        awaitingAuthorization: run.awaitingAuthorization,
        awaitingDecision: run.awaitingDecision,
      })

      if (!outcome || (outcome.kind === 'approval' && run.approvalPushed)) return
      // Woken by a channel, it speaks there (channel_post); its last words are its own note.
      if (run.channelWoken && outcome.kind === 'finished') return
      await deliver({
        run,
        body: async (conversation) => {
          const plan = outcome.kind === 'failed' ? null : await planNumber(run, conversation)

          // Silence never hides approvals, errors, or plans discovered outside MCP.
          if (outcome.kind === 'finished' && !outcome.text.trim() && plan === null) return null

          return outcomeBody(outcome, plan)
        },
      })
    },
    async approvalRequested(run: NotifiableRun): Promise<void> {
      if (run.approvalPushed) return
      run.approvalPushed = true
      const toolName = approvalToolName(run.frames)

      await deliver({
        run,
        body: () => outcomeBody({ kind: 'approval', ...(toolName ? { toolName } : {}) }, null),
      })
    },
    /** Asks someone to act on a conversation; it opens there only for someone who can read it. */
    async briefing(
      userId: string,
      push: Alert & { deliveryId: string; sessionId: string; teamId: string },
      attempt: BriefingAttempt,
    ) {
      if (!deps.credentials() && !deps.fcmProject?.()) return true
      const devices = (await reachable(userId)).filter(
        (device) => !attempt.remaining || attempt.remaining.includes(deviceKey(device)),
      )

      if (!devices.length) return true
      const conversation = await deps.conversation(push.sessionId)

      if (!conversation || !(await deps.canRead(conversation, userId))) return true
      if (!attempt.remaining) await attempt.begin(devices.map(deviceKey))
      // Coalescing is a delay, never proof the provider accepted a notification.
      if (!admit(userId, `briefing:${push.deliveryId}`)) return false
      const badge = await deps.unreadCount(userId)
      const sent = await Promise.all(
        devices.map(async (device) => {
          const failures = await alertUser(userId, [device], push, conversation, badge)

          if (failures.length) return false
          await attempt.complete(deviceKey(device))

          return true
        }),
      )

      return sent.every(Boolean)
    },
    async nudge(userId: string, push: Alert & { sessionId: string }): Promise<void> {
      if (!deps.credentials() && !deps.fcmProject?.()) return
      const devices = await reachable(userId)

      if (devices.length === 0 || !admit(userId, `nudge:${push.deliveryId ?? push.sessionId}`))
        return
      const conversation = await deps.conversation(push.sessionId)
      const readable = conversation !== null && (await deps.canRead(conversation, userId))

      await alertUser(
        userId,
        devices,
        readable
          ? push
          : conversation?.workspace?.projectId
            ? { title: 'Ngertiin', body: 'Open the app to check for updates.' }
            : { ...push, sessionId: undefined },
        readable ? conversation : null,
      )
    },
    /** Reading on one device clears the badge on the others. Debounced per user. */
    badgeChanged(userId: string): void {
      if ((!deps.credentials() && !deps.fcmProject?.()) || badgePending.has(userId)) return
      badgePending.add(userId)
      deps.schedule(() => {
        void refreshBadge(userId).catch((error: unknown) => {
          logError('push.badge_failed', error)
        })
      }, BADGE_DEBOUNCE_MS)
    },
  }
}

let notifier: ReturnType<typeof createTurnNotifier> | null = null

function defaultNotifier() {
  notifier ??= createTurnNotifier({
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

/** Each user's devices, rate limited like any push; see sign-in-request.ts. */
export function notifyNudge(
  userIds: string[],
  push: Alert & { sessionId: string; teamId: string },
): void {
  for (const userId of userIds)
    background('push.nudge_failed', () => defaultNotifier().nudge(userId, push))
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
