import { queryOptions, useQuery } from '@tanstack/react-query'

import { api } from '../../api.ts'
import { queryKeys } from '../../lib/query/keys.ts'
import { pushed } from '../channels/agentChanges.ts'

import { loadSidebarChats } from './load-sidebar-chats.ts'
import { AGENT_SESSIONS_POLL_MS } from './state.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { QueryClient } from '@tanstack/react-query'

type Rows = AgentConversation[]

/** The team's Chats, newest activity first. */
export const agentSessionsQuery = (teamId: string) =>
  queryOptions({
    queryKey: queryKeys.agentSessions(teamId),
    queryFn: async ({ signal }) => {
      // A cancelled listing (an archive, Undo or rename replaced it) stops paging.
      const firstPages = await api.agentSidebarPages(teamId, signal)
      if (signal.aborted) return []
      const rows = await loadSidebarChats(
        (options) => api.agentListConversations(teamId, options),
        () => !signal.aborted,
        firstPages,
      )

      return (rows ?? []).filter((row) => !row.archivedAt)
    },
  })

/** Live changes invalidate the listing. Keep a slower repair read for missed
 * events while idle and retain the fast path during a turn or disconnection. */
export function useAgentSessions(teamId: string, pollMs?: number | false | (() => number | false)) {
  return useQuery({
    ...agentSessionsQuery(teamId),
    refetchInterval:
      pollMs ??
      (({ state }) =>
        state.status === 'success' &&
        state.data &&
        pushed(teamId) &&
        !state.data.some(
          (row) =>
            row.activeRun ||
            row.runtimeState?.state === 'active' ||
            row.workspace?.state === 'preparing',
        )
          ? 20_000
          : AGENT_SESSIONS_POLL_MS),
  })
}

/** Changes the listed rows now, then lists again. A listing already running may predate the
 *  change, so it is dropped first: only one asked for after the change can replace these rows. */
async function relist(client: QueryClient, teamId: string, change: (rows: Rows) => Rows) {
  const queryKey = queryKeys.agentSessions(teamId)

  await client.cancelQueries({ queryKey })
  client.setQueryData<Rows>(queryKey, (rows) => rows && change(rows))
  // Not awaited: the archive receipt and Undo follow the change, not the next listing.
  void client.invalidateQueries({ queryKey })
}

/** An archived chat leaves the list, and an older listing cannot bring it back. */
export const removeChat = (client: QueryClient, teamId: string, sessionId: string) =>
  relist(client, teamId, (rows) => rows.filter((row) => row.sessionId !== sessionId))

/** A chat put back by Undo lists again at once, in activity order. */
export const restoreChat = (client: QueryClient, teamId: string, restored: AgentConversation) =>
  relist(client, teamId, (rows) => {
    if (rows.some((row) => row.sessionId === restored.sessionId)) return rows
    const index = rows.findIndex((row) => row.lastActiveAt < restored.lastActiveAt)

    return rows.toSpliced(index === -1 ? rows.length : index, 0, restored)
  })

export const retitleChat = (
  client: QueryClient,
  teamId: string,
  sessionId: string,
  title: string,
) =>
  relist(client, teamId, (rows) =>
    rows.map((row) => (row.sessionId === sessionId ? { ...row, title } : row)),
  )

/** A successful role change is reflected in the next menu immediately. */
export const setListedChiefOfStaff = (client: QueryClient, teamId: string, botId: string) =>
  relist(client, teamId, (rows) =>
    rows.map((row) => ({
      ...row,
      ...(row.isOwner && row.avatar ? { isChiefOfStaff: row.sessionId === botId } : {}),
      ...(row.faces
        ? {
            faces: row.faces.map((face) =>
              face.agent && rows.some((bot) => bot.isOwner && bot.sessionId === face.id)
                ? { ...face, agent: { ...face.agent, isChiefOfStaff: face.id === botId } }
                : face,
            ),
          }
        : {}),
    })),
  )
