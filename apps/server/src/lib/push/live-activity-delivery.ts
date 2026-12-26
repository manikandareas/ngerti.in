import { logError, logEvent } from '@/lib/observability'

import { isDeadToken } from './apns'
import { isFinished, liveActivityCard, liveActivityState, withAvatar } from './live-activity-card'
import { LIVE_ACTIVITY_STEP_MS } from './live-activity-store'

import type { ApnsCredentials, ApnsRequest, ApnsResponse } from './apns'
import type { PushDevice, beginLiveActivityStart, takeLiveActivityPending } from './devices'
import type { sendFcmActivity } from './fcm'
import type { CardSession } from './live-activity-card'
import type {
  LiveActivityChange,
  LiveActivitySession,
  LiveActivityStore,
  LiveActivityToken,
} from './live-activity-store'
import type { PushConversation } from './notification-identity'

// How long the card stays on the Lock Screen once nothing runs.
export const LIVE_ACTIVITY_DISMISS_S = 30 * 60
// Resends after a throttled or failed APNs request.
export const LIVE_ACTIVITY_RETRY_MS = [5_000, 30_000, 120_000]

export type LiveActivityDeps = {
  server: string
  clearStart: (userId: string, deviceId: string, expectedToken: string) => Promise<void>
  credentials: () => ApnsCredentials | null
  liveActivities: LiveActivityStore
  send: (credentials: ApnsCredentials, request: ApnsRequest) => Promise<ApnsResponse>
  fcmProject: () => string | null
  sendActivity: typeof sendFcmActivity
  conversation: (sessionId: string) => Promise<PushConversation | null>
  canRead: (conversation: PushConversation, userId: string) => Promise<boolean>
  devices: (userId: string) => Promise<PushDevice[]>
  removeDevice: (token: string, registrationId?: string) => Promise<void>
  /** False while the phone waits for a card already started; `pending` then waits too. */
  startCard: typeof beginLiveActivityStart
  pendingRows: typeof takeLiveActivityPending
  now: () => number
  schedule: (work: () => void, delayMs: number) => void
}

type LiveActivityCard = ReturnType<typeof liveActivityCard>

/** The card's sessions its user may still see: access can end after a session
 *  joined the card, and an Android card holds only what its user watches. */
async function visibleSessions(
  deps: LiveActivityDeps,
  token: LiveActivityToken,
  listed: LiveActivitySession[],
): Promise<CardSession[]> {
  const rows = await Promise.all(
    listed.map(async (session) => {
      const conversation = await deps.conversation(session.sessionId)

      if (!conversation || !(await deps.canRead(conversation, token.userId))) return []
      if (token.platform === 'android' && !conversation.watcherIds?.includes(token.userId))
        return []

      return [withAvatar(session, conversation)]
    }),
  )

  return rows.flat()
}

type Outcome = { status: number; reason?: string; dead: boolean }

async function sendIosCard(
  deps: LiveActivityDeps,
  credentials: ApnsCredentials,
  token: LiveActivityToken,
  card: LiveActivityCard,
  { ends, quiet }: { ends: boolean; quiet: boolean },
): Promise<Outcome> {
  const now = Math.floor(deps.now() / 1000)
  // A card left without rows shows nothing, so it goes at once.
  const dismissal = card.sessions.length > 0 ? now + LIVE_ACTIVITY_DISMISS_S : now
  const response = await deps.send(credentials, {
    deviceToken: token.token,
    environment: token.environment,
    pushType: 'liveactivity',
    ...(quiet ? { priority: 5 as const } : {}),
    payload: {
      aps: {
        timestamp: now,
        event: ends ? 'end' : 'update',
        'content-state': liveActivityState(card),
        ...(ends ? { 'dismissal-date': dismissal } : {}),
      },
    },
  })

  return { ...response, dead: isDeadToken(response) }
}

async function sendAndroidCard(
  deps: LiveActivityDeps,
  project: string,
  device: PushDevice | undefined,
  card: LiveActivityCard,
  asOf: number,
): Promise<Outcome> {
  // Signed out, or registered with another Firebase project: nothing can reach it.
  if (device?.projectId !== project) return { status: 0, dead: true }
  const response = await deps.sendActivity(project, device.token, JSON.stringify({ ...card, asOf }))

  if (response.deadToken) await deps.removeDevice(device.token, device.registrationId)

  return { status: response.status, dead: response.deadToken }
}

/** Sends one phone its whole card. Once every row is done or stopped the card
 *  ends; until then it updates. The token is dropped only once the card has
 *  ended or can never arrive. True when the send must be tried again. */
