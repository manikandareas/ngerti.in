import { Alert, AppState } from 'react-native'

import { servers } from '../api/servers'
import { apiFor } from '../api/use-server'
import { copy } from '../copy'
import { snack } from '../kit/snack'

import { current, otherAccount, registerPush, supported } from './push'
import { preference, proposed, remember } from './push-store'

import type { Milestone } from './offer'
import type { MobileConfig } from '../api/config'
import type { Server } from '../api/servers'

let offering: Promise<boolean> | undefined

async function offer(server: Server) {
  if (AppState.currentState !== 'active' || servers.active() !== server) return false
  const config = await apiFor(server).get<MobileConfig>('/mobile/config')

  if (
    !supported(config) ||
    !current(server) ||
    servers.active() !== server ||
    proposed(server.id) ||
    AppState.currentState !== 'active'
  )
    return false
  const words = copy().push

  remember(server.id, { enabled: false, answers: false })
  const agreed = await new Promise<boolean>((resolve) =>
    Alert.alert(
      words.ask,
      otherAccount(server) ? words.replacement : words.updatesNote,
      [
        { text: words.later, style: 'cancel', onPress: () => resolve(false) },
        { text: words.allow, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  )

  if (!agreed || !current(server)) return false
  try {
    const result = await registerPush(server)

    if (result !== 'on') snack.show({ text: words[result] })

    return result === 'on'
  } catch {
    snack.show({ text: words.failed })

    return false
  }
}

/** Ask only after a successful server acknowledgement. Never re-watch an existing muted chat. */
export async function offerUpdates({ server, firstMessage }: Milestone) {
  if (!current(server)) return
  if (!proposed(server.id) && !offering)
    offering = offer(server).finally(() => {
      offering = undefined
    })
  if (offering) await offering
  if (!firstMessage || !current(server) || !preference(server.id).enabled) return
  const path = `/agent/conversations/${encodeURIComponent(firstMessage)}/watch`

  await apiFor(server).send('PUT', `${path}?teamId=${encodeURIComponent(server.teamId)}`)
}
