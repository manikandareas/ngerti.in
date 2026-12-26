// What the Account pages share: one status per page, team keys, and writes that reread.
import { skipToken, useInfiniteQuery } from '@tanstack/react-query'

import { ApiError } from '../../api/client'
import { useSession } from '../../api/hooks'
import { queryClient } from '../../api/queries'
import { useServer } from '../../api/use-server'

import type { Api } from '../../api/client'

export type Status = 'loading' | 'ready' | 'failed' | 'denied'

/** What is already read stays `ready` when a later read fails, unless the server now refuses it. */
export function statusOf(...queries: { data: unknown; error: unknown }[]): Status {
  if (queries.some(({ error }) => error instanceof ApiError && error.status === 403))
    return 'denied'
  if (queries.every(({ data }) => data !== undefined)) return 'ready'

  return queries.some(({ error }) => error) ? 'failed' : 'loading'
}

/** Every key starts with its server, as in `api/queries`. */
export const keyOf =
  (kind: string, ...more: string[]) =>
  (server: string, team: string) =>
    [server, kind, team, ...more] as const

export const teamPath = (teamId: string): string => `/teams/${encodeURIComponent(teamId)}`

/** A list the server gives a page at a time. */
export function usePages<P>(
  key: ReturnType<typeof keyOf>,
  read: (api: Api, teamId: string, cursor?: string) => Promise<P>,
  next: (page: P) => string | null | undefined,
) {
  const active = useServer()
  const session = useSession()

  return useInfiniteQuery({
    queryKey: active ? key(active.server.id, active.server.teamId) : ['no-server'],
    queryFn: session
      ? ({ pageParam }) => read(session.api, session.server.teamId, pageParam ?? undefined)
      : skipToken,
    // The first page must survive a JSON round trip without sending "cursor=null".
    initialPageParam: null as string | null,
    getNextPageParam: (page: P) => next(page) ?? undefined,
  })
}

/** A write to the active server. It resolves once the server agreed and `kind` is read again. */
export function useAct() {
  const session = useSession()

  return async <T>(kind: string, work: (api: Api, teamId: string) => Promise<T>): Promise<T> => {
    if (!session) throw new Error('There is no session to write with.')
    try {
      return await work(session.api, session.server.teamId)
    } finally {
      // A refused write can mean someone has already changed this list.
      await queryClient.invalidateQueries({ queryKey: [session.server.id, kind] })
    }
  }
}
