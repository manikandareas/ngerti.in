// What a chat reads from the server, and under which key it is kept.
import { keys, queryClient } from '../../api/queries'

import type { AgentConversationDetail } from '../../../../web/src/api/agent-types'
import type { ChannelAgent } from '../../../../web/src/api/conversation-people'
import type { Api } from '../../api/client'
import type { Server } from '../../api/servers'

export type Detail = AgentConversationDetail
/** One conversation, and how to reach it. */
export type Place = { api: Api; server: Server; id: string }
export type Queued = { id: string; text: string; mine: boolean }

/** How many messages are read at once. */
export const WINDOW = 60

export const pathOf = (id: string, rest = '') =>
  `/agent/conversations/${encodeURIComponent(id)}${rest}`

// Both are read again with their conversation, because they start with its key.
export const agentsKey = (server: string, id: string) =>
  [...keys.conversation(server, id), 'agents'] as const
export const queueKey = (server: string, id: string) =>
  [...keys.conversation(server, id), 'queue'] as const

export const readChat = (api: Api, teamId: string, id: string): Promise<Detail> =>
  // Only a reply that runs makes the server ask the computer, which can be slow.
  api.get(pathOf(id), { teamId, tail: WINDOW, window: 1, runtimeState: 'omit' })

export const readAgents = async (api: Api, teamId: string, id: string): Promise<ChannelAgent[]> =>
  (await api.get<{ agents: ChannelAgent[] }>(pathOf(id, '/agents'), { teamId })).agents

export const readQueue = async (api: Api, teamId: string, id: string): Promise<Queued[]> =>
  (await api.get<{ messages: Queued[] }>(pathOf(id, '/queue'), { teamId })).messages

/** The conversation as it is now, also for the screen that shows it. */
export async function reload({ api, server, id }: Place): Promise<Detail> {
  const queryKey = keys.conversation(server.id, id)

  // A read under way may be older than what this one is for.
  await queryClient.cancelQueries({ queryKey, exact: true })

  return queryClient.fetchQuery({
    queryKey,
    queryFn: () => readChat(api, server.teamId, id),
    staleTime: 0,
    // Without a connection it fails, instead of holding up who waits for it.
    networkMode: 'always',
  })
}
