import { logEvent } from '@/lib/observability'
import { ANSWER_TTL_SECONDS } from './answers'
import { collapseId } from './decision'
import { conversationTitle } from './turn-outcome'

import type { answerTokens, DecisionScope } from './answers'
import type { PushDecision } from './decision'
import type { currentDecision, watchedSource } from './decision-access'
import type { TurnNotifierDeps } from './turn-notifier'
import type { OpenAlert, OpenAlerts } from './open-decisions'
import type { createPushSender } from './sender'

export type DecisionAlerts = {
  current: typeof currentDecision
  watched: typeof watchedSource
  mint: typeof answerTokens.mint
  open: OpenAlerts
}

export function createDecisionAlerts(
  deps: TurnNotifierDeps,
  sender: ReturnType<typeof createPushSender>,
  admit: (userId: string, sessionId: string) => boolean,
) {
  const store = deps.decisions
  const { reachable, alertUser } = sender

  async function replace(alert: OpenAlert, text?: string) {
    if (!store || !(await store.open.take(alert))) return
    const { userId, teamId, sessionId, channelId, id, registrationIds, expiresAt } = alert
    if (!(await store.watched(alert))) return
    const devices = (await reachable(userId)).filter(
      (d) => d.registrationId && registrationIds.includes(d.registrationId),
    )
    if (!devices.length) return
    const timedOut = expiresAt !== undefined && expiresAt <= deps.now()

    await alertUser(userId, devices, {
      title: 'Ngertiin',
      body: text ?? (timedOut ? 'This request timed out' : 'Already answered'),
      sessionId: channelId ?? sessionId,
      teamId,
      withdrawal: id,
    })
  }

  async function close(sessionId: string, kind: DecisionScope['kind'], id: string, text?: string) {
    if (!store) return
    const alerts = await store.open.list(sessionId)
    await Promise.all(
      alerts.filter((a) => a.kind === kind && a.id === id).map((alert) => replace(alert, text)),
    )
  }

  async function decisionsClosed(sessionId: string, stillOpen: readonly string[], text?: string) {
    if (!store) return
    const alerts = await store.open.list(sessionId)
    await Promise.all(
      alerts
        .filter((a) => a.kind === 'permission' && !stillOpen.includes(a.id))
        .map((alert) => replace(alert, text)),
    )
  }

  async function request(scope: DecisionScope, candidate: PushDecision) {
    if (!store || (!deps.credentials() && !deps.fcmProject?.())) return
    const current = await store.current(scope)
    if (!current) return
    const { source, expected, actionable } = current
    const { userId, teamId, sessionId, channelId } = scope
    // Never forward private run fields or a token from an incoming frame.
    const expiresAt =
      current.expiresAt ?? (candidate.expiresAt ? Date.parse(candidate.expiresAt) : undefined)
    const decision: PushDecision | undefined =
      scope.kind === 'permission' && expiresAt
        ? { kind: 'permission', id: scope.id, expiresAt: new Date(expiresAt).toISOString() }
        : scope.kind === 'question' && actionable
          ? { kind: 'question', id: scope.id }
          : undefined
    const devices = await reachable(userId)
    if (!devices.length || !admit(userId, collapseId(sessionId, candidate))) return
    const badge = await deps.unreadCount(userId)
    const delivered = await Promise.all(
      devices.map(async (device) => {
        const { deviceId, registrationId, authSessionId } = device
        if (!registrationId || !authSessionId || device.userId !== userId) return
        const until = expiresAt ?? deps.now() + ANSWER_TTL_SECONDS * 1000
        if (until <= deps.now()) return
        const token =
          decision && actionable && device.lockScreenAnswers === true
            ? await store.mint(
                { ...scope, deviceId, registrationId, authSessionId, expiresAt: until, expected },
                (until - deps.now()) / 1000,
              )
            : null
        if (until <= deps.now()) return
        const failed = await alertUser(
          userId,
          [device],
          {
            sessionId: channelId ?? sessionId,
            teamId,
            title: conversationTitle(source),
            body:
              scope.kind === 'permission'
                ? 'Waiting for your approval'
                : 'A question is waiting for you',
            ...(decision
              ? { decision: token ? { ...decision, answerToken: token } : decision }
              : {}),
          },
          source,
          badge,
        )
        return failed.length ? undefined : registrationId
      }),
    )
    const registrationIds = delivered
      .filter((id): id is string => !!id)
      .sort((a, b) => a.localeCompare(b))
    if (!registrationIds.length || !decision) return
    const alert = { ...scope, registrationIds, expiresAt }
    await store.open.add(alert)
    // The answer may have landed while APNs or FCM was still accepting the first push.
    const after = await store.current(scope)
    if (!after) {
      await replace(alert)
      return
    }
    if (
      expected &&
      (expected.version !== after.expected?.version ||
        expected.category !== after.expected?.category)
    ) {
      await replace(alert, 'This question changed')
      return
    }
    if (expiresAt)
      deps.schedule(
        () => {
          void replace(alert, 'This request timed out').catch(() =>
            logEvent('warn', 'push.withdrawal_failed', {}),
          )
        },
        Math.max(0, expiresAt - deps.now()),
      )
  }

  return { request, close, decisionsClosed }
}
