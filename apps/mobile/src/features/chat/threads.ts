import { botOfChat, botStates, byId, faceOf, isBot } from './bots'
import { plain } from './plain'

import type { BotState } from './bots'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { FaceOf } from '../../kit/face'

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
      const members = row.faces?.filter((face) => face.agent) ?? []
      const { lastMessage } = row

      return {
        id: row.sessionId,
        title: bot?.title || row.title || (row.faces ?? []).map(({ name }) => name).join(', '),
        group,
        faces: bot
          ? [faceOf(bot)]
          : members.map(({ id, agent }) => ({
              avatar: agent?.avatar ?? id,
              background: agent?.avatarBackground,
            })),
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
