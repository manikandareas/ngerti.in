import { router, useLocalSearchParams } from 'expo-router'

import { useServer } from '../src/api/use-server'
import { Deck } from '../src/features/deck/deck'

export default function DeckRoute() {
  const { key, unlock } = useLocalSearchParams<{ key?: string; unlock?: string }>()
  const server = useServer()?.server.id

  return (
    <Deck
      key={[server, key, unlock].join('/')}
      first={key}
      unlock={unlock === '1'}
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  )
}
