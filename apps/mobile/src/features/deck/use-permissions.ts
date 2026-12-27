import { skipToken, useQueries } from '@tanstack/react-query'

import { useSession } from '../../api/hooks'
import { keys } from '../../api/queries'

import type { PendingPermission } from './decisions'
import type { AgentConversation } from '../../../../web/src/api/agent-types'

export const POLL_MS = 5_000

export const waitsForCommand = ({ isOwner, runtimeState }: AgentConversation) =>
  isOwner !== false && !!runtimeState?.requests?.some(({ kind }) => kind === 'agent-permission')

export function usePermissions(rows: AgentConversation[]) {
  const session = useSession()
  const waiting = rows.filter(waitsForCommand).map(({ sessionId }) => sessionId)

  return useQueries({
    queries: waiting.map((sessionId) => ({
      queryKey: keys.permissions(session?.server.id ?? '', sessionId),
      queryFn: session
        ? async () =>
            (
              await session.api.get<{ permissions: PendingPermission[] }>(
                `/agent/conversations/${encodeURIComponent(sessionId)}/permissions`,
                { teamId: session.server.teamId },
              )
            ).permissions
        : skipToken,
      refetchInterval: POLL_MS,
      // A command can hold what must never reach the disk.
      meta: { secret: true },
      gcTime: 0,
    })),
    combine: (results) => ({
      loading: results.some((result) => result.isLoading),
      bySession: Object.fromEntries(
        waiting.map((sessionId, i) => [sessionId, results[i]?.data ?? []]),
      ),
    }),
  })
}
