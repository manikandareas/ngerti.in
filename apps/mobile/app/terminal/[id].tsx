import { useLocalSearchParams } from 'expo-router'

import { useSession } from '../../src/api/hooks'
import { TerminalScreen } from '../../src/features/terminal/screen'

export default function TerminalRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()

  const server = useSession()?.server

  return (
    server && (
      <TerminalScreen
        key={JSON.stringify([server.id, server.user.id, server.teamId, id])}
        id={id}
      />
    )
  )
}
