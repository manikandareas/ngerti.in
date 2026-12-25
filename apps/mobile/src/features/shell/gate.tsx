import Constants from 'expo-constants'
import { useRouter } from 'expo-router'
import { useState, useSyncExternalStore } from 'react'
import { Linking } from 'react-native'

import { needsUpdate, useServerConfig } from '../../api/config'
import { servers } from '../../api/servers'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Sprite } from '../../kit/face'
import { Frame } from '../connect/frame'

import { ServerSheet } from './server-sheet'

import type { ReactNode } from 'react'

const STORE = Constants.expoConfig?.ios?.appStoreUrl

/** Stands in for the tabs while the active server cannot be used from here. */
export function Gate({ children }: { children: ReactNode }) {
  const active = useSyncExternalStore(servers.subscribe, servers.active)
  const signedIn = useSyncExternalStore(
    servers.subscribe,
    () => active !== null && servers.signedIn(active.id),
  )
  const { data } = useServerConfig()
  const router = useRouter()
  const words = copy().gate

  if (!active) return null
  if (!signedIn)
    return (
      <Stop title={words.signedOut(active.name)} note={words.signedOutNote}>
        <BigButton
          onPress={() => router.push({ pathname: '/connect', params: { origin: active.origin } })}
        >
          {words.signIn}
        </BigButton>
      </Stop>
    )
  if (data && needsUpdate(data))
    return (
      <Stop title={words.update} note={words.updateNote(active.name)}>
        {STORE && <BigButton onPress={() => void Linking.openURL(STORE)}>{words.store}</BigButton>}
      </Stop>
    )

  return <>{children}</>
}

function Stop({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  const [choosing, setChoosing] = useState(false)

  return (
    <>
      <Frame
        title={title}
        about={note}
        actions={
          <>
            {children}
            <BigButton tone="quiet" onPress={() => setChoosing(true)}>
              {copy().servers.change}
            </BigButton>
          </>
        }
      >
        <Sprite avatar="luna" size={144} />
      </Frame>
      <ServerSheet open={choosing} onClose={() => setChoosing(false)} />
    </>
  )
}
