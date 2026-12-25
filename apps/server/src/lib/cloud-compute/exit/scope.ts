import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { checkStoredItem } from '@/lib/file-transfer/service-shared'
import { getStorageProvider } from '@/lib/storage'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { conversationFolder, exportable, renderMessage, uniqueNames, utf8 } from './transcript'

import type { Entry, ExportConversation } from './transcript'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Seat } from '@/lib/billing/records'
import type { FileTransferItem } from '@/models'

// The browser refuses archives over 100 MiB. Leave room for ZIP headers and for
// messages that arrive between preparing and downloading.
const TEXT_BYTES = 32 * 1024 * 1024
const TOTAL_BYTES = 90 * 1024 * 1024
const TRANSFERS = ['transfer-upload', 'transfer-download']

type Row = ExportConversation &
  Pick<
    AgentConversation,
    'userId' | 'generalAccess' | 'participantIds' | 'external' | 'agentSessionIds'
  >
export type ExportScope = {
  userId: string
  ownBots: ReadonlySet<string>
  conversations: ExportConversation[]
}
export type PlannedFile = { item: FileTransferItem; size: number }
export type ExportPlan = {
  scope: ExportScope
  files: PlannedFile[]
  bytes: number
  omitted: { conversations: number; files: number }
}

function isPrivate(row: Row, userId: string, ownBots: ReadonlySet<string>) {
  return (
    row.userId === userId &&
    row.generalAccess === 'none' &&
    !row.external &&
    !row.participantIds?.some((id) => id !== userId) &&
    (row.agentSessionIds ?? []).every((id) => ownBots.has(id))
  )
}

async function ownConversations({ teamId, userId }: Seat) {
  const rows: Row[] = await agentConversations()
    .find(
      { teamId, userId },
      {
        projection: {
          sessionId: 1,
          title: 1,
          kind: 1,
          createdAt: 1,
          userId: 1,
          generalAccess: 1,
          participantIds: 1,
          external: 1,
          agentSessionIds: 1,
        },
      },
    )
    .sort({ lastActiveAt: -1 })
    .toArray()
  const ownBots = new Set(rows.filter((row) => !row.kind).map((row) => row.sessionId))
  const conversations = rows.filter((row) => isPrivate(row, userId, ownBots))
  const kept = new Set(conversations.map((row) => row.sessionId))

  return {
    scope: { userId, ownBots, conversations },
    shared: rows.filter((row) => !kept.has(row.sessionId)).map((row) => row.sessionId),
  }
}

/** One conversation's own content, or null once it passes `limit` bytes. */
export async function readConversation(
  conversation: ExportConversation,
  { userId, ownBots }: ExportScope,
  limit: number,
) {
  const folder = conversationFolder(conversation)
  const name = uniqueNames()
  const groups = new Set<string>()
  const entries: Entry[] = []
  const text = [`# ${conversation.title}\n\n`]
  let bytes = 0
  // Tool output can be large and may hold commands or secrets. It never leaves MongoDB.
  const messages = agentMessages()
    .find(
      { userId, sessionId: conversation.sessionId },
      {
        projection: {
          role: 1,
          metadata: 1,
          turnKind: 1,
          createdAt: 1,
          parts: {
            $filter: {
              input: '$parts',
              as: 'part',
              cond: {
                $or: [
                  { $in: ['$$part.type', ['text', 'image', 'data-steering', ...TRANSFERS]] },
                  { $eq: ['$$part.toolName', 'render_artifact'] },
                ],
              },
            },
          },
        },
      },
    )
    .sort({ index: 1 })

  for await (const message of messages) {
    if (!exportable(message, conversation.kind === 'channel', userId, ownBots)) continue
    const part = renderMessage(message)

    text.push(part.markdown)
    bytes += Buffer.byteLength(part.markdown)
    for (const { name: path, data } of part.entries) {
      entries.push({ name: name(`${folder}/${path}`), data })
      bytes += data.byteLength
    }
    for (const id of part.groups) groups.add(id)
    if (bytes > limit) return null
  }
  entries.unshift({ name: `${folder}/conversation.md`, data: utf8(text.join('')) })

  return { entries, groups, bytes }
}

