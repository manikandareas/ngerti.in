import { router, useLocalSearchParams } from 'expo-router'

import { useServer } from '../src/api/use-server'
import { Deck } from '../src/features/deck/deck'

export default function DeckRoute() {
  const { key, unlock, origin } = useLocalSearchParams<{
    key?: string
    unlock?: string
    origin?: string
  }>()
  const server = useServer()?.server.id

  return (
    <Deck
      key={[server, key, unlock].join('/')}
      first={key}
      origin={origin}
      unlock={unlock === '1'}
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  )
}
