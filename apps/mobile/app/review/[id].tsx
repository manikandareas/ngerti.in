import { useLocalSearchParams } from 'expo-router'

import { useSession } from '../../src/api/hooks'
import { Review } from '../../src/features/review/screen'

export default function ReviewRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()

  const server = useSession()?.server

  return (
    server && (
      <Review key={JSON.stringify([server.id, server.user.id, server.teamId, id])} id={id} />
    )
  )
}
