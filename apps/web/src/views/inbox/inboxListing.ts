import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api.ts'
import { onInputRequestsRefresh } from '../../lib/inputRequestRefresh.ts'
import { queryClient } from '../../lib/query/client.ts'
import { queryKeys } from '../../lib/query/keys.ts'
import { refreshQuery } from '../../lib/query/refreshQuery.ts'

import type { AgentConversation } from '../../api/agent-types'

// Bounded, as the other listings are: a cursor never repeats a page.
const MAX_PAGES = 10

/** Every page of the team's readable conversations with an open question. */
async function listPending(teamId: string): Promise<AgentConversation[]> {
  const conversations: AgentConversation[] = []
  let cursor: string | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    const listed = await api.agentListConversations(teamId, {
      scope: 'team',
      pendingDecision: true,
      includeOnboarding: true,
      archived: 'exclude',
      limit: 100,
      cursor,
    })

    conversations.push(...listed.conversations)
    const next = listed.nextCursor ?? undefined

    if (!next || next === cursor) break
    cursor = next
  }

  return conversations
}

export const inboxListingQuery = (teamId: string) =>
  queryOptions({
    queryKey: queryKeys.inbox(teamId),
    queryFn: () => listPending(teamId),
    staleTime: 0,
  })

// The moments a question may have been asked, answered or dismissed reload the listing shown.
const isListing = (query: { queryKey: readonly unknown[] }) =>
  query.queryKey[0] === 'team' && query.queryKey[2] === 'inbox'

/** The first question can show immediately. Collapse start, tool and finish
 * frames into at most one trailing read for each visible team's listing. */
export function reloadListings(client = queryClient) {
  for (const { queryKey } of client.getQueryCache().findAll({ predicate: isListing })) {
    refreshQuery(client, queryKey, 320)
  }
}

onInputRequestsRefresh(() => reloadListings())
