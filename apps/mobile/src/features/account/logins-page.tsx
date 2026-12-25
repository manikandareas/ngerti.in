import { openBrowserAsync } from 'expo-web-browser'
import { Globe } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'

import { useServerConfig } from '../../api/config'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { Intro, Page, Ready } from '../../kit/page'
import { Row } from '../../kit/rows'
import { Empty } from '../../kit/state'
import { prove } from '../../system/lock'

import { useLogins } from './logins'

/** Which sites a Bot can sign in to. It asks who is looking first, and never holds a password. */
export function Logins() {
  const [owner, setOwner] = useState(false)
  const words = copy().logins
  const ask = useCallback(() => {
    void prove()
      .catch(() => false)
      .then(setOwner)
  }, [])

  useEffect(ask, [ask])

  if (owner) return <Saved />

  return (
    <Page title={words.title}>
      <Empty action={words.show} onAction={ask}>
        {words.locked}
      </Empty>
    </Page>
  )
}

function Saved() {
  const { status, rows, refetch } = useLogins()
  const server = useServer()?.server
  const web = useServerConfig().data?.webUrl ?? server?.origin
  const words = copy().logins

  return (
    <Page title={words.title} refresh={refetch}>
      <Intro>{words.about}</Intro>
      <Ready status={status} onRetry={() => void refetch()}>
        {rows.map(({ id, name, site, account, computer, disabled }) => (
          <Row
            key={id}
            lead={
              <View className="size-11 items-center justify-center rounded-[12px] bg-surface-sunken">
                <Icon of={Globe} className="text-secondary" />
              </View>
            }
            title={name || site}
            note={[account, disabled ? words.disabled : words.on(computer)].join(' · ')}
            noteClass={disabled ? 'text-status-attention' : 'text-tertiary'}
          />
        ))}
        {!rows.length && <Empty>{words.none}</Empty>}
      </Ready>
      <View className="px-5 pt-6">
        <BigButton tone="quiet" onPress={() => web && void openBrowserAsync(web)}>
          {words.web}
        </BigButton>
      </View>
    </Page>
  )
}
