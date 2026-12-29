import { randomUUID } from 'node:crypto'

import { channelNotice, withChannelPosts } from './channel-wake'
import { agentConversations, liveAttachment } from './db/shared'
import {
  listPendingUserMessages,
  requeuePendingAtHead,
  takePendingUserMessages,
} from './pending-queue'
import { sessionReleased } from './session-released'

import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'
import type { PendingUserMessage } from './pending-message-types'

import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { redisEnabled, withRedis } from '@/lib/redis'

// A busy adapter can explicitly rule out steering. Leave its notice on the
// durable queue instead of opening a control connection that it will refuse.
// A missing snapshot still allows an attempt. A subsequent push may enable it.
async function cannotSteer(agent: AgentConversation) {
  const sessionId = liveAttachment(agent)?.openabSessionId

  if (!sessionId || !agent.teamId) return Boolean(agent.avatar)
  const { readRuntimeStates } = await import('@/lib/claude-code-preview/runtime-state-store')
  const [state] = await readRuntimeStates(agent.teamId, [sessionId])

  // While a Bot is opening, even a warm session can still report idle.
  // Let its next active push trigger the retry instead of probing a stale session.
  if (agent.avatar && state) return state.state !== 'active' || !state.actions?.steer

  return state?.state === 'active' && state.actions?.steer === false
}

async function sameBotChat(agent: AgentConversation, channelId: string, streamId: string) {
  const { teamId, userId, sessionId, claudeCodePreviewContext: context } = agent

  if (!teamId || context?.activeChannelId !== channelId || context.activeTurnStreamId !== streamId)
    return false
  const { runChannels } = await import('./run-activity')
  const channels = await runChannels({ userId, sessionId, streamId })

  return (
    channels.length === 1 &&
    channels[0] === channelId &&
    Boolean(await getTeamMembership(userId, teamId))
  )
}

/** Only the owner's turn, with the same chat and audience, may take a Bot post. */
async function steerableRun(agent: AgentConversation, channelId: string) {
  if (agent.chiefPrivate || (await cannotSteer(agent))) return
  const { activeRunForSession } = await import('./run-activity')
  const { getActiveAgentRunForSession } = await import('./run-store')
  const getRun = agent.avatar ? activeRunForSession : getActiveAgentRunForSession
  const active = await getRun(agent.userId, agent.sessionId)

  if (
    !active ||
    active.deferredHeartbeat ||
    (active.actorUserId && active.actorUserId !== agent.userId)
  )
    return

  const context = agent.claudeCodePreviewContext

  if (context?.activeTaskReportId && context.activeTurnStreamId === active.streamId) return
  if (agent.avatar && !(await sameBotChat(agent, channelId, active.streamId))) return

  return active
}

// A second post can create a new notice while the first is away from the
// queue. Serialize reading through acknowledgement so it cannot resend the
// same unread page. A crashed replica loses this short claim automatically.
const steering = new Set<string>()

async function claimSteer(userId: string, sessionId: string) {
  const key = `atlas:agent-steer:${userId}:${sessionId}`

  if (!redisEnabled()) {
    if (steering.has(key)) return
    steering.add(key)

    return () => steering.delete(key)
  }
  const token = randomUUID()

  if ((await withRedis((c) => c.set(key, token, 'PX', 60_000, 'NX'))) !== 'OK') return

  return () =>
    withRedis((c) =>
      c.eval(
        "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0",
        1,
        key,
        token,
      ),
    )
}

