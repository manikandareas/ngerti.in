import { Bell, MessageSquareText } from 'lucide-react-native'
import { useState, useSyncExternalStore } from 'react'
import { Linking } from 'react-native'

import { useServerConfig } from '../../src/api/config'
import { useServer } from '../../src/api/use-server'
import { copy } from '../../src/copy'
import { Icon } from '../../src/kit/icon'
import { Page, Ready } from '../../src/kit/page'
import { Row } from '../../src/kit/rows'
import { snack } from '../../src/kit/snack'
import { Switch } from '../../src/kit/switch'
import { prove } from '../../src/system/lock'
import { current, disablePush, otherAccount, registerPush, supported } from '../../src/system/push'
import { onPreference, preference, preferenceVersion } from '../../src/system/push-store'

import type { Registration } from '../../src/system/push'

export default function NotificationsPage() {
  const server = useServer()?.server
  const config = useServerConfig()

  useSyncExternalStore(onPreference, preferenceVersion)
  const [state, setState] = useState<Registration | 'saving'>()
  const words = copy().push

  if (!server) return null
  const { enabled, answers, pendingRemoval } = preference(server.id)
  const available = supported(config.data) && state !== 'unsupported'
  const busy = state === 'saving'
  const note = pendingRemoval
    ? words.removing
    : !available
      ? words.unsupported
      : state === 'refused'
        ? words.refused
        : otherAccount(server)
          ? words.replacement
          : words.updatesNote

  async function change(on: boolean, allowAnswers: boolean) {
    if (!server || busy || !current(server)) return
    setState('saving')
    try {
      if (!on) {
        await disablePush(server)
        setState(undefined)
      } else if (allowAnswers && !answers && !(await prove('approval'))) {
        snack.show({ text: words.unlockRequired })
        setState(undefined)
      } else setState(await registerPush(server, { answers: allowAnswers }))
    } catch {
      setState(undefined)
      snack.show({ text: words.failed })
    }
  }

  return (
    <Page title={words.title} refresh={config.refetch}>
      <Ready
        status={config.data ? 'ready' : config.isError ? 'failed' : 'loading'}
        onRetry={() => void config.refetch()}
      >
        <Row
          title={words.updates}
          lead={<Icon of={Bell} size={23} className="text-secondary" />}
          note={note}
          lines={4}
          end={
            <Switch
              label={words.updates}
              on={enabled}
              disabled={busy || (!enabled && !available)}
              onChange={(on) => void change(on, false)}
            />
          }
        />
        {state === 'refused' && (
          <Row title={words.settings} onPress={() => void Linking.openSettings()} />
        )}
        {pendingRemoval && (
          <Row title={copy().common.retry} onPress={() => void change(false, false)} />
        )}
        {enabled && available && (
          <Row
            title={words.answers}
            lead={<Icon of={MessageSquareText} size={23} className="text-secondary" />}
            note={words.answersNote}
            lines={4}
            end={
              <Switch
                label={words.answers}
                on={answers}
                disabled={busy}
                onChange={(value) => void change(true, value)}
              />
            }
          />
        )}
      </Ready>
    </Page>
  )
}
