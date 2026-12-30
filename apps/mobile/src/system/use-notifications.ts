import * as Notifications from 'expo-notifications'
import { router, usePathname } from 'expo-router'
import { useEffect } from 'react'
import { AppState } from 'react-native'

import { keys, queryClient } from '../api/queries'
import { servers } from '../api/servers'
import { copy } from '../copy'
import { snack } from '../kit/snack'

import { registerCategories } from './categories'
import { enableTask } from './notification-task'
import { onDelivery } from './offer'
import { offerUpdates } from './prompt'
import { refreshDevices, rotateToken, syncOrigins } from './push'
import { onPreference, preference } from './push-store'
import { openPush, readPush, serverFor } from './routes'
import { observeTurns } from './turn-activity'
import { clearTurn } from './turn-notification'
import { syncWidgetAccount } from './widget-store'

import type { PushData } from './payload'

const hidden = {
  shouldShowBanner: false,
  shouldShowList: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
}
let lastResponse: string | undefined

function refresh(data: PushData) {
  const target = serverFor(data)

  if (!target) return
  const { id, teamId } = target

  for (const queryKey of [
    keys.decisions(id, teamId),
    keys.conversations(id, teamId),
    keys.work(id, teamId, data.sessionId),
    [id, 'permissions'],
  ])
    void queryClient.invalidateQueries({ queryKey })
  void queryClient.invalidateQueries({ queryKey: keys.conversation(id, data.sessionId) })
}

function respond(response: Notifications.NotificationResponse) {
  const { notification, actionIdentifier: action } = response
  const { identifier } = notification.request
  const key = [identifier, notification.date, action].join('/')

  if (lastResponse === key) return
  lastResponse = key
  Notifications.clearLastNotificationResponse()
  // The background task or the iOS delegate alone owns these actions.
  if (action === 'deny' || action === 'reply') return
  const data = readPush(notification.request)

  if (!data) return
  refresh(data)
  openPush(data, (href) => router.push(href), action)
}

export function useNotifications() {
  const path: string = usePathname()

  useEffect(() => {
    Notifications.setNotificationHandler({
      handleNotification: async ({ request }) => {
        const data = readPush(request)

        if (!data) return hidden
        if (AppState.currentState !== 'active')
          return { ...hidden, shouldShowBanner: true, shouldShowList: true }
        refresh(data)
        if (serverFor(data)?.id === servers.active()?.id && path === `/chat/${data.sessionId}`)
          return hidden
        const words = copy().push

        snack.show({
          text: data.decision ? words.decision : words.message,
          see: () => openPush(data, (href) => router.push(href)),
        })

        return hidden
      },
    })

    return () => Notifications.setNotificationHandler(null)
  }, [path])

  useEffect(() => {
    const stopOrigins = syncOrigins()
    const stopOffers = onDelivery((step) => void offerUpdates(step).catch(() => undefined))
    const stopActivity = observeTurns()
    const stopRemoval = servers.onRemove(clearTurn)
    const stopDisabled = onPreference(() => {
      for (const { id } of servers.list()) if (!preference(id).enabled) clearTurn(id)
    })
    const reset = () => {
      refreshDevices()
      try {
        syncWidgetAccount()
      } catch {
        // The widget extension is optional.
      }
    }
    const stopServers = servers.subscribe(reset)
    const response = Notifications.addNotificationResponseReceivedListener(respond)
    const last = Notifications.getLastNotificationResponse()

    if (last) respond(last)
    void Promise.all([registerCategories(), enableTask()]).catch(() => undefined)
    reset()
    const rotation = Notifications.addPushTokenListener(({ data }) => {
      if (typeof data === 'string') rotateToken(data)
    })
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshDevices()
    })

    return () => {
      stopOrigins()
      stopOffers()
      stopActivity()
      stopDisabled()
      stopRemoval()
      stopServers()
      rotation.remove()
      response.remove()
      foreground.remove()
    }
  }, [])
}
