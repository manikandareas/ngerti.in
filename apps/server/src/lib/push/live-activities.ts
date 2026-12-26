import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { logError, logEvent } from '@/lib/observability'

import { apnsCredentials, isDeadToken, sendApns } from './apns'
import { beginLiveActivityStart, pushDeviceStore, takeLiveActivityPending } from './devices'
import { fcmProjectId, sendFcmActivity } from './fcm'
import {
  activityTitle,
  isActive,
  liveActivityCard,
  liveActivityPhase,
  liveActivityState,
  liveActivityStep,
  withAvatar,
} from './live-activity-card'
import { deliver, sendStep } from './live-activity-delivery'
import { liveActivityStore } from './live-activity-store'
import { watcherCanRead } from './watchers'

import type { LiveActivityDeps } from './live-activity-delivery'
import type { LiveActivityRow, LiveActivitySession, LiveActivityToken } from './live-activity-store'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

export type { LiveActivityRow, LiveActivityToken } from './live-activity-store'

// iOS ends a card 8 hours after it starts; an older token shows nothing.
export const LIVE_ACTIVITY_LIFETIME_MS = 8 * 60 * 60 * 1000

/** Android has no activity token, so its card goes by the phone; the FCM token
 *  is looked up for each send. */
const androidCardToken = (userId: string, deviceId: string) => `android:${userId}:${deviceId}`

/** Puts a session on an activity's card and brings that card up to the
 *  runtime's current state (a turn can end before the phone gets a token).
 *  The token is stored first, so a state arriving meanwhile either sees it or
 *  is the one read here. */
export async function registerLiveActivityToken(
  deps: LiveActivityDeps,
  sessionId: string,
  token: LiveActivityToken,
  row: LiveActivityRow,
  state: SessionExecutionState | null,
): Promise<void> {
  const added = await deps.liveActivities.addToken(sessionId, token, row)
  // A card the backend started: conversations that ran while it came up join it.
  const pending = token.deviceId
    ? (await deps.pendingRows(token.userId, token.deviceId)).filter(
        (p) => p.sessionId !== sessionId,
      )
    : []

  for (const { sessionId: id, ...pendingRow } of pending)
    await deps.liveActivities.addToken(id, token, pendingRow)
  const change = state
    ? await deps.liveActivities.advance(
        sessionId,
        { phase: liveActivityPhase(state), step: liveActivityStep(state) },
        new Date(deps.now()),
      )
    : null

  if (change?.send === 'phase') return deliver(deps, change.session, change.session.tokens)
  if (pending.length > 0 || (added.phase && added.phase !== 'running'))
    await deliver(deps, added, [token])
  if (change) await sendStep(deps, change)
}

/** Puts a conversation that started running on each watcher's card: the one
 *  their phone shows, or, on a phone without one, a new card started over
 *  APNs. That card's token comes back through `registerLiveActivityToken`.
 *  An Android phone's card needs no start: its first message shows it. */
