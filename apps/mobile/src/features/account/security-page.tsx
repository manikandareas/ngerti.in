import { useIsFocused } from 'expo-router'
import { Laptop, LogOut, ScanFace, Smartphone } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Alert, View } from 'react-native'

import { copy } from '../../copy'
import { ago } from '../../copy/time'
import { Icon } from '../../kit/icon'
import { Page, Ready } from '../../kit/page'
import { Heading, Row } from '../../kit/rows'
import { SwipeRow } from '../../kit/swipe-row'
import { Switch } from '../../kit/switch'
import { useNow } from '../../kit/use-now'
import { biometric, biometricName, lockOn, setLock } from '../../system/lock'

import { say } from './say'
import { deviceName, useSecurity } from './security'

type Session = ReturnType<typeof useSecurity>['rows'][number]

export function Security() {
  const { status, rows, refetch, signOutDevice } = useSecurity()
  const [locked, setLocked] = useState(lockOn)
  const [name, setName] = useState<string | null>()
  const now = useNow(60_000, useIsFocused())
  const words = copy().security

  useEffect(() => {
    void biometric().then((kind) => setName(kind && biometricName(kind)))
  }, [])

  const signOut = (row: Session) =>
    Alert.alert(words.outTitle(deviceName(row)), words.outNote, [
      { text: copy().common.cancel, style: 'cancel' },
      {
        text: words.out,
        style: 'destructive',
        onPress: () =>
          void say(signOutDevice(row.id), {
            done: words.outDone(deviceName(row)),
            failed: words.failed,
          }),
      },
    ])

  return (
    <Page title={words.title} refresh={refetch}>
      <Row
        lead={<Icon of={ScanFace} size={23} className="text-secondary" />}
        title={name ? copy().lock.with(name) : words.lock}
        note={name === null ? words.noBiometric : words.lockAbout}
        lines={3}
        end={
          <Switch
            label={name ? copy().lock.with(name) : words.lock}
            on={locked}
            onChange={(on) => void setLock(on).then(setLocked)}
          />
        }
      />
      <Heading>{words.devices}</Heading>
      <Ready status={status} onRetry={() => void refetch()}>
        {rows.map((row) => {
          const place = [row.city, row.country].filter(Boolean).join(', ')
          const phone = /ngertiin-(ios|android)|iPhone|Android/.test(
            `${row.client ?? ''} ${row.userAgent ?? ''}`,
          )
          const line = (
            <Row
              lead={<Icon of={phone ? Smartphone : Laptop} size={23} className="text-secondary" />}
              title={deviceName(row)}
              note={[
                row.current ? words.this : words.last(ago(Date.parse(row.lastUsedAt), now)),
                place,
              ]
                .filter(Boolean)
                .join(' · ')}
              noteClass={row.current ? 'text-status-success' : 'text-tertiary'}
              end={null}
            />
          )

          return row.current ? (
            <View key={row.id}>{line}</View>
          ) : (
            <SwipeRow
              key={row.id}
              action={words.out}
              icon={LogOut}
              tone="danger"
              onAction={() => signOut(row)}
            >
              {line}
            </SwipeRow>
          )
        })}
      </Ready>
    </Page>
  )
}
