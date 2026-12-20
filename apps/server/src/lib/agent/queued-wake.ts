import { AppError } from '@/lib/errors'
import { wakeOfflineBox } from './devices/box-wake'
import { reportUndelivered } from './conversation-turn'
import { queueHead, takePendingUserMessages } from './pending-queue'
import { retryQueuedTurn } from './session-released'
import type { AgentConversation } from './db'
import type { PendingUserMessage } from './pending-message-types'

/**
 * A send never waits for a Box: the queue does, while it resumes in the background. True
 * when the queue is to wait. A Box its team's plan will not start never comes back, so
 * what waits on it fails now, with the plan's reason, a head at a time: the retry that
 * follows meets the same refusal for whatever queued behind.
 */
export async function waitForBox(
  userId: string,
  sessionId: string,
  target: AgentConversation | null,
  queue: PendingUserMessage[],
): Promise<boolean> {
  if (queue.length === 0) return false
  try {
    if (
      !(await wakeOfflineBox(target?.runtimeId, async () => {
        if (!target?.teamId)
          throw new AppError(403, 'access_denied', 'The Task is no longer available.')
        const head = queueHead(queue, userId)
        const { checkQueuedPlacement } = await import('./routine-placement')
        const { withChannelPosts } = await import('./channel-wake')
        const { authorizeWake } = await import('@/lib/claude-code-preview/runtime-binding')

        for (const item of head) await checkQueuedPlacement(item, target)
        const { channelActors, privateChat } = await withChannelPosts(
          sessionId,
          userId,
          head,
          target.teamId,
        )

        await authorizeWake(
          target,
          head[0]?.actorUserId ?? userId,
          channelActors,
          privateChat || !!head[0]?.introductionChannelId,
        )
      }))
    )
      return false
  } catch (error) {
    if (!(error instanceof AppError) || error.status >= 500 || error.code === 'runtime_offline')
      throw error
    const refused = await takePendingUserMessages(userId, sessionId, queueHead(queue, userId))

    await reportUndelivered(
      { userId, teamId: target?.teamId, targetSessionId: sessionId },
      refused,
      `did not run: ${error.message}`,
      error,
    )
  }
  retryQueuedTurn(userId, sessionId)

  return true
}
