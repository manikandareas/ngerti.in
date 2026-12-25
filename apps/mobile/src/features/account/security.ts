// Keamanan: the devices signed in to this account.
import { useMemo } from 'react'

import { useTeamQuery } from '../../api/hooks'
import { copy } from '../../copy'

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

// Edge also calls itself Chrome, and Chrome also calls itself Safari, so the order matters.
const BROWSERS = {
  Edg: 'Edge',
  OPR: 'Opera',
  Firefox: 'Firefox',
  Chrome: 'Chrome',
  Safari: 'Safari',
}
const SYSTEMS = {
  iPhone: 'iPhone',
  iPad: 'iPad',
  Android: 'Android',
  'Mac OS X': 'Mac',
  Windows: 'Windows',
  Linux: 'Linux',
}
const named = (names: Record<string, string>, agent: string) =>
  Object.entries(names).find(([mark]) => agent.includes(mark))?.[1]

/** "iPhone", "Chrome di Mac": what a person calls the thing they signed in on. */
export function deviceName({
  client = '',
  userAgent = '',
}: {
  client?: string
  userAgent?: string
}) {
  const words = copy().security

  if (client.startsWith('ngertiin-ios')) return words.app('iPhone')
  if (client.startsWith('ngertiin-android')) return words.app('Android')
  const browser = named(BROWSERS, userAgent)

  return browser ? words.browser(browser, named(SYSTEMS, userAgent)) : client || words.unknown
}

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
