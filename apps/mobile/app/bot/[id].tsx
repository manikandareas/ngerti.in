import { useLocalSearchParams } from 'expo-router'

import { BotPage } from '../../src/features/bots/bot-page'

export default function BotRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()

  return <BotPage key={id} id={id} />
}