async function sendCard(
  deps: LiveActivityDeps,
  token: LiveActivityToken,
  stepOnly: boolean,
  attempt: number,
): Promise<boolean> {
  const platform = token.platform ?? 'ios'
  const credentials = deps.credentials()
  const project = deps.fcmProject()

  if (platform === 'ios' ? !credentials : !project) return false
  // Order Android snapshots by when we started reading, not by when FCM finishes.
  const asOf = deps.now()
  const listed = await deps.liveActivities.forToken(token.token)

  if (listed.length === 0) return false
  const device =
    token.deviceId && token.authSessionId
      ? (await deps.devices(token.userId)).find(
          (d) =>
            d.deviceId === token.deviceId &&
            d.platform === platform &&
            d.authSessionId === token.authSessionId &&
            d.environment === token.environment,
        )
      : undefined
  // A later sign-in on the same installation cannot revive an old card.
  const shown = device ? await visibleSessions(deps, token, listed) : []
  const card = liveActivityCard(shown, { server: deps.server, accountId: token.userId })
  const ends = shown.every((s) => isFinished(s.phase))
  const quiet = stepOnly && !ends
  const outcome =
    platform === 'android'
      ? await sendAndroidCard(deps, project ?? '', device, card, asOf)
      : await sendIosCard(deps, credentials!, token, card, { ends, quiet })

  if (outcome.dead) {
    await deps.liveActivities.removeToken(token.token)
  } else if (outcome.status !== 200) {
    logEvent('warn', 'push.live_activity.rejected', {
      platform,
      status: outcome.status,
      reason: outcome.reason ?? null,
      attempt,
    })

    // The next step replaces a lost one.
    return !quiet
  } else if (ends) {
    // An Android card keeps its name, so a run that joined meanwhile keeps it too.
    await deps.liveActivities.removeToken(
      token.token,
      platform === 'android' ? listed[0]?.updatedAt : undefined,
    )
  }

  return false
}

/** Brings each token's card up to date. A failed send is retried, so a
 *  throttled end still reaches the phone, unless the phase changed meanwhile
 *  (its own delivery covers those tokens). */
export async function deliver(
  deps: LiveActivityDeps,
  session: LiveActivitySession,
  tokens: LiveActivityToken[],
  { stepOnly = false, attempt = 0 } = {},
): Promise<void> {
  const retry: LiveActivityToken[] = []

  await Promise.all(
    tokens.map(async (token) => {
      try {
        if (await sendCard(deps, token, stepOnly, attempt)) retry.push(token)
      } catch (error) {
        const facts = { session_id: session.sessionId, attempt }

        // FCM authentication errors can contain credentials: never log them raw.
        if (token.platform === 'android')
          logEvent('warn', 'push.live_activity.send_failed', { ...facts, platform: 'android' })
        else logError('push.live_activity.send_failed', error, facts)
        if (!stepOnly) retry.push(token)
      }
    }),
  )
  const delay = LIVE_ACTIVITY_RETRY_MS[attempt]

  if (retry.length > 0 && delay !== undefined) {
    deps.schedule(() => {
      void retryIfCurrent(deps, session, retry, attempt + 1).catch((error: unknown) => {
        logError('push.live_activity_failed', error)
      })
    }, delay)
  }
}

async function retryIfCurrent(
  deps: LiveActivityDeps,
  session: LiveActivitySession,
  tokens: LiveActivityToken[],
  attempt: number,
): Promise<void> {
  const current = await deps.liveActivities.get(session.sessionId)

  if (!current || current.phase !== session.phase) return
  const registered = tokens.filter((t) => current.tokens.some((c) => c.token === t.token))

  if (registered.length > 0) await deliver(deps, current, registered, { attempt })
}

/** Sends a step that changed within its phase, now or when its turn comes. */
export async function sendStep(deps: LiveActivityDeps, change: LiveActivityChange): Promise<void> {
  const { session, send } = change

  if (session.tokens.length === 0) return
  if (send === 'step') return deliver(deps, session, session.tokens, { stepOnly: true })
  const due = (session.sentAt?.getTime() ?? 0) + LIVE_ACTIVITY_STEP_MS

  deps.schedule(
    () => {
      void deps.liveActivities
        .advance(session.sessionId, null, new Date(deps.now()))
        .then((next) => (next ? sendStep(deps, next) : undefined))
        .catch((error: unknown) => {
          logError('push.live_activity_failed', error)
        })
    },
    Math.max(0, due - deps.now()),
  )
}