async function join(deps: LiveActivityDeps, session: LiveActivitySession): Promise<void> {
  const credentials = deps.credentials()
  const project = deps.fcmProject()
  const conversation = credentials || project ? await deps.conversation(session.sessionId) : null

  if (!conversation) return
  const row = { teamId: conversation.teamId ?? '', title: activityTitle(conversation) }
  const listed = new Set(session.tokens.map((t) => t.token))
  const since = deps.now() - LIVE_ACTIVITY_LIFETIME_MS

  await Promise.all(
    (conversation.watcherIds ?? []).map(async (userId) => {
      if (!(await deps.canRead(conversation, userId))) return
      const devices = await deps.devices(userId)
      const cards = (await deps.liveActivities.tokensForUser(userId)).filter(
        (t) =>
          t.platform !== 'android' &&
          (t.registeredAt?.getTime() ?? 0) > since &&
          devices.some(
            (d) =>
              d.platform === 'ios' &&
              d.deviceId === t.deviceId &&
              d.authSessionId &&
              d.authSessionId === t.authSessionId &&
              d.environment === t.environment,
          ),
      )
      const android = devices
        .filter((d) => d.platform === 'android' && project && d.projectId === project)
        .map(({ deviceId, environment, authSessionId }): LiveActivityToken => ({
          authSessionId,
          token: androidCardToken(userId, deviceId),
          userId,
          platform: 'android',
          environment,
          deviceId,
        }))

      for (const card of [...cards, ...android]) {
        if (!listed.has(card.token))
          await deps.liveActivities.addToken(session.sessionId, card, row)
      }
      if (!credentials) return
      const starts = devices.flatMap(({ deviceId, environment, ...d }) =>
        d.platform === 'ios' &&
        d.liveActivityStartToken &&
        !cards.some((c) => c.deviceId === deviceId)
          ? [{ deviceId, deviceToken: d.liveActivityStartToken, environment }]
          : [],
      )

      await Promise.all(
        starts.map(async ({ deviceId, deviceToken, environment }) => {
          const pending = { sessionId: session.sessionId, ...row }

          if (!(await deps.startCard(userId, deviceId, pending))) return
          try {
            const response = await deps.send(credentials, {
              deviceToken,
              environment,
              pushType: 'liveactivity',
              payload: {
                aps: {
                  timestamp: Math.floor(deps.now() / 1000),
                  event: 'start',
                  'attributes-type': 'LiveActivityAttributes',
                  attributes: {},
                  'content-state': liveActivityState(
                    liveActivityCard([withAvatar({ ...session, ...row }, conversation)], {
                      server: deps.server,
                      accountId: userId,
                    }),
                  ),
                  alert: { title: row.title, body: 'Running' },
                },
              },
            })

            if (response.status !== 200) {
              logEvent('warn', 'push.live_activity.start_rejected', {
                status: response.status,
                reason: response.reason ?? null,
              })
              // No card is coming, so the next run may start one right away.
              await deps.pendingRows(userId, deviceId)
              if (isDeadToken(response)) await deps.clearStart(userId, deviceId, deviceToken)
            }
          } catch (error) {
            logError('push.live_activity.start_failed', error, { session_id: session.sessionId })
          }
        }),
      )
    }),
  )
}

/** Moves the session's Live Activities to the runtime's newest state. */
export async function recordLiveActivityState(
  deps: LiveActivityDeps,
  sessionId: string,
  state: SessionExecutionState,
): Promise<void> {
  const change = await deps.liveActivities.advance(
    sessionId,
    { phase: liveActivityPhase(state), step: liveActivityStep(state) },
    new Date(deps.now()),
  )

  if (!change) return
  if (change.send !== 'phase') return sendStep(deps, change)
  const changed = change.session

  if (!isActive(changed.phase)) return deliver(deps, changed, changed.tokens)
  await join(deps, changed)
  const session = (await deps.liveActivities.get(sessionId)) ?? changed

  await deliver(deps, session, session.tokens)
}

export const liveActivityDeps: LiveActivityDeps = {
  server: config.auth.publicBaseUrl,
  clearStart: (userId, deviceId, expected) =>
    pushDeviceStore.clearLiveActivityStartToken(userId, deviceId, expected),
  credentials: apnsCredentials,
  liveActivities: liveActivityStore,
  send: sendApns,
  fcmProject: fcmProjectId,
  sendActivity: sendFcmActivity,
  conversation: getConversationBySessionId,
  canRead: (conversation, userId) => watcherCanRead(conversation, userId),
  devices: pushDeviceStore.listForUser,
  removeDevice: pushDeviceStore.removeToken,
  startCard: beginLiveActivityStart,
  pendingRows: takeLiveActivityPending,
  now: Date.now,
  schedule: (work, delayMs) => {
    setTimeout(work, delayMs).unref()
  },
}

export function notifyLiveActivities(sessionId: string, state: SessionExecutionState): void {
  if (!apnsCredentials() && !fcmProjectId()) return
  void recordLiveActivityState(liveActivityDeps, sessionId, state).catch((error: unknown) => {
    logError('push.live_activity_failed', error)
  })
}
