import { router, useLocalSearchParams } from 'expo-router'

import { Deck } from '../src/features/deck/deck'

export default function DeckRoute() {
  const { key } = useLocalSearchParams<{ key?: string }>()

  return (
    <Deck first={key} onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
  )
}
