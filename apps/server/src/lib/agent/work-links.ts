import { randomUUID } from 'node:crypto'
import { announceWork } from './work-events'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { agentConversations, agentMessages } from './db/shared'
import { readsConversation, generalAccessOf } from './db/access'
import { conversationParticipantIds } from './db/participants'
import { codeQueue } from './code-queue-store'
import { hasPendingUserMessage } from './pending-messages'
import { runChannels } from './run-admission'
import type { AgentConversation } from './db'
import type { ThreadActor } from './thread-bridge'
import { workLinks, digest, unavailable, conflict, assertWorkTarget } from './work-binding'
import type { WorkLink } from './work-binding'

// Only the server's binding for this turn can identify the referring chat.
// Failure to resolve a group never turns it into a private Bot request.
export async function workOrigin(
  actor: ThreadActor,
  source: AgentConversation,
  target?: AgentConversation,
  dispatch = false,
) {
  if (
    source.archivedAt ||
    source.userId !== actor.userId ||
    source.teamId !== actor.teamId ||
    source.kind === 'channel'
  )
    throw unavailable()
  const context = source.claudeCodePreviewContext

  if (
    actor.streamId &&
    context?.activeTurnStreamId &&
    actor.streamId !== context.activeTurnStreamId
  )
    throw unavailable()
  const channels = actor.streamId ? await runChannels({ ...actor, streamId: actor.streamId }) : []
  const channelId =
    context?.activeChannelId ??
    actor.activeChannelId ??
    (channels.length === 1 ? channels[0] : undefined)

  if (
    (channels.length > 1 && !context?.activeChannelId) ||
    ((actor.sharedChannel || context?.sharedChannel) && !channelId)
  )
    throw unavailable()
  const messageId = context?.activeTurnMessageId

  if (!channelId) return { originId: source.sessionId, originMessageId: messageId, shared: false }
  const channel = await agentConversations().findOne({
    teamId: actor.teamId,
    sessionId: channelId,
    kind: 'channel',
    agentSessionIds: source.sessionId,
    archivedAt: { $exists: false },
  })

  if (!channel || !conversationParticipantIds(channel).includes(actor.userId)) throw unavailable()
  const shared =
    actor.sharedChannel ||
    context?.sharedChannel ||
    channel.group ||
    conversationParticipantIds(channel).length > 1 ||
    generalAccessOf(channel) !== 'none'

  if (shared && (!target || !audienceCanRead(channel, target))) throw unavailable()
  if (
    dispatch &&
    (channel.external ||
      (shared &&
        (!channel.group ||
          generalAccessOf(channel) !== 'none' ||
          conversationParticipantIds(channel).some((id) => id !== actor.userId))))
  )
    throw unavailable()
  const indices = context?.workPostIndices

  if (dispatch && indices?.length && indices.length > 1 && actor.originPostIndex === undefined)
    throw new AppError(
      409,
      'work_origin_ambiguous',
      'Choose the requesting owner post by originPostIndex.',
    )
  const index = actor.originPostIndex ?? indices?.at(-1)

  if (index !== undefined && !indices?.includes(index)) throw unavailable()
  if (index !== undefined) {
    const post = await agentMessages().findOne(
      {
        sessionId: channelId,
        userId: channel.userId,
        index,
        'metadata.sender.id': actor.userId,
        'metadata.sender.type': 'user',
        ...(channel.group && !channel.external ? { 'metadata.replyAgentId': actor.sessionId } : {}),
      },
      { projection: { messageId: 1 } },
    )

    if (!post) throw unavailable()

    return { originId: channelId, originMessageId: post.messageId, shared }
  }
  if (shared || (dispatch && (indices || source.avatar))) throw unavailable()
  const notice = messageId
    ? await agentMessages().findOne(
        { userId: actor.userId, sessionId: source.sessionId, messageId, role: 'user' },
        { projection: { metadata: 1 } },
      )
    : null

  return {
    originId: channelId,
    originMessageId: notice?.metadata?.channelPost?.id ?? messageId,
    shared,
  }
}
export function audienceCanRead(channel: AgentConversation, target: AgentConversation) {
  return (
    channel.teamId === target.teamId &&
    (generalAccessOf(channel) === 'none' || generalAccessOf(target) !== 'none') &&
    conversationParticipantIds(channel).every((id) => readsConversation(target, id))
  )
}

export async function reconcileWorkLink(link: WorkLink) {
  if (link.status) return link.status
  const { userId, targetId: sessionId, messageId } = link
  const message = await agentMessages().findOne(
    { userId, sessionId, messageId },
    { projection: { _id: 1 } },
  )
  const queue = !message && link.projectId ? await codeQueue(userId, sessionId) : null
  const pending =
    !message &&
    (queue?.delivering.some((row) => row.id === messageId) ||
      queue?.receipts.some((row) => row.id === messageId) ||
      (await hasPendingUserMessage(userId, sessionId, messageId)))

  if (!message && !pending) return
  const status = message ? 'started' : 'queued'

  await acceptLink(link, status)

  return status
}

