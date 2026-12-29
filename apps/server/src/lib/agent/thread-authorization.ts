import { getTeamMembership } from '@/lib/identity'
import { getConversationBySessionId } from './db'
import { isChannel } from './db/channels'
import type { AgentConversation } from './db'

export type ThreadActor = {
  userId: string
  teamId: string
  sessionId: string
  locale: string
  activeChannelId?: string
  originPostIndex?: number
  sharedChannel?: true
  turnKey?: string
  streamId?: string
}
export type ThreadTurn = ThreadActor & {
  durable?: boolean
  fromChat?: boolean
  targetSessionId: string
  messageId: string
  prompt: string
}

export async function authorizeThreadActor(actor: ThreadActor): Promise<AgentConversation> {
  const source = await getConversationBySessionId(actor.sessionId)

  if (
    !source ||
    source.userId !== actor.userId ||
    source.teamId !== actor.teamId ||
    !(await getTeamMembership(actor.userId, actor.teamId))
  ) {
    throw new Error('Thread tools require your own conversation in a team you still belong to.')
  }

  return source
}

export async function authorizeThreadDelivery(
  data: ThreadActor & { targetSessionId: string },
): Promise<{ source: AgentConversation; target: AgentConversation }> {
  const source = await authorizeThreadActor(data)
  const target = await getConversationBySessionId(data.targetSessionId)

  if (
    !target ||
    target.sessionId === source.sessionId ||
    target.userId !== data.userId ||
    target.teamId !== data.teamId
  ) {
    throw new Error('Target must be another conversation you own in this team.')
  }
  if (isChannel(target)) throw new Error('A channel has no agent of its own to message.')

  return { source, target }
}
