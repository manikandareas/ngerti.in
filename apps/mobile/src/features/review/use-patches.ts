import { skipToken, useQueries } from '@tanstack/react-query'
import { useCallback } from 'react'

import { useSession } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { useServer } from '../../api/use-server'

import { failureOf, readPatch } from './use-review'

import type { ReviewFile } from './use-review'
import type { UseQueryResult } from '@tanstack/react-query'

type Read = Awaited<ReturnType<typeof readPatch>>

// Outside the hook, so the list only changes when a patch does.
const combine = (results: UseQueryResult<Read>[]) =>
  results.map(({ data, error }) => {
    if (data) return { ...data, status: 'ready' as const }

    return error ? { truncated: false, binary: false, status: failureOf(error) } : undefined
  })

/** The patches of the first `near` files of a review, in the order of its files. */
export function usePatches(
  sessionId: string,
  files: readonly ReviewFile[],
  revision: string,
  near: number,
) {
  const server = useServer()?.server.id ?? ''
  const session = useSession()
  const patches = useQueries({
    queries: files.map(({ path, binary }, i) => ({
      queryKey: keys.patch(server, sessionId, path, revision),
      queryFn:
        session && i < near && !binary
          ? () => readPatch(session.api, session.server.teamId, sessionId, path)
          : skipToken,
      // A revision never changes what it holds.
      staleTime: Infinity,
      meta: { secret: true },
    })),
    combine,
  })
  const again = useCallback(
    () =>
      void queryClient.refetchQueries({
        queryKey: [server, 'patch', sessionId],
        predicate: ({ state }) => state.status === 'error',
      }),
    [server, sessionId],
  )

  return { patches, again }
}
