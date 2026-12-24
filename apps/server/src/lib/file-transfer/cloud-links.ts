import { config } from '@/config'
import { readsConversation } from '@/lib/agent/db/access'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { cloudStore } from '@/lib/billing/records'
import { db } from '@/lib/db'
import { membershipEpoch } from '@/lib/entitlements/membership'
import { unavailable } from '@/lib/entitlements/scope'
import { isCloud } from '@/lib/instance/cloud'
import { generateOpaqueToken, hashToken } from '@/lib/oauth/tokens'

import type { TransferScope } from './service-shared'
import type { FileTransferGroup } from '@/models'
import type { ObjectId } from 'mongodb'

export type Ticket = {
  _id: string
  teamId: ObjectId
  userId: string
  groupId: string
  fileId: string
  expiresAt: Date
  ownerEpoch: number
  revision: number
  viewerId?: string
  viewerEpoch?: number
  channelId?: string
  conversationId?: string
  actorId?: string
  actorEpoch?: number
}

const tickets = () => db().collection<Ticket>('cloud_downloads')

export const setupDownloadExpiry = () =>
  tickets().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })

// Browser links also require the original signed-in viewer. Remote jobs use
// short-lived bearer capabilities scoped to one object, never a bucket URL.
export type LinkViewer = Pick<Ticket, 'viewerId' | 'channelId' | 'actorId' | 'conversationId'>

export async function validTicket(ticket: Ticket) {
  const teamId = ticket.teamId.toHexString()
  const account = await cloudStore().accounts.findOne(
    { _id: teamId },
    { projection: { revision: 1 } },
  )

  if (
    ticket.expiresAt <= new Date() ||
    (account?.revision ?? 0) !== ticket.revision ||
    (await membershipEpoch(teamId, ticket.userId)) !== ticket.ownerEpoch
  )
    return false
  if (ticket.viewerId) {
    const joined = await membershipEpoch(teamId, ticket.viewerId)

    if (joined === null || joined !== ticket.viewerEpoch) return false
  }
  if (ticket.conversationId) {
    const actor = ticket.actorId ?? ticket.userId
    const epoch = await membershipEpoch(teamId, actor)
    const conversation = await agentConversations().findOne({
      sessionId: ticket.conversationId,
      teamId,
      archivedAt: { $exists: false },
    })

    return (
      epoch !== null &&
      epoch === (ticket.actorEpoch ?? ticket.ownerEpoch) &&
      Boolean(
        conversation &&
        readsConversation(conversation, actor) &&
        readsConversation(conversation, ticket.userId),
      )
    )
  }
  if (!ticket.channelId) return !ticket.viewerId || ticket.viewerId === ticket.userId
  const chat = await agentConversations().findOne({
    teamId,
    sessionId: ticket.channelId,
    kind: 'channel',
  })

  if (!chat || !readsConversation(chat, ticket.viewerId ?? ticket.userId)) return false

  return Boolean(
    await agentMessages().findOne(
      {
        sessionId: chat.sessionId,
        userId: chat.userId,
        parts: {
          $elemMatch: {
            type: { $in: ['transfer-upload', 'transfer-download'] },
            groupId: ticket.groupId,
          },
        },
      },
      { projection: { _id: 1 } },
    ),
  )
}

export async function issueDownload(
  group: FileTransferGroup,
  fileId: string,
  viewer: LinkViewer = {},
) {
  const teamId = group.teamId.toHexString()
  const secret = generateOpaqueToken()
  const expiresAt = new Date(Math.min(group.expiresAt.getTime(), Date.now() + 120_000))
  const ownerEpoch = await membershipEpoch(teamId, group.userId)
  const viewerEpoch = viewer.viewerId ? await membershipEpoch(teamId, viewer.viewerId) : undefined

  if (ownerEpoch === null || ownerEpoch > group.createdAt.getTime() || viewerEpoch === null)
    throw unavailable()
  const account = await cloudStore().accounts.findOne(
    { _id: teamId },
    { projection: { revision: 1 } },
  )
  const actorEpoch = viewer.actorId ? await membershipEpoch(teamId, viewer.actorId) : undefined

  if (actorEpoch === null) throw unavailable()
  const ticket: Ticket = {
    _id: hashToken(secret),
    teamId: group.teamId,
    userId: group.userId,
    groupId: group._id.toHexString(),
    fileId,
    expiresAt,
    ownerEpoch,
    revision: account?.revision ?? 0,
    ...(viewer.viewerId ? { viewerId: viewer.viewerId, viewerEpoch } : {}),
    ...(viewer.channelId ? { channelId: viewer.channelId } : {}),
    ...(viewer.conversationId ? { conversationId: viewer.conversationId } : {}),
    ...(viewer.actorId ? { actorId: viewer.actorId, actorEpoch } : {}),
  }

  if (!(await validTicket(ticket))) throw unavailable()
  await tickets().insertOne(ticket)
  const path = viewer.viewerId ? '/_workspace/cloud-download' : '/cloud-download'
  const url = new URL(path, config.auth.publicBaseUrl)

  url.searchParams.set('ticket', secret)

  return { url: url.toString(), expiresAt }
}

export async function redeemDownload(request: Request, viewerId?: string) {
  const key = new URL(request.url).searchParams.get('ticket')

  if (!isCloud() || !key) throw unavailable()
  const ticket = await tickets().findOne({ _id: hashToken(key), expiresAt: { $gt: new Date() } })

  if (!ticket || ticket.viewerId !== viewerId || !(await validTicket(ticket))) throw unavailable()
  const { downloadFile } = await import('./download')
  const url = new URL(request.url)

  url.search = ''
  url.searchParams.set('fileId', ticket.fileId)

  return downloadFile(
    { teamId: ticket.teamId, userId: ticket.userId, ticket },
    ticket.groupId,
    new Request(url.toString(), { signal: request.signal, headers: request.headers }),
  )
}

// Bound active reads as well as URL issuance. A stalled storage read must
// revalidate before passing its next chunk, without buffering the whole file.
export function guardDownload(
  body: ReadableStream<Uint8Array>,
  scope: TransferScope,
  group: FileTransferGroup,
) {
  if (!isCloud()) return body
  let nextCheck = 0
  let remaining = 0
  const teamId = scope.teamId.toHexString()

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      async transform(chunk, controller) {
        if (Date.now() >= nextCheck || chunk.byteLength > remaining) {
          const epoch = await membershipEpoch(teamId, scope.userId)

          if (epoch === null || epoch > group.createdAt.getTime() || group.expiresAt <= new Date())
            throw unavailable()
          if (scope.ticket && !(await validTicket(scope.ticket))) throw unavailable()
          if (scope.channelId && scope.viewerId) {
            const chat = await agentConversations().findOne({
              teamId,
              sessionId: scope.channelId,
              kind: 'channel',
            })

            if (
              !chat ||
              !readsConversation(chat, scope.viewerId) ||
              (await membershipEpoch(teamId, scope.viewerId)) === null
            )
              throw unavailable()
          }
          nextCheck = Date.now() + 1000
          remaining = 1024 * 1024
        }
        remaining -= chunk.byteLength
        controller.enqueue(chunk)
      },
    }),
  )
}
