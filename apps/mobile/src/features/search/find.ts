// Show cached titles immediately, then merge server matches including first messages.
import { useMemo, useEffect, useState } from 'react'

import { useConversations, useTeamQuery } from '../../api/hooks'
import { isBot, isFlowTask } from '../chat/bots'

import type { AgentConversation } from '../../../../web/src/api/agent-types'

export type Found = {
  bots: AgentConversation[]
  chats: AgentConversation[]
  tasks: AgentConversation[]
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** 0 starts the title, 1 starts a word, 2 is inside one; `undefined` is no match. */
function rank(title: string, needle: string): number | undefined {
  let best: number | undefined

  for (let at = title.indexOf(needle); at !== -1; at = title.indexOf(needle, at + 1)) {
    if (at === 0) return 0
    if (/[^\p{L}\p{N}]/u.test(title[at - 1])) return 1
    best = 2
  }

  return best
}

const groupOf = (row: AgentConversation): keyof Found => {
  if (isBot(row)) return 'bots'

  // Someone else's Task opens as a chat: the Code tab holds one's own.
  return (row.workspace?.projectId || isFlowTask(row)) &&
    row.kind !== 'channel' &&
    row.isOwner !== false
    ? 'tasks'
    : 'chats'
}

/** Best match first; equals keep the order given, which is newest activity first. */
export function find(rows: readonly AgentConversation[], text: string): Found {
  const needle = plain(text)
  const found: Found = { bots: [], chats: [], tasks: [] }

  if (!needle) return found
  const hits = rows
    .flatMap((row) => {
      const score = row.archivedAt ? undefined : rank(plain(row.title), needle)

      return score === undefined ? [] : [{ row, score }]
    })
    .sort((a, b) => a.score - b.score)

  for (const { row } of hits) found[groupOf(row)].push(row)

  return found
}

export function useFind(text: string) {
  const conversations = useConversations()
  const [search, setSearch] = useState('')

  useEffect(() => {
    const timeout = setTimeout(() => setSearch(text.trim().slice(0, 200)), 300)

    return () => clearTimeout(timeout)
  }, [text])
  const remote = useTeamQuery({
    key: (id, team) => [id, 'search', team, search],
    secret: true,
    enabled: !!search && search === text.trim(),
    read: async (api, teamId) =>
      (
        await Promise.all(
          ['mine', 'shared'].flatMap((scope) =>
            [undefined, 'channel'].map(
              async (kind) =>
                (
                  await api.get<{ conversations: AgentConversation[] }>('/agent/conversations', {
                    teamId,
                    kind,
                    scope,
                    search,
                    archived: 'exclude',
                    limit: 50,
                  })
                ).conversations,
            ),
          ),
        )
      ).flat(),
  })
  const found = useMemo(() => {
    const local = find(conversations.data ?? [], text)

    if (!search || search !== text.trim() || remote.error) return local
    const ids = new Set(
      Object.values(local)
        .flat()
        .map((row) => row.sessionId),
    )

    for (const row of remote.data ?? []) {
      if (ids.has(row.sessionId) || row.archivedAt) continue
      ids.add(row.sessionId)
      local[groupOf(row)].push(row)
    }

    return local
  }, [conversations.data, text, search, remote.data, remote.error])

  return {
    status: conversations.data ? 'ready' : conversations.error ? 'failed' : 'loading',
    ...found,
    refetch: (): Promise<unknown> => conversations.refetch(),
  } as const
}
