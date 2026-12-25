import { useLocalSearchParams } from 'expo-router'

import { ChatScreen } from '../../src/features/chat/screen'

export default function ChatRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()

  return <ChatScreen key={id} id={id} />
}
