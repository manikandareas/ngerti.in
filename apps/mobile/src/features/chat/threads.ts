import { botOf, botOfChat, botStates, byId, chatWith, faceOf, facesOf, isBot } from './bots'
import { plain } from './plain'

import type { BotState } from './bots'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { FaceOf } from '../../kit/face'

export function waitingCounts(
  conversations: readonly AgentConversation[],
  waiting: readonly { sessionId: string }[],
) {
  const rows = byId(conversations)
  const counts = new Map<string, number>()

  for (const { sessionId } of waiting) {
    const row = rows.get(sessionId)

    if (!row || row.archivedAt) continue
    const id = botOf(row, rows)?.sessionId ?? sessionId

    counts.set(id, (counts.get(id) ?? 0) + 1)
  }

  return counts
}

export type Thread = {
  id: string
  title: string
  group: boolean
  faces: FaceOf[]
  /** The Bot behind a one-to-one chat. */
  bot?: AgentConversation
  state: BotState
  /** `from` is a member's name, or 'me' in a group. */
  last?: { text: string; from?: string }
  at: number
  unread: boolean
  canArchive: boolean
}

/** The usual home chat needs neither activity summaries nor every message preview. */
export function homeChat(rows: readonly AgentConversation[]): string | undefined {
  const chief = rows.find((row) => row.isChiefOfStaff && isBot(row) && !row.archivedAt)

  if (chief) return chatWith(chief.sessionId, rows)
  const list = threads(rows, new Set())

  return (list.find((thread) => thread.bot) ?? list[0])?.id
}

/** The chats a person has: one per Bot, and the groups. Tasks have their own tab. */
export function threads(
  conversations: readonly AgentConversation[],
  asking: ReadonlySet<string>,
): Thread[] {
  const rows = byId(conversations)
  const states = botStates(conversations, asking)
  const chatted = new Set(conversations.map(botOfChat))

  return conversations
    .filter(
      (row) =>
        !row.archivedAt && (row.kind === 'channel' || (isBot(row) && !chatted.has(row.sessionId))),
    )
    .map((row) => {
      const bot = isBot(row) ? row : rows.get(botOfChat(row) ?? '')
      const group = row.kind === 'channel' && !botOfChat(row)
      const { lastMessage } = row

      return {
        id: row.sessionId,
        title: bot?.title || row.title || (row.faces ?? []).map(({ name }) => name).join(', '),
        group,
        faces: bot ? [faceOf(bot)] : facesOf(row),
        bot,
        state: group
          ? asking.has(row.sessionId)
            ? 'asks'
            : 'idle'
          : ((bot && states.get(bot.sessionId)) ?? 'idle'),
        last: lastMessage && {
          text: plain(lastMessage.text),
          from: group ? (lastMessage.from ?? 'me') : undefined,
        },
        at: Date.parse(row.lastActiveAt),
        unread: (row.activitySeq ?? 0) > (row.readSeq ?? 0),
        // A group of someone else is left, not archived. The Chief of Staff has to be replaced first.
        canArchive: Boolean(row.isOwner) && !bot?.isChiefOfStaff,
      } satisfies Thread
    })
}
