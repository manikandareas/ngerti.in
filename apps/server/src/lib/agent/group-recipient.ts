import { AppError } from '@/lib/errors'
import { agentConversations, agentMessages } from './db/shared'
import type { AgentConversation } from './db/shared'
import type { MessageMetadata } from './message-metadata'

// Resolve once, before persistence. A retry or reconnect must not reinterpret a renamed
// Bot or a different lead as the addressee of an earlier post.
export async function groupRecipient(
  channel: AgentConversation,
  post: { text: string; metadata: MessageMetadata },
) {
  const ids = channel.agentSessionIds ?? []
  const addressed =
    post.metadata.references?.filter((ref) => ref.kind === 'bot' && ref.addressed) ?? []

  if (addressed.length > 1)
    throw new AppError(409, 'ambiguous_bot', 'Choose one Bot to answer this message.')
  if (!ids.length && !addressed.length) return

  const members = await agentConversations()
    .find(
      {
        sessionId: { $in: ids },
        teamId: channel.teamId,
        avatar: { $exists: true },
        archivedAt: { $exists: false },
      },
      { projection: { sessionId: 1, title: 1 } },
    )
    .toArray()
  const active = (id: string) => members.some((row) => row.sessionId === id)
  const selected = addressed[0]?.id

  if (selected) {
    if (!active(selected))
      throw new AppError(409, 'bot_unavailable', 'Choose a current Bot in this chat.')

    return selected
  }
  const replyId = post.metadata.replyTo?.id

  if (replyId) {
    const original = await agentMessages().findOne({
      sessionId: channel.sessionId,
      userId: channel.userId,
      messageId: replyId,
    })
    const sender = original?.metadata?.sender

    if (sender?.type === 'agent' && active(sender.id)) return sender.id
  }
  const text = post.text.toLowerCase()
  const named = members
    .filter((member) => {
      if (!member.title) return false
      const name = '@' + member.title.toLowerCase()
      const at = text.indexOf(name)

      return (
        at >= 0 &&
        (!at || /\s/u.test(text[at - 1]!)) &&
        (!text[at + name.length] || /[\s,.:!?#]/u.test(text[at + name.length]!))
      )
    })
    .sort((a, b) => b.title.length - a.title.length)

  if (named[0] && (!named[1] || named[0].title.length > named[1].title.length))
    return named[0].sessionId
  const lead = channel.leadAgentSessionId

  return lead && active(lead) ? lead : ids.find(active)
}
