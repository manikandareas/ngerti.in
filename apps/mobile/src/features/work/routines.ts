// The day's Routines, and the two things a phone does to one.
import { randomUUID } from 'expo-crypto'
import { useCallback, useMemo } from 'react'

import { ApiError } from '../../api/client'
import { useConversations, useRoutines } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { apiFor } from '../../api/use-server'
import { useNow } from '../../kit/use-now'

import { timeline } from './timeline'

import type { Api } from '../../api/client'
import type { Server } from '../../api/servers'
import type { QueryKey } from '@tanstack/react-query'

export type Status = 'loading' | 'ready' | 'failed'

/** What is already read stays on screen when a later read fails. */
export function statusOf({ data, error }: { data: unknown; error: unknown }): Status {
  if (data !== undefined) return 'ready'

  return error ? 'failed' : 'loading'
}

/** The server's code; `offline` when it was not reached. */
export const codeOf = (error: unknown): string =>
  error instanceof ApiError ? error.code : 'offline'

/**
 * One write to the active server, then its list is read again, also after a refusal: the list on
 * screen is old then. `undefined` once the server took it.
 */
export async function write(
  list: (server: Server) => QueryKey,
  call: (api: Api, teamId: string, server: Server) => Promise<unknown>,
): Promise<string | undefined> {
  const server = servers.active()

  if (!server) return 'offline'
  try {
    await call(apiFor(server), server.teamId, server)

    return undefined
  } catch (error) {
    return codeOf(error)
  } finally {
    await queryClient.invalidateQueries({ queryKey: list(server) })
  }
}

const routinePath = (teamId: string, id: string) =>
  `/teams/${encodeURIComponent(teamId)}/agent-triggers/${encodeURIComponent(id)}`
const routines = ({ id, teamId }: Server) => keys.routines(id, teamId)

/** `on` pauses it, `false` lets it run again. Gives the failure's code. */
export const pause = (id: string, on: boolean): Promise<string | undefined> =>
  write(routines, (api, teamId) => api.send('PATCH', routinePath(teamId, id), { enabled: !on }))

export const runNow = (id: string): Promise<string | undefined> =>
  write(routines, (api, teamId) =>
    api.send('POST', `${routinePath(teamId, id)}/test-fire`, { requestId: randomUUID() }),
  )

export function useToday() {
  const read = useRoutines()
  const conversations = useConversations().data
  const now = useNow(60_000)
  const { refetch } = read
  const day = useMemo(
    () => timeline(read.data ?? [], conversations ?? [], now),
    [read.data, conversations, now],
  )
  const refresh = useCallback((): Promise<unknown> => refetch(), [refetch])

  return { ...day, status: statusOf(read), refresh }
}
