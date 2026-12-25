// Memori: what is remembered about this person, or for the team.
import { useMemo } from 'react'

import { statusOf, keyOf, useAct, usePages } from './query'
import { may, useTeam } from './roles'

import type { AgentMemoryPage, AgentMemoryScope } from '../../../../web/src/api/agent-audit-types'

const path = (id: string, teamId: string, scope: AgentMemoryScope, action = '') =>
  `/agent/memories/${encodeURIComponent(id)}${action}?${new URLSearchParams({ teamId, scope }).toString()}`

export function useMemory(scope: AgentMemoryScope = 'personal') {
  const query = usePages<AgentMemoryPage>(
    keyOf('memories', scope),
    (api, teamId, cursor) => api.get('/agent/memories', { teamId, scope, cursor, limit: 50 }),
    (page) => page.nextCursor,
  )
  const role = useTeam().data?.role
  const act = useAct()
  const rows = useMemo(
    () =>
      (query.data?.pages ?? [])
        .flatMap((page) => page.memories)
        .map(({ id, title, text, updatedAt }) => ({ id, title, text, updatedAt })),
    [query.data],
  )

  return {
    status: statusOf(query),
    rows,
    canForget: scope === 'personal' || may(role, 'forgetTeamMemory'),
    hasMore: query.hasNextPage,
    loadMore: (): Promise<unknown> => query.fetchNextPage(),
    refetch: (): Promise<unknown> => query.refetch(),
    forget: (id: string): Promise<void> =>
      act('memories', (api, teamId) => api.send('DELETE', path(id, teamId, scope))),
    /** Undoes `forget`. */
    restore: (id: string): Promise<void> =>
      act('memories', (api, teamId) => api.send('POST', path(id, teamId, scope, '/restore'))),
  }
}
