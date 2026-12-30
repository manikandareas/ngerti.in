import { getTeamMembership } from '@/lib/identity'

import { isPrivateDestination } from './chief-store'
import { postText } from './db/channels'
import { conversationParticipantIds } from './db/participants'
import { agentConversations, agentMessages } from './db/shared'
import { assertWorkTarget, digest, unavailable, workLinks } from './work-binding'
import { announceWork } from './work-events'
import { audienceCanRead } from './work-links'

import type { AgentConversation } from './db'
import type { WorkLink } from './work-binding'

// A link identifies a request. It never grants access to a Task or a chat.
export async function resolveWorkChat(link: WorkLink) {
  const { userId, teamId, sourceId, targetId, originId } = link
  const [member, parent, task, channel] = await Promise.all([
    getTeamMembership(userId, teamId),
    agentConversations().findOne({
      teamId,
      userId,
      sessionId: sourceId,
      archivedAt: { $exists: false },
    }),
    agentConversations().findOne({
      teamId,
      userId,
      sessionId: targetId,
      archivedAt: { $exists: false },
    }),
    agentConversations().findOne({
      teamId,
      sessionId: originId,
      kind: 'channel',
      agentSessionIds: sourceId,
      archivedAt: { $exists: false },
    }),
  ])

  if (
    !member ||
    !parent?.avatar ||
    !task ||
    task.avatar ||
    !channel ||
    channel.external ||
    channel.memberArchivedAt?.[userId] ||
    !conversationParticipantIds(channel).includes(userId) ||
    task.parentSessionId !== sourceId ||
    task.workspace?.projectId !== link.projectId ||
    task.workspace?.workspaceId !== link.workspaceId ||
    !audienceCanRead(channel, task) ||
    (task.delegation?.flow && task.delegation.originId !== originId)
  )
    return
  const privateChat: boolean = isPrivateDestination(channel, { ownerId: userId, teamId }, sourceId)

  if (!privateChat) {
    // A group must still include exactly the audience authorized for this work.
    if (
      !channel.group ||
      !link.originMessageId ||
      channel.generalAccess !== 'none' ||
      conversationParticipantIds(channel).some((id) => id !== userId)
    )
      return
    const selected = await agentMessages().findOne(
      {
        userId: channel.userId,
        sessionId: originId,
        messageId: link.originMessageId,
        'metadata.sender.type': 'user',
        'metadata.sender.id': userId,
        'metadata.replyAgentId': sourceId,
      },
      { projection: { _id: 1 } },
    )

    if (!selected) return
  }
  await assertWorkTarget({ userId, teamId, sessionId: sourceId, locale: 'en' }, task)

  return { channel, parent, task, privateChat }
}

export async function latestWork(
  link: Pick<WorkLink, 'teamId' | 'userId' | 'sourceId' | 'targetId' | 'originId'>,
) {
  const { teamId, userId, sourceId, targetId, originId } = link

  return workLinks().findOne(
    { teamId, userId, sourceId, targetId, originId },
    { sort: { createdAt: -1, _id: -1 } },
  )
}

export async function currentChatWork(
  userId: string,
  teamId: string,
  originId: string,
  id: string,
) {
  const link = await workLinks().findOne({ _id: id, teamId, userId, originId })
  const bound = link && (await resolveWorkChat(link))

  if (!link || !bound) throw unavailable()

  return { link, ...bound }
}

// At the head of the queue, check access again and use the owner's post for
// the public transcript. Only the model receives the handoff in turnContext.
export async function workInput(task: AgentConversation, messageId: string) {
  const link = await workLinks().findOne({
    userId: task.userId,
    teamId: task.teamId,
    targetId: task.sessionId,
    sourceId: task.parentSessionId,
    originId: task.delegation?.originId,
    messageId,
  })
  const binding = link && (await resolveWorkChat(link))

  if (
    !link ||
    !binding ||
    binding.task.delegation?.cancelledAt ||
    (binding.task.workStop && binding.task.workStop.at >= link.createdAt)
  )
    return
  const original =
    link.originMessageId &&
    (await agentMessages().findOne(
      {
        userId: binding.channel.userId,
        sessionId: binding.channel.sessionId,
        messageId: link.originMessageId,
        'metadata.sender.id': task.userId,
        'metadata.sender.type': 'user',
      },
      { projection: { parts: 1 } },
    ))

  return (original && postText(original.parts).trim()) || task.title
}

// Direct input is already admitted to the child. Bind that very message to the
// original DM without sending a second prompt or forwarding a private edit to a group.
export async function recordDirectWork(task: AgentConversation, actor: string, messageId: string) {
  const { userId, teamId, sessionId: targetId, parentSessionId: sourceId, delegation } = task

  if (!delegation?.flow || !teamId || !sourceId || userId !== actor || !delegation.originId) return
  const scope = { userId, teamId, targetId, sourceId, originId: delegation.originId }
  const first = await workLinks().findOne({ ...scope, action: 'create' })

  if (!first || !(await resolveWorkChat(first))?.privateChat) return
  const _id = digest([userId, teamId, targetId, 'direct', messageId])
  const now = new Date()

  const saved = await workLinks().updateOne(
    { _id },
    {
      $setOnInsert: {
        ...scope,
        _id,
        originMessageId: first.originMessageId,
        messageId,
        requestId: messageId,
        signature: _id,
        action: 'direct',
        createdAt: now,
        acceptedAt: now,
        status: 'started',
      },
    },
    { upsert: true },
  )

  if (saved.upsertedCount) await announceWork(teamId, first.originId)

  return messageId
}
