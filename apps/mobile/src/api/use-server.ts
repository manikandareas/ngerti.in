import { useMemo, useSyncExternalStore } from 'react'

import { createApi } from './client'
import { servers } from './servers'

import type { Api } from './client'
import type { Server } from './servers'

const apis = new Map<string, { origin: string; api: Api }>()

/** One `api` per server, for hooks and for code outside React. */
export function apiFor({ id, origin }: Server): Api {
  const known = apis.get(id)

  if (known?.origin === origin) return known.api

  const api = createApi({
    origin,
    token: () => servers.token(id),
    onSignedOut: () => void servers.expire(id),
  })

  apis.set(id, { origin, api })

  return api
}

/** The active server and how to call it. `servers.signedIn` says whether to ask for sign-in. */
export function useServer(): { server: Server; api: Api } | null {
  const server = useSyncExternalStore(servers.subscribe, servers.active)

  return useMemo(() => (server ? { server, api: apiFor(server) } : null), [server])
}