async function acceptLink(link: WorkLink, status: 'started' | 'queued') {
  const update = await workLinks().updateOne(
    { _id: link._id, signature: link.signature, status: { $exists: false } },
    { $set: { acceptedAt: new Date(), status }, $unset: { lease: '', failedAt: '' } },
  )

  if (update.modifiedCount) await announceWork(link.teamId, link.originId)
}

// Persist each action and checkout separately. A lost response is reconciled by
// message identity, without reading a transcript into the requesting Bot.
export async function deliverWork(args: {
  actor: ThreadActor
  source: AgentConversation
  target: AgentConversation
  action: WorkLink['action']
  requestId: string
  messageId: string
  prompt: string
  criteria?: string[]
  origin?: { originId: string; originMessageId?: string }
  dispatch: () => Promise<{ status: 'queued' | 'started' }>
}) {
  const { actor, source, target, action, requestId, messageId, prompt, criteria } = args
  const { userId, teamId, sessionId: sourceId } = actor

  if (!(await getTeamMembership(userId, teamId))) throw unavailable()
  await assertWorkTarget(actor, target)
  const origin = args.origin ?? (await workOrigin(actor, source, target))

  if (source.archivedAt || source.userId !== userId || source.teamId !== teamId) throw unavailable()
  if (origin.originId !== sourceId) {
    const channel = await agentConversations().findOne({
      teamId,
      sessionId: origin.originId,
      kind: 'channel',
      agentSessionIds: sourceId,
      archivedAt: { $exists: false },
    })

    if (
      !channel ||
      !conversationParticipantIds(channel).includes(userId) ||
      !audienceCanRead(channel, target)
    )
      throw unavailable()
  }
  if (
    criteria?.length &&
    (!target.workspace?.projectId ||
      source.kind === 'channel' ||
      source.generalAccess !== 'none' ||
      source.participantIds?.some((id) => id !== userId) ||
      (source.sessionId === origin.originId && source.avatar))
  )
    throw new AppError(
      409,
      'review_unavailable',
      'Request a review for a Code Task in a private conversation.',
    )
  const targetId = target.sessionId
  const _id = digest([userId, teamId, sourceId, action, requestId])
  const signature = digest([
    targetId,
    origin.originId,
    prompt,
    criteria ?? null,
    target.workspace?.workspaceId,
    ...(target.delegation?.flow ? [origin.originMessageId] : []),
  ])
  const candidate: WorkLink = {
    _id,
    signature,
    userId,
    teamId,
    sourceId,
    targetId,
    requestId,
    messageId,
    action,
    originId: origin.originId,
    ...(origin.originMessageId ? { originMessageId: origin.originMessageId } : {}),
    ...(target.workspace?.projectId
      ? { projectId: target.workspace.projectId, workspaceId: target.workspace.workspaceId }
      : {}),
    ...(criteria?.length
      ? { review: { criteria, state: 'watching', attempts: 0, version: 1, nextCheck: new Date() } }
      : {}),
    createdAt: new Date(),
  }

  try {
    await workLinks().updateOne({ _id }, { $setOnInsert: candidate }, { upsert: true })
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error
  }
  const saved = await workLinks().findOne({ _id })

  if (!saved || saved.signature !== signature || saved.messageId !== messageId) throw conflict()
  const existing = await reconcileWorkLink(saved)

  if (existing) return { status: existing, repeated: true }
  const key = randomUUID()
  const claim = await workLinks().updateOne(
    {
      _id,
      status: { $exists: false },
      $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: new Date() } }],
    },
    { $set: { lease: { key, until: new Date(Date.now() + 120_000) } } },
  )

  if (!claim.matchedCount) {
    const current = await workLinks().findOne({ _id })

    if (current?.status) return { status: current.status, repeated: true }
    throw new AppError(
      409,
      'dispatch_pending',
      'This action is being delivered. Look up this requestId before retrying.',
    )
  }
  try {
    const started = await args.dispatch()

    await acceptLink(saved, started.status)

    return { status: started.status, repeated: false }
  } catch (error) {
    const recovered = await reconcileWorkLink(saved)

    if (recovered) return { status: recovered, repeated: true }
    await workLinks().updateOne(
      { _id, 'lease.key': key },
      { $unset: { lease: '' }, $set: { failedAt: new Date() } },
    )
    await announceWork(teamId, origin.originId)
    throw error
  }
}

export { workLinks, setupWorkLinks, assertWorkTarget } from './work-binding'

export type { Review, WorkLink } from './work-binding'
