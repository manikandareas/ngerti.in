import { createHash } from 'node:crypto'

import { createPushAdmitter } from './admit'
import { SESSION_ALERT_APS } from './apns'
import { createBadgeNotifier } from './badge'
import { latestApproval, pushDecision } from './decision'
import { createDecisionAlerts } from './decision-alerts'
import { createPushSender } from './sender'
import { classifyTurn, conversationTitle, outcomeBody } from './turn-outcome'

import type { sendFcmBadge } from './fcm'
import type { ApnsCredentials, ApnsRequest, ApnsResponse } from './apns'
import type { DecisionScope } from './answers'
import type { DecisionAlerts } from './decision-alerts'
import type { PushDevice, PushDeviceStore } from './devices'
import type { FcmRequest, FcmResponse } from './fcm'
import type { PushConversation } from './notification-identity'
import type { Alert } from './sender'
import type { NotifiableRun, TurnOutcome } from './turn-outcome'

export type TurnNotifierDeps = {
  server: string
  decisions?: DecisionAlerts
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

export type BriefingAttempt = {
  remaining?: string[]
  begin: (keys: string[]) => Promise<void>
  complete: (key: string) => Promise<void>
}
const deviceKey = (device: PushDevice) =>
  createHash('sha256')
    .update(JSON.stringify([device.userId, device.platform, device.deviceId]))
    .digest('hex')

export type NudgeAudience = 'reader' | 'watcher'

type Delivery = {
  run: NotifiableRun
  kind: TurnOutcome['kind']
  body: (conversation: PushConversation | null) => Promise<string | null> | string | null
}

export function createTurnNotifier(deps: TurnNotifierDeps) {
  const { admit, trackedKeys } = createPushAdmitter(deps.now)
  const sender = createPushSender(deps)
  const { reachable, alertUser } = sender
  const alerts = createDecisionAlerts(deps, sender, admit)

  async function deliver({ run, body, kind }: Delivery): Promise<void> {
    if (!deps.credentials() && !deps.fcmProject?.()) return
    const permission = kind === 'approval' ? pushDecision(run, null, deps.now()) : undefined
    if (kind === 'approval' && !permission) {
      // A stale or malformed OpenAB wait must not fall through to a generic alert for all watchers.
      const id = latestApproval(run.frames)?.approvalId
      if (typeof id === 'string' && id.startsWith('openab:')) return
    }
    const conversation = await deps.conversation(run.sessionId)
    if (!conversation || conversation.archivedAt) return
    const teamId = conversation.teamId ?? run.trace?.teamId
    if (run.trace?.teamId && teamId !== run.trace.teamId) return
    const selected =
      kind === 'finished' ? pushDecision({ frames: [] }, conversation, deps.now()) : permission
    if (permission && !teamId) return
    const ask =
      selected?.kind === 'question'
        ? conversation.inputRequests?.find((item) => item.id === selected.id)
        : undefined
    // Channel questions are delivered at registration: their turns do not post a final answer.
    if (
      selected &&
      teamId &&
      (!ask || (!ask.channelId && ask.askedAt.getTime() >= run.createdAt))
    ) {
      if (
        conversation.userId !== run.userId ||
        run.abortController.signal.aborted ||
        (run.trace?.userId && run.trace.userId !== run.userId) ||
        (run.channelIds?.length ?? 0) > 1 ||
        (run.channelWoken && !run.channelIds?.length)
      )
        return
      await alerts.request(
        {
          teamId,
          sessionId: run.sessionId,
          userId: run.userId,
          channelId: run.channelIds?.[0],
          kind: selected.kind,
          id: selected.id,
        },
        selected,
      )
      return
    }
    let text: Promise<string | null> | undefined

    await Promise.all(
      (conversation?.watcherIds ?? []).map(async (userId) => {
        if (conversation.memberArchivedAt?.[userId] || !(await deps.canRead(conversation, userId)))
          return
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
            reply: kind === 'finished',
          },
          conversation,
        )
      }),
    )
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
    decisionsClosed: alerts.decisionsClosed,
    decisionClosed: alerts.close,
    questionRequested: (scope: DecisionScope) =>
      alerts.request(scope, { kind: 'question', id: scope.id }),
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
        kind: outcome.kind,
        body: async (conversation) => {
          const plan = outcome.kind === 'failed' ? null : await planNumber(run, conversation)

          // Silence never hides approvals, errors, or plans discovered outside MCP.
          if (outcome.kind === 'finished' && !outcome.text.trim() && plan === null) return null

          return outcomeBody(outcome, plan)
        },
      })
    },
    async approvalRequested(run: NotifiableRun): Promise<void> {
      if (run.approvalPushed && !pushDecision(run, null, deps.now())) return
      run.approvalPushed = true

      await deliver({
        run,
        kind: 'approval',
        body: () => outcomeBody({ kind: 'approval' }, null),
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
    async nudge(
      userId: string,
      push: Alert & { sessionId: string },
      audience?: NudgeAudience,
    ): Promise<void> {
      if (!deps.credentials() && !deps.fcmProject?.()) return
      const devices = await reachable(userId)

      if (devices.length === 0 || !admit(userId, `nudge:${push.deliveryId ?? push.sessionId}`))
        return
      const conversation = await deps.conversation(push.sessionId)
      const readable = conversation !== null && (await deps.canRead(conversation, userId))
      // Sign-in nudges can reach a signer outside the chat. Message previews cannot.
      if (
        audience &&
        (!readable ||
          conversation?.teamId !== push.teamId ||
          conversation?.archivedAt ||
          conversation?.memberArchivedAt?.[userId] ||
          (audience === 'watcher' && !conversation?.watcherIds?.includes(userId)))
      )
        return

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
    badgeChanged: createBadgeNotifier(deps, sender.send),
  }
}
