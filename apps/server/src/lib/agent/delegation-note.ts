import { logError } from '@/lib/observability'

import { agentConversations, getConversationBySessionId } from './db'
import { pushTimelineEvent } from './db/participants'

import type { AgentConversation } from './db'
import type { DelegationFace } from './db/timeline-events'
import type { ThreadActor } from './thread-bridge'

const faceOf = (conversation: Pick<
  AgentConversation,
  'sessionId' | 'title' | 'avatar' | 'avatarBackground' | 'agentRuntime'
>): DelegationFace => ({
  sessionId: conversation.sessionId,
  title: conversation.title || 'Task',
  ...(conversation.avatar ? { avatar: conversation.avatar } : {}),
  ...(conversation.avatarBackground ? { avatarBackground: conversation.avatarBackground } : {}),
  ...(conversation.agentRuntime ? { provider: conversation.agentRuntime } : {}),
})

/**
 * The chats whose posts woke the delegating run show a line that it handed work on.
 * A run nobody woke from a chat (a Task, a schedule) leaves no line anywhere.
 */
export async function noteDelegation(
  actor: ThreadActor,
  channelIds: readonly string[],
  to: Parameters<typeof faceOf>[0],
  via: 'create_thread' | 'assign_bot_task' | 'send_message_to_thread',
) {
  if (!channelIds.length) return
  try {
    const from = await getConversationBySessionId(actor.sessionId)

    if (!from) return
    const at = new Date()

    await agentConversations().updateMany(
      { sessionId: { $in: [...channelIds] }, teamId: actor.teamId },
      {
        $set: { transcriptUpdatedAt: at },
        $push: pushTimelineEvent({
          kind: 'delegated',
          at,
          actorId: actor.userId,
          via,
          from: faceOf(from),
          to: faceOf(to),
        }),
      },
    )
  } catch (error) {
    // The work was handed on; a lost line must not fail the delegation.
    logError('agent.delegation.note_failed', error, { session_id: actor.sessionId })
  }
}
