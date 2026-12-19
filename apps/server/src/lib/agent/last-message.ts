import { plainText } from '@/lib/push/turn-outcome'

import { agentConversations, agentMessages } from './db/shared'
import { parseMessageMetadata } from './message-metadata'
import { withCurrentAgentNames } from './sender-names'

import type { AgentConversation } from './db/shared'

/**
 * A chat's newest message, for its list row's preview. `text` is plain text,
 * as a notification shows it, so no client renders markdown syntax; it is
 * empty when the message only carries files.
 * `from` names who sent it in a group chat, unless it was the viewer.
 */
export type LastMessage = { text: string; from?: string }

const PREVIEW_CHARS = 300
const FILE_PARTS = new Set(['file', 'transfer-upload', 'transfer-download'])

type Part = { type?: unknown; text?: unknown }

type Chat = Pick<AgentConversation, 'sessionId' | 'userId' | 'teamId'> & { kind?: string }
type Preview = { parts?: Part[]; metadata?: unknown }

// Skip tool-only messages and system wake-ups. Keep large tool outputs in Mongo.
const visible = {
  'parts.type': { $in: ['text', ...FILE_PARTS] },
  'metadata.sender.type': { $ne: 'system' },
}
const projection = {
  _id: 0,
  metadata: 1,
  parts: {
    $map: {
      input: {
        $filter: {
          input: '$parts',
          cond: { $in: ['$$this.type', ['text', ...FILE_PARTS]] },
        },
      },
      in: {
        type: '$$this.type',
        text: { $substrCP: [{ $ifNull: ['$$this.text', ''] }, 0, PREVIEW_CHARS] },
      },
    },
  },
}

export async function lastMessage(conversation: Chat, viewerId: string) {
  const [message] = await agentMessages()
    .find({ sessionId: conversation.sessionId, userId: conversation.userId, ...visible })
    .sort({ index: -1 })
    .limit(1)
    .project<Preview>(projection)
    .toArray()

  return preview(conversation, viewerId, message)
}

/** One round trip for the page, with an indexed top-one read per session. */
export async function lastMessagesForList(chats: Chat[], viewerId: string) {
  const individually = () =>
    Promise.all(chats.map((chat) => lastMessage(chat, viewerId).catch(() => null)))
  if (chats.length < 2) return individually()

  try {
    const rows = await agentConversations()
      .aggregate<{
        sessionId: string
        userId: string
        latest: Preview[]
      }>([
        { $match: { sessionId: { $in: chats.map((chat) => chat.sessionId) } } },
        { $project: { sessionId: 1, userId: 1 } },
        {
          $lookup: {
            from: agentMessages().collectionName,
            let: { session: '$sessionId', owner: '$userId' },
            pipeline: [
              {
                $match: {
                  ...visible,
                  $expr: {
                    $and: [{ $eq: ['$sessionId', '$$session'] }, { $eq: ['$userId', '$$owner'] }],
                  },
                },
              },
              { $sort: { index: -1 } },
              { $limit: 1 },
              { $project: projection },
            ],
            as: 'latest',
          },
        },
      ])
      .toArray()
    const bySession = new Map(rows.map((row) => [row.sessionId, row]))
    return await Promise.all(
      chats.map((chat) => {
        const row = bySession.get(chat.sessionId)
        return row?.userId === chat.userId
          ? preview(chat, viewerId, row.latest[0]).catch(() => null)
          : Promise.resolve(null)
      }),
    )
  } catch {
    // A malformed message must not suppress the other previews on the page.
    return individually()
  }
}

async function preview(
  conversation: Chat,
  viewerId: string,
  message?: Preview,
): Promise<LastMessage | undefined> {
  if (!message) return undefined
  const parts = message.parts ?? []
  // An agent's reply ends with its answer, so the last text says the most.
  const text = parts
    .flatMap((part) =>
      part.type === 'text' && typeof part.text === 'string' && part.text.trim() ? [part.text] : [],
    )
    .at(-1)
  const files = parts.some((part) => FILE_PARTS.has(part.type as string))

  if (!text && !files) return undefined
  const metadata = parseMessageMetadata(message.metadata)
  // Only a group chat's row names its sender, so only it looks the name up.
  const sender =
    conversation.kind === 'channel' && metadata && metadata.sender.id !== viewerId
      ? (await withCurrentAgentNames([{ metadata }], conversation.teamId))[0]?.metadata.sender
      : undefined
  const from = sender && shortName(sender.type, sender.displayName)

  return { text: plainText(text?.slice(0, PREVIEW_CHARS) ?? ''), ...(from ? { from } : {}) }
}

/** A person by their first name, as iMessage does; an agent's title is its only name. */
function shortName(type: string, displayName: string): string {
  return type === 'user' ? (displayName.trim().split(/\s+/)[0] ?? displayName) : displayName
}
