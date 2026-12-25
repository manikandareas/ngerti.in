// Keamanan: the devices signed in to this account.
import { useMemo } from 'react'

import { useTeamQuery } from '../../api/hooks'

import { keyOf, statusOf, useAct } from './query'

type Session = {
  id: string
  current: boolean
  lastUsedAt: string
  client: string | null
  userAgent: string | null
  city: string | null
  country: string | null
}

/** This device first, then the server's order: last used first. */
export const sessionRows = (sessions: readonly Session[]) =>
  [...sessions]
    .sort((a, b) => Number(b.current) - Number(a.current))
    .map(({ id, current, lastUsedAt, client, userAgent, city, country }) => ({
      id,
      current,
      lastUsedAt,
      /** Such as `ngertiin-ios/1.0.0`; a browser has only `userAgent`. */
      client: client ?? undefined,
      userAgent: userAgent ?? undefined,
      city: city ?? undefined,
      country: country ?? undefined,
    }))

export function useSecurity() {
  const query = useTeamQuery({
    key: keyOf('sessions'),
    read: async (api) => (await api.get<{ sessions: Session[] }>('/auth/sessions')).sessions,
  })
  const act = useAct()
  const rows = useMemo(() => sessionRows(query.data ?? []), [query.data])

  return {
    status: statusOf(query),
    rows,
    refetch: (): Promise<unknown> => query.refetch(),
    /** Not for the current device: use `signOut` of `useAccount`, which also drops its token. */
    signOutDevice: (id: string): Promise<void> =>
      act('sessions', (api) => api.send('DELETE', `/auth/sessions/${encodeURIComponent(id)}`)),
  }
}
