import { logError, logEvent } from '@/lib/observability'

import type { createPushSender } from './sender'
import type { TurnNotifierDeps } from './turn-notifier'
import type { PushDevice } from './devices'
import type { FcmRequest, FcmResponse, sendFcmBadge } from './fcm'

export async function sendAndroidBadge(
  devices: PushDevice[],
  project: string,
  userId: string,
  badge: number,
  send: typeof sendFcmBadge,
  remove: (token: string) => Promise<void>,
): Promise<void> {
  await Promise.all(
    devices
      .filter((device) => device.platform === 'android' && device.projectId === project)
      .map(async (device) => {
        try {
          const response = await send(project, device.token, userId, badge)

          if (response.deadToken) await remove(device.token)
          else if (response.status !== 200)
            logEvent('warn', 'push.fcm.rejected', { status: response.status })
        } catch {
          logEvent('warn', 'push.fcm.send_failed', { kind: 'badge' })
        }
      }),
  )
}

export async function sendAndroidAlert(
  devices: PushDevice[],
  project: string,
  request: Omit<FcmRequest, 'token'>,
  send: (projectId: string, request: FcmRequest) => Promise<FcmResponse>,
  remove: (token: string) => Promise<void>,
): Promise<PushDevice[]> {
  const failed: PushDevice[] = []

  await Promise.all(
    devices
      .filter((device) => device.platform === 'android')
      .map(async (device) => {
        try {
          const response = await send(project, { ...request, token: device.token })

          if (response.deadToken) await remove(device.token)
          else if (response.status !== 200) {
            failed.push(device)
            logEvent('warn', 'push.fcm.rejected', { status: response.status })
          }
        } catch {
          failed.push(device)
          // Authentication/transport errors can contain credentials: never log raw provider errors.
          logEvent('warn', 'push.fcm.send_failed', { session_id: request.sessionId })
        }
      }),
  )

  return failed
}

export const BADGE_DEBOUNCE_MS = 5_000

export function createBadgeNotifier(
  deps: TurnNotifierDeps,
  send: ReturnType<typeof createPushSender>['send'],
) {
  const badgePending = new Set<string>()

  async function refreshBadge(userId: string): Promise<void> {
    badgePending.delete(userId)
    const devices = await deps.devices.listForUser(userId)

    if (devices.length === 0) return
    const badge = await deps.unreadCount(userId)
    const project = deps.fcmProject?.()

    if (project && deps.sendFcmBadge)
      await sendAndroidBadge(devices, project, userId, badge, deps.sendFcmBadge, (token) =>
        deps.devices.removeToken(
          token,
          devices.find((device) => device.token === token)?.registrationId,
        ),
      )
    await send(
      devices,
      {
        server: deps.server,
        accountId: userId,
        kind: 'badge',
        badge,
        aps: { badge, 'content-available': 1 },
      },
      'badge',
    )
  }

  /** Reading on one device clears the badge on the others. Debounced per user. */
  return function badgeChanged(userId: string): void {
    if ((!deps.credentials() && !deps.fcmProject?.()) || badgePending.has(userId)) return
    badgePending.add(userId)
    deps.schedule(() => {
      void refreshBadge(userId).catch((error: unknown) => {
        logError('push.badge_failed', error)
      })
    }, BADGE_DEBOUNCE_MS)
  }
}
