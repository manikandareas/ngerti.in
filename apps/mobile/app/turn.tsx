import { router, useLocalSearchParams } from 'expo-router'
import { useEffect } from 'react'

import { servers } from '../src/api/servers'
import { readPush, serverFor } from '../src/system/routes'

/** A card can outlive its account or be opened from an untrusted external URL. */
export default function TurnLink() {
  const { server, accountId, teamId, sessionId } = useLocalSearchParams()

  useEffect(() => {
    const data = readPush({ server, accountId, teamId, sessionId })
    const target = data && serverFor(data)

    if (!target || !data) return router.replace('/')
    servers.activate(target.id)
    router.replace({ pathname: '/chat/[id]', params: { id: data.sessionId, run: '1' } })
  }, [server, accountId, teamId, sessionId])

  return null
}
