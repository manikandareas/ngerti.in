// Login & browser: which sites have a saved login, and as whom. Never the secret.
import { useMemo } from 'react'

import { useTeamQuery } from '../../api/hooks'

import { keyOf, statusOf, teamPath } from './query'

type Credential = {
  id: string
  name: string
  origin: string
  maskedUsername: string
  device: string
  status: 'enabled' | 'disabled' | 'deleted'
}
export type LoginRow = {
  id: string
  name: string
  site: string
  /** Masked by the server, such as `a•••@example.com`. */
  account: string
  computer: string
  disabled: boolean
}

export const loginRows = (credentials: readonly Credential[]): LoginRow[] =>
  credentials
    .filter((row) => row.status !== 'deleted')
    .map(({ id, name, origin, maskedUsername, device, status }) => ({
      id,
      name,
      site: new URL(origin).hostname,
      account: maskedUsername,
      computer: device,
      disabled: status === 'disabled',
    }))

export function useLogins() {
  const query = useTeamQuery({
    key: keyOf('logins'),
    // The server sends this `no-store`.
    secret: true,
    read: async (api, teamId) =>
      (await api.get<{ credentials: Credential[] }>(`${teamPath(teamId)}/website-credentials`))
        .credentials,
  })
  const rows = useMemo(() => loginRows(query.data ?? []), [query.data])

  return { status: statusOf(query), rows, refetch: (): Promise<unknown> => query.refetch() }
}
