// Loaded before the router, including when Android starts JS only for a background response.
import * as Notifications from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { Platform } from 'react-native'

import { servers } from '../api/servers'
import { copy } from '../copy'

import { answerFromNotification } from './answer'
import { envelope } from './payload'
import { allowed } from './push'
import { preference } from './push-store'
import { readPush } from './routes'
import { updateTurn } from './turn-notification'
import { saveUnread } from './widget-store'

import type { NotificationTaskPayload } from 'expo-notifications'

const TASK = 'ngertiin-notification'

export async function handleTask(data: NotificationTaskPayload) {
  if ('actionIdentifier' in data) {
    if (Platform.OS !== 'android') return
    const {
      actionIdentifier: action,
      notification: { request },
    } = data

    if (action !== 'deny' && action !== 'reply') return
    const target = readPush(request)

    if (!target) return
    const status = await answerFromNotification(data, allowed(), fetch)
    const { server, accountId, teamId, sessionId } = target
    const words = copy().push
    const sent = action === 'deny' ? words.denied : words.sent
    const body = status === 'sent' ? sent : status === 'expired' ? words.expired : words.uncertain

    // Never copy a grant, a command, or the answer itself into the local receipt.
    await Notifications.scheduleNotificationAsync({
      identifier: request.identifier,
      content: { title: 'Ngertiin', body, data: { server, accountId, teamId, sessionId } },
      trigger: { channelId: 'running' },
    })

    return
  }

  const item = envelope(data.data)

  if (item?.kind === 'activity' && typeof item.card === 'string') await updateTurn(item.card)
  if (item?.kind === 'badge') {
    const active = servers.active()
    const badge = Number(item.badge)

    if (
      active &&
      active.user.id === item.accountId &&
      servers.signedIn(active.id) &&
      preference(active.id).enabled &&
      item.server === active.origin &&
      Number.isSafeInteger(badge) &&
      badge >= 0
    ) {
      await Notifications.setBadgeCountAsync(badge)
      saveUnread(active.id, badge)
    }
  }
}

TaskManager.defineTask<NotificationTaskPayload>(TASK, async ({ data, error }) => {
  if (!error && data) await handleTask(data).catch(() => undefined)
})

export async function enableTask() {
  if (!(await TaskManager.isTaskRegisteredAsync(TASK))) await Notifications.registerTaskAsync(TASK)
}
