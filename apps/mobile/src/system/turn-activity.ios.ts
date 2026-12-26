import { requireOptionalNativeModule } from 'expo'
import { addPushToStartTokenListener } from 'expo-widgets'
import { AppState } from 'react-native'

import { servers } from '../api/servers'
import { apiFor } from '../api/use-server'

import { readCard } from './card'
import { current, iosEnvironment, registerPush, rotateStartToken } from './push'
import { onPreference, preference } from './push-store'
import { serverFor } from './routes'
import { turnActivity } from './turn-view'

import type { EventSubscription } from 'expo'

type Activity = ReturnType<typeof turnActivity.getInstances>[number]

// Expo's factory lists instances but does not expose the props of a remotely started one.
// The small ExpoWidgets patch lets us match a token to its own account, including on cold start.
const native = requireOptionalNativeModule<{
  getActivityProps(id: string): string | null
  addListener(event: 'onActivityStarted', callback: () => void): EventSubscription
}>('ExpoWidgets')

function owner(activity: Activity) {
  const raw = native?.getActivityProps(activity.getId())
  const card = raw && readCard(raw)
  const first = card && card.sessions[0]

  if (!first || !card?.accountId || !card.server) return null
  const server = serverFor({ server: card.server, accountId: card.accountId, teamId: first.teamId })

  return server && preference(server.id).enabled ? { server, first } : null
}

export function observeTurns() {
  if (!native?.getActivityProps) return () => undefined
  const listeners = new Map<string, EventSubscription>()
  const registered = new Map<string, string>()
  let stopped = false

  async function bind(activity: Activity, token: string) {
    const id = activity.getId()
    const target = owner(activity)

    if (stopped || !target || registered.get(id) === token) return
    const { server, first } = target

    registered.set(id, token)
    try {
      const ready = await registerPush(server, { refresh: true })
      const environment = await iosEnvironment()
      const { deviceId, enabled } = preference(server.id)

      if (ready !== 'on' || !environment || !deviceId || !enabled || !current(server) || stopped) {
        registered.delete(id)

        return
      }
      await apiFor(server).send('PUT', '/push/live-activities', {
        sessionId: first.id,
        teamId: first.teamId,
        deviceId,
        token,
        environment,
      })
    } catch {
      // Try again on the next foreground, without replaying an older rotated token.
      if (registered.get(id) === token) registered.delete(id)
    }
  }

  function inspect() {
    if (stopped) return
    const instances = turnActivity.getInstances()
    const keep = new Set<string>()

    for (const activity of instances) {
      const id = activity.getId()

      if (!owner(activity)) {
        void activity.end('immediate').catch(() => undefined)
        continue
      }
      keep.add(id)
      if (!listeners.has(id))
        listeners.set(
          id,
          activity.addPushTokenListener(({ pushToken }) => void bind(activity, pushToken)),
        )
      if (!registered.has(id))
        void activity
          .getPushToken()
          .then((token) => {
            if (token && keep.has(id) && !registered.has(id)) void bind(activity, token)
          })
          .catch(() => undefined)
    }

    for (const [id, listener] of listeners) {
      if (keep.has(id)) continue
      listener.remove()
      listeners.delete(id)
      registered.delete(id)
    }
  }

  const starts = addPushToStartTokenListener(({ activityPushToStartToken }) =>
    rotateStartToken(activityPushToStartToken),
  )
  const incoming = native.addListener('onActivityStarted', inspect)
  const resume = AppState.addEventListener('change', (next) => {
    if (next === 'active') inspect()
  })
  const stopSession = servers.subscribe(inspect)
  const stopPreferences = onPreference(inspect)

  inspect()

  return () => {
    stopped = true
    starts.remove()
    incoming.remove()
    resume.remove()
    stopSession()
    stopPreferences()
    for (const item of listeners.values()) item.remove()
  }
}
