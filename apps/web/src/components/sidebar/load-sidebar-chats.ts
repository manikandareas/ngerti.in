import type { AgentConversation, AgentConversationsPage } from '../../api/agent-types.ts'

type ReadPage = (options: {
  limit: number
  cursor?: string
  scope: 'mine' | 'shared'
  kind?: 'channel'
  archived: 'exclude'
  sort: 'activity'
}) => Promise<AgentConversationsPage>

/**
 * Page size is a transport bound, never a limit on the visible chat list.
 * The agents the viewer owns or was invited to and the channels they own or
 * joined, in one order of recent activity. The server lists the two apart, so
 * channels are their own listing. Anything shared with the whole team but
 * never joined stays out.
 */
const LISTINGS = [
  { scope: 'mine' },
  { scope: 'shared' },
  { scope: 'mine', kind: 'channel' },
  { scope: 'shared', kind: 'channel' },
] as const

export async function loadSidebarChats(
  readPage: ReadPage,
  isCurrent: () => boolean,
  firstPages: AgentConversationsPage[] = [],
): Promise<AgentConversation[] | null> {
  const lists = await Promise.all(
    LISTINGS.map(async (listing, index) => {
      const items: AgentConversation[] = []
      const cursors = new Set<string>()
      let cursor: string | undefined

      do {
        const page =
          (!cursor ? firstPages[index] : undefined) ??
          (await readPage({
            limit: 100,
            ...listing,
            archived: 'exclude',
            sort: 'activity',
            ...(cursor ? { cursor } : {}),
          }))

        if (!isCurrent()) return null
        items.push(...page.conversations)
        cursor = page.nextCursor ?? undefined
        if (cursor && cursors.has(cursor)) throw new Error('Repeated conversation cursor')
        if (cursor) cursors.add(cursor)
      } while (cursor)

      return items
    }),
  )

  if (!isCurrent() || lists.some((list) => list === null)) return null
  const conversations = new Map<string, AgentConversation>()

  for (const list of lists) {
    for (const conversation of list!) {
      if (!conversations.has(conversation.sessionId))
        conversations.set(conversation.sessionId, conversation)
    }
  }

  // Agents and group chats share one list (Chats), newest activity first.
  return [...conversations.values()].sort((a, b) => activityTime(b) - activityTime(a))
}

function activityTime(conversation: AgentConversation): number {
  return Date.parse(conversation.lastActiveAt) || 0
}
