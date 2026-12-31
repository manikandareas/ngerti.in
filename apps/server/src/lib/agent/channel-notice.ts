import { randomUUID } from 'node:crypto'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { getConversationBySessionId } from './db'
import { steerQueuedNotice, steerRunningTurn } from './channel-steering'
import { channelNotice, channelNoticeSender } from './channel-wake'
import { chatName, isChannel } from './db/channels'
import { pushTimelineEvent } from './db/participants'
import { agentConversations } from './db/shared'
import { listPendingUserMessages } from './pending-queue'
import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'

/**
 * Turns agents may wake each other for between two posts by a person. Every
 * message wakes every other agent in the channel, so agents answering agents
 * multiply fast; past this they wait for someone to speak.
 */
export const CHANNEL_AGENT_TURN_BUDGET = 10

/** One more agent-woken turn, if the budget has room for it. */
async function spendTurn(channelId: string): Promise<boolean> {
  const spent = await agentConversations().updateOne(
    {
      sessionId: channelId,
      $or: [
        { agentTurns: { $exists: false } },
        { agentTurns: { $lte: CHANNEL_AGENT_TURN_BUDGET - 1 } },
      ],
    },
    { $inc: { agentTurns: 1 } },
  )

  return spent.matchedCount > 0
}

/**
 * The first time agents hit the budget, the channel says so once: the counter
 * steps past the budget, so a later refusal finds nothing to note.
 */
async function notePause(channelId: string) {
  await agentConversations().updateOne(
    { sessionId: channelId, agentTurns: CHANNEL_AGENT_TURN_BUDGET },
    {
      $inc: { agentTurns: 1 },
      $push: pushTimelineEvent({
        kind: 'agents_paused',
        at: new Date(),
        actorId: 'system',
        turns: CHANNEL_AGENT_TURN_BUDGET,
      }),
    },
  )
}

/**
 * An idle agent starts a turn. A busy Bot gets one queued notice per chat,
 * covering all unread posts. A human post can reach the current turn as soon
 * as the runtime is ready to take it.
 */
export async function notifyAgent(
  channel: AgentConversation & { teamId: string },
  sessionId: string,
  fromAgent: boolean,
) {
  const agent = await getConversationBySessionId(sessionId)

  // An archived agent stays archived: a channel post does not wake it back.
  if (!agent?.teamId || agent.teamId !== channel.teamId || isChannel(agent) || agent.archivedAt)
    return
  if (agent.managedOffer && !agent.runtimeId) return
  if (agent.isChiefOfStaff && agent.botOnboarding === 'pending' && !agent.runtimeId) return
  // An agent runs as its owner, so it goes quiet once its owner leaves the team.
  if (!(await getTeamMembership(agent.userId, channel.teamId))) return
  // The title is a member's words, so it travels only in the metadata.
  const metadata = channelNoticeSender(
    channel.teamId,
    channel.sessionId,
    chatName(channel) || 'Ngertiin channel',
  )

  // An agent's posts still wait for the turn to end: one wake per turn (#1458).
  // Save the Bot's wake before contacting a remote adapter. Admission and
  // publication of the human post must not wait on a steering round trip.
  if (!fromAgent && !agent.avatar && (await steerRunningTurn(agent, channel.sessionId, metadata)))
    return
  const waiting = (await listPendingUserMessages(agent.userId, sessionId)).find(
    (message) => message.metadata?.sender?.id === metadata.sender.id,
  )
  const queued = waiting?.id ?? (await startNotice(channel, agent, metadata, fromAgent))

  // A busy Bot can receive the saved post as soon as its turn accepts a steer.
  if (queued && !fromAgent) steerQueuedNotice(agent, channel.sessionId, metadata, queued)
}

/** Starts the notice's turn, or queues it: the id of a queued notice. */
async function startNotice(
  channel: AgentConversation & { teamId: string },
  agent: AgentConversation,
  metadata: MessageMetadata,
  fromAgent: boolean,
): Promise<string | undefined> {
  if (fromAgent && !(await spendTurn(channel.sessionId))) {
    await notePause(channel.sessionId)

    return undefined
  }
  const messageId = randomUUID()
  // Lazy so importing this does not pull in the route graph.
  const { startConversationTurn } = await import('./conversation-turn')
  const { status, run } = await startConversationTurn(
    {
      userId: agent.userId,
      teamId: channel.teamId, // The agent's too: only the channel's team wakes.
      targetSessionId: agent.sessionId,
      messageId,
      locale: agent.metadata?.locale ?? 'en-US',
    },
    agent,
    // Fixed per channel, so the queue's dedupe keeps one.
    channelNotice(channel.sessionId),
    'agent.resource',
    metadata,
  )

  // The channel already has its line: runTurn reports a notice it could not run.
  run.catch((error: unknown) => {
    logError('agent.channel.turn_failed', error, {
      channel_id: channel.sessionId,
      session_id: agent.sessionId,
    })
  })

  return status === 'queued' ? messageId : undefined
}
