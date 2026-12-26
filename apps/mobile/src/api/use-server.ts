import { useMemo, useSyncExternalStore } from 'react'

import { ApiError, createApi } from './client'
import { servers } from './servers'

import type { Api } from './client'
import type { Server } from './servers'

const apis = new WeakMap<Server, Api>()

/** Requests queued by a previous login must never borrow its replacement's token. */
export function apiFor(server: Server): Api {
  const known = apis.get(server)

  if (known) return known
  const api = createApi({
    origin: server.origin,
    token: async () => {
      const token = await servers.token(server.id, server)

      if (!token) throw new ApiError(401, 'unauthorized', 'Sign in again.')

      return token
    },
    onSignedOut: () => void servers.expire(server.id),
  })

  apis.set(server, api)

  return api
}

/** The active server and how to call it. `servers.signedIn` says whether to ask for sign-in. */
export function useServer(): { server: Server; api: Api } | null {
  const server = useSyncExternalStore(servers.subscribe, servers.active)

  return useMemo(() => (server ? { server, api: apiFor(server) } : null), [server])
}
