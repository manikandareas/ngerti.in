import { sendAndroidAlert } from './badge'
import { collapseId, pushCategory } from './decision'
import { botIdentity } from './fcm'
import { sendIos } from './ios'
import { notificationIdentity } from './notification-identity'

import type { SESSION_ALERT_APS } from './apns'
import type { PushDecision } from './decision'
import type { PushDevice } from './devices'
import type { PushConversation } from './notification-identity'
import type { TurnNotifierDeps } from './turn-notifier'

export type Alert = {
  deliveryId?: string
  title: string
  body: string
  subtitle?: string
  sessionId?: string
  teamId?: string
  aps?: Partial<typeof SESSION_ALERT_APS>
  decision?: PushDecision
  withdrawal?: string
  reply?: boolean
  speaker?: ReturnType<typeof notificationIdentity> // Not the conversation it opens: a Bot in a channel.
}

export function createPushSender(deps: TurnNotifierDeps) {
  const send = (devices: PushDevice[], payload: Record<string, unknown>, id: string) =>
    sendIos(deps, devices, payload, id)

  /** This user's devices that what is configured can reach. */
  async function reachable(userId: string): Promise<PushDevice[]> {
    const projectId = deps.fcmProject?.()

    return (await deps.devices.listForUser(userId)).filter((device) =>
      device.platform === 'ios'
        ? Boolean(deps.credentials())
        : Boolean(deps.sendFcm) && Boolean(projectId) && device.projectId === projectId,
    )
  }

  /** One alert; without a conversation it opens the app, and Android, which needs one, is skipped. */
  async function alertUser(
    userId: string,
    devices: PushDevice[],
    push: Alert,
    conversation?: PushConversation | null,
    badgeCount?: number,
  ): Promise<PushDevice[]> {
    const { sessionId, teamId, aps, speaker, deliveryId, decision, withdrawal, reply, ...content } =
      push
    const alert =
      !withdrawal && conversation?.workspace?.projectId
        ? { title: 'Ngertiin · Code', body: 'A Code task has an update.' }
        : content
    const projectId = deps.fcmProject?.()
    const badge = badgeCount ?? (await deps.unreadCount(userId))
    const agentIdentity = conversation ? (speaker ?? notificationIdentity(conversation)) : undefined
    const server = deps.server
    const category =
      (decision ? decision.answerToken : reply) && !withdrawal ? pushCategory(decision) : undefined

    const android =
      sessionId && teamId && deps.sendFcm && projectId
        ? await sendAndroidAlert(
            devices,
            projectId,
            {
              userId,
              teamId,
              sessionId,
              server,
              decision,
              withdrawal,
              reply: Boolean(reply),
              ...alert,
              badge,
              ...(agentIdentity ? { agentIdentity } : {}),
            },
            deps.sendFcm,
            (token) =>
              deps.devices.removeToken(
                token,
                devices.find((d) => d.token === token)?.registrationId,
              ),
          )
        : devices.filter((d) => d.platform === 'android')
    const ios = await sendIos(
      deps,
      devices,
      {
        aps: {
          alert,
          badge,
          ...(withdrawal ? { 'interruption-level': 'passive' } : { sound: 'default', ...aps }),
          ...(sessionId ? { 'thread-id': sessionId } : {}),
          ...(category ? { category } : {}),
          ...(decision ? { 'interruption-level': 'time-sensitive' } : {}),
        },
        server,
        accountId: userId,
        ...(decision ? { decision } : {}),
        ...(agentIdentity ? { agentIdentity, ...botIdentity(agentIdentity) } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(teamId ? { teamId } : {}),
      },
      collapseId(
        deliveryId ?? sessionId ?? `nudge:${userId}`,
        withdrawal ? { id: withdrawal } : decision,
      ),
      withdrawal
        ? { priority: 5 }
        : decision?.expiresAt
          ? { expiresAt: Date.parse(decision.expiresAt) }
          : undefined,
    )

    return [...android, ...ios]
  }

  return { send, reachable, alertUser }
}
