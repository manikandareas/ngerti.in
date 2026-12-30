// The day's Routines, and the two things a phone does to one.
import { randomUUID } from 'expo-crypto'
import { useIsFocused } from 'expo-router'
import { useCallback, useMemo } from 'react'

import { ApiError } from '../../api/client'
import { useConversations, useRoutines, useSession } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { apiFor } from '../../api/use-server'
import { useNow } from '../../kit/use-now'

import { timeline } from './timeline'

import type { AgentTrigger } from '../../../../web/src/api/agent-trigger-types'
import type { Api } from '../../api/client'
import type { Server } from '../../api/servers'
import type { QueryKey } from '@tanstack/react-query'

export type Status = 'loading' | 'ready' | 'failed'

/** What is already read stays on screen when a later read fails. */
export function statusOf({ data, error }: { data: unknown; error: unknown }): Status {
  if (error instanceof ApiError && [401, 403, 404].includes(error.status)) return 'failed'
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
  scope?: Server,
): Promise<string | undefined> {
  const server = servers.active()

  if (!server || !servers.signedIn(server.id)) return 'offline'
  // A confirmation, Undo or wake can finish after a workspace switch.
  if (
    scope &&
    (scope.id !== server.id || scope.user.id !== server.user.id || scope.teamId !== server.teamId)
  )
    return 'forbidden'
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
export const pause = (id: string, on: boolean, scope?: Server): Promise<string | undefined> =>
  write(
    routines,
    async (api, teamId, server) => {
      const updated = await api.send<AgentTrigger>('PATCH', routinePath(teamId, id), {
        enabled: !on,
      })

      // Only the listing includes permissions, descriptions and the next cron time.
      queryClient.setQueryData<AgentTrigger[]>(routines(server), (rows) =>
        rows?.map((row) =>
          row.id === id && row.updatedAt <= updated.updatedAt
            ? { ...row, ...updated, nextRunAt: updated.enabled ? updated.nextRunAt : null }
            : row,
        ),
      )
    },
    scope,
  )

export const runNow = (id: string, scope?: Server): Promise<string | undefined> =>
  write(
    routines,
    (api, teamId) =>
      api.send('POST', `${routinePath(teamId, id)}/test-fire`, { requestId: randomUUID() }),
    scope,
  )

export function useToday(all = false) {
  const scope = useSession()?.server
  const read = useRoutines()
  const focused = useIsFocused()
  const conversations = useConversations({ enabled: focused }).data
  const now = useNow(60_000, focused)
  const { refetch } = read
  const day = useMemo(
    () => timeline(read.data ?? [], conversations ?? [], now, scope, all),
    [read.data, conversations, now, scope, all],
  )
  const refresh = useCallback((): Promise<unknown> => refetch(), [refetch])

  return { ...day, status: statusOf(read), refresh }
}
