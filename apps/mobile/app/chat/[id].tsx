import { useLocalSearchParams } from 'expo-router'

import { useServer } from '../../src/api/use-server'
import { ChatScreen } from '../../src/features/chat/screen'

export default function ChatRoute() {
  const { id, compose, run, origin } = useLocalSearchParams<{
    id: string
    compose?: string
    run?: string
    origin?: string
  }>()
  const server = useServer()?.server.id

  return (
    <ChatScreen
      key={[server, id, compose, run, origin].join('/')}
      id={id}
      origin={origin}
      server={server}
      compose={compose === '1'}
      showRun={run === '1'}
    />
  )
}
