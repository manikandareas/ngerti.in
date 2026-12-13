import { sendAndroidAlert } from './badge'
import { sendIos } from './ios'
import { notificationIdentity } from './notification-identity'

import type { SESSION_ALERT_APS } from './apns'
import type { PushDevice } from './devices'
import type { PushConversation } from './notification-identity'
import type { TurnNotifierDeps } from './notify'

export type Alert = {
  deliveryId?: string
  title: string
  body: string
  subtitle?: string
  sessionId?: string
  teamId?: string
  aps?: Partial<typeof SESSION_ALERT_APS>
  speaker?: ReturnType<typeof notificationIdentity> // Not the conversation it opens: a Bot in a channel.
}

export function createPushSender(deps: TurnNotifierDeps) {
  const send = (devices: PushDevice[], payload: Record<string, unknown>, collapseId: string) =>
    sendIos(deps, devices, payload, collapseId)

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
    const { sessionId, teamId, aps, speaker, deliveryId, ...content } = push
    const alert = conversation?.workspace?.projectId
      ? { title: 'Ngertiin · Code', body: 'A Code task has an update.' }
      : content
    const projectId = deps.fcmProject?.()
    const badge = badgeCount ?? (await deps.unreadCount(userId))
    const agentIdentity = conversation ? (speaker ?? notificationIdentity(conversation)) : undefined

    const android =
      sessionId && teamId && deps.sendFcm && projectId
        ? await sendAndroidAlert(
            devices,
            projectId,
            {
              userId,
              teamId,
              sessionId,
              ...alert,
              badge,
              ...(agentIdentity ? { agentIdentity } : {}),
            },
            deps.sendFcm,
            (token) => deps.devices.removeToken(token),
          )
        : devices.filter((d) => d.platform === 'android')
    const ios = await send(
      devices,
      {
        aps: {
          alert,
          badge,
          sound: 'default',
          ...(sessionId ? { 'thread-id': sessionId } : {}),
          ...aps,
        },
        accountId: userId,
        ...(agentIdentity ? { agentIdentity } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(teamId ? { teamId } : {}),
      },
      deliveryId ?? sessionId ?? `nudge:${userId}`,
    )

    return [...android, ...ios]
  }

  return { send, reachable, alertUser }
}