/** The groups also posted where someone else can open them. */
async function sharedGroups({ teamId, userId }: Seat, shared: string[], groupIds: string[]) {
  if (!groupIds.length) return new Set<unknown>()
  const others = await agentConversations()
    .find({ teamId, kind: 'channel', userId: { $ne: userId } }, { projection: { sessionId: 1 } })
    .toArray()
  const posts = await agentMessages()
    .find(
      {
        sessionId: { $in: [...shared, ...others.map((row) => row.sessionId)] },
        parts: { $elemMatch: { type: { $in: TRANSFERS }, groupId: { $in: groupIds } } },
      },
      { projection: { 'parts.groupId': 1 } },
    )
    .toArray()

  return new Set(
    posts.flatMap((post) =>
      (post.parts as ({ groupId?: unknown } | null)[]).map((p) => p?.groupId),
    ),
  )
}

async function privateFiles(
  seat: Seat,
  sessions: ReadonlySet<string>,
  shared: string[],
  named: ReadonlySet<string>,
) {
  const teamId = new ObjectId(seat.teamId)
  const ids = [...named].filter((id) => /^[a-f0-9]{24}$/.test(id)).map((id) => new ObjectId(id))
  const found = await fileTransferGroups()
    .find({
      teamId,
      userId: seat.userId,
      status: { $in: ['ready', 'partial'] },
      expiresAt: { $gt: new Date() },
      createdAt: { $gte: seat.joinedAt },
      $or: [{ sessionId: { $in: [...sessions] } }, { _id: { $in: ids } }],
    })
    .toArray()
  const candidates = found.filter((group) => !group.sessionId || sessions.has(group.sessionId))
  const posted = await sharedGroups(
    seat,
    shared,
    candidates.map((group) => group._id.toHexString()),
  )
  const groups = new Map(
    candidates
      .filter((group) => !posted.has(group._id.toHexString()))
      .map((group) => [group._id.toHexString(), group]),
  )

  if (!groups.size) return { stored: [], unreadable: 0 }
  const provider = getStorageProvider(seat.teamId)
  const items = await fileTransferItems()
    .find({ teamId, status: 'ready', groupId: { $in: [...groups.values()].map((g) => g._id) } })
    .sort({ createdAt: -1 })
    .toArray()

  const stored = items.filter((item) => {
    const group = groups.get(item.groupId.toHexString())

    try {
      if (group) checkStoredItem(group, item, provider)

      return Boolean(group)
    } catch {
      // One misplaced object must not keep the member from the rest of their files.
      return false
    }
  })

  return { stored, unreadable: items.length - stored.length }
}

/**
 * Everything the member may take with them, newest first, read only from the
 * application's own stores. Nothing here contacts a Computer. Downloading plans
 * again, so access lost after preparing is respected.
 */
export async function planExport(seat: Seat): Promise<ExportPlan> {
  const { scope, shared } = await ownConversations(seat)
  const sessions = new Set(scope.conversations.map((row) => row.sessionId))
  const included: ExportConversation[] = []
  const named = new Set<string>()
  const files: PlannedFile[] = []
  let bytes = 0

  for (const conversation of scope.conversations) {
    const content = await readConversation(conversation, scope, TEXT_BYTES - bytes)

    if (!content) continue
    included.push(conversation)
    bytes += content.bytes
    for (const id of content.groups) named.add(id)
  }
  const { stored, unreadable } = await privateFiles(seat, sessions, shared, named)

  for (const item of stored) {
    const size = item.actualSize ?? item.declaredSize

    if (bytes + size > TOTAL_BYTES) continue
    files.push({ item, size })
    bytes += size
  }

  return {
    scope: { ...scope, conversations: included },
    files,
    bytes,
    omitted: {
      conversations: scope.conversations.length - included.length,
      files: unreadable + stored.length - files.length,
    },
  }
}