/** Leave the notice queued until a live turn is ready to take it. */
export async function steerRunningTurn(
  agent: AgentConversation,
  channelId: string,
  metadata: MessageMetadata,
  waiting?: PendingUserMessage,
) {
  const active = await steerableRun(agent, channelId)

  if (!active) return false
  const { userId, sessionId } = agent
  const release = agent.avatar ? await claimSteer(userId, sessionId) : undefined

  if (agent.avatar && !release) return false
  let taken: PendingUserMessage[] = []
  let accepted = false

  try {
    if (waiting) {
      taken = await takePendingUserMessages(userId, sessionId, [waiting])
      if (!taken.length) return true
    }
    const notice = { source: 'agent.resource', metadata, renderedText: channelNotice(channelId) }
    const { messages, markRead, channelActors, workPostIndices } = await withChannelPosts(
      sessionId,
      userId,
      [notice],
      agent.teamId,
    )

    // A running turn's proxy was minted for its original actors.
    if (channelActors.some((id) => id !== userId)) return false
    const post = messages[0]

    if (post) {
      const { steerConversationRuntime } =
        await import('@/lib/claude-code-preview/session-execution-state')

      try {
        await steerConversationRuntime(
          agent,
          { text: post.renderedText, userId, metadata: post.metadata },
          randomUUID(),
        )
      } catch {
        return false
      }
    }

    // Once the runtime has accepted, a bookkeeping failure must not replay the input.
    accepted = true
    if (!post) return true
    if (agent.avatar) {
      await Promise.all([
        markRead(),
        agentConversations().updateOne(
          {
            sessionId,
            userId,
            teamId: agent.teamId,
            'claudeCodePreviewContext.activeChannelId': channelId,
            'claudeCodePreviewContext.activeTurnStreamId': active.streamId,
          },
          { $addToSet: { 'claudeCodePreviewContext.workPostIndices': { $each: workPostIndices } } },
        ),
      ])
    } else {
      const { addRunChannels } = await import('./run-store')

      await addRunChannels(userId, active.streamId, [channelId])
      await markRead()
    }

    return true
  } finally {
    try {
      if (!accepted && taken.length) {
        await requeuePendingAtHead(userId, sessionId, taken)
        // The turn may have ended while the notice was off the queue.
        sessionReleased(userId, sessionId)
      }
    } finally {
      await release?.()
    }
  }
}

/** Keep a queued notice eligible while a starting turn opens its session. */
export const QUEUED_NOTICE_STEER = { attempts: 15, delayMs: 2_000 }
const retrying = new Set<string>()

// Several posts can share one outstanding notice. They need just one retry loop.
export function steerQueuedNotice(
  agent: AgentConversation,
  channelId: string,
  metadata: MessageMetadata,
  noticeId: string,
) {
  if (retrying.has(noticeId)) return
  retrying.add(noticeId)
  void retrySteer(agent, channelId, metadata, noticeId)
    .catch((error: unknown) => {
      logError('agent.channel.steer_failed', error, {
        channel_id: channelId,
        session_id: agent.sessionId,
      })
    })
    .finally(() => retrying.delete(noticeId))
}

async function retrySteer(
  agent: AgentConversation,
  channelId: string,
  metadata: MessageMetadata,
  noticeId: string,
) {
  const { userId, sessionId, teamId } = agent
  let woken = false

  for (let attempt = 0; attempt < QUEUED_NOTICE_STEER.attempts; attempt++) {
    // Try immediately, then allow a new Bot turn time to attach.
    const delay = agent.avatar
      ? Math.min(QUEUED_NOTICE_STEER.delayMs, attempt * 250)
      : QUEUED_NOTICE_STEER.delayMs

    // Interrupt the backoff once, then keep the usual cadence on refusal.
    // Always re-read the notice, binding and permissions after waking.
    if (delay && agent.avatar && teamId && !woken) {
      const { waitForSteerableState } =
        await import('@/lib/claude-code-preview/runtime-state-store')

      woken = await waitForSteerableState(teamId, sessionId, delay)
    } else if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    const waiting = (await listPendingUserMessages(userId, sessionId)).find(
      (message) => message.id === noticeId,
    )

    if (!waiting) return
    const current = agent.avatar
      ? await agentConversations().findOne({ userId, sessionId, teamId: agent.teamId })
      : agent

    if (!current || current.archivedAt || (agent.avatar && !current.avatar)) return
    if (await steerRunningTurn(current, channelId, metadata, waiting)) return
  }
}
