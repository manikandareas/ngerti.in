import { boundProviderConnectionId } from './db/credential-source'
import { wakeOfflineBox } from '@/lib/agent/devices/box-wake'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { fallBackBeforeTurn } from '@/lib/claude-code-preview/runtime-fallback'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { relatedQuestionsNote } from './db/pending-decision'
import { assertWorkTarget } from './work-links'
import type { AgentConversation } from './db'

import { authorizeThreadDelivery } from './thread-authorization'
import type { ThreadTurn } from './thread-authorization'

/**
 * Answered before any receipt: a target whose agent cannot run, removed, signed
 * out or offline, is the sender's error now rather than a "started" that never runs.
 */
async function assertTargetCanRun(target: AgentConversation, fromChat: boolean): Promise<boolean> {
  try {
    await resolveConversationChatRuntime(target.teamId, target, {
      userId: target.userId,
      ...(fromChat ? { providerConnectionId: await boundProviderConnectionId(target) } : {}),
    })

    return true
  } catch (error) {
    if (
      target.workspace?.projectId &&
      error instanceof AppError &&
      ['runtime_offline', 'runtime_starting'].includes(error.code)
    )
      return false
    const reason = error instanceof Error ? error.message : String(error)
    const box =
      error instanceof AppError &&
      error.code === 'runtime_offline' &&
      (await wakeOfflineBox(target.runtimeId))

    if (fromChat && !box)
      throw new Error(
        'The selected Task runtime is unavailable. Check the account and computer before retrying.',
        { cause: error },
      )

    throw new Error(
      box
        ? 'The target thread runs on a Box that is resuming now. Resend in about a minute.'
        : `The target thread cannot run: ${reason} Move it to a running agent with update_thread runtimeId, then resend.`,
      { cause: error },
    )
  }
}

// An idle target starts its turn in this process. A busy one queues the message,
// which runs once that turn releases the session. Returns which happened; a
// message that then does not run is reported to its sender by runTurn.
export async function startThreadTurn(data: ThreadTurn) {
  const { source, target: delivered } = await authorizeThreadDelivery(data)

  if (delivered.delegation?.flow && (delivered.delegation.cancelledAt || delivered.archivedAt))
    throw new Error('This Task is no longer active.')
  // A thread's turn acts as its owner.
  if (delivered.workspace?.projectId) {
    await assertWorkTarget(data, delivered)
    if (delivered.workspace.state !== 'ready' || delivered.delegation?.cancelledAt)
      throw new Error('This Project Task is not ready. Check its status before sending again.')
  }
  const target =
    delivered.workspace?.projectId || delivered.delegation?.flow
      ? delivered
      : await fallBackBeforeTurn(delivered, delivered.userId)

  const privateBrief = Boolean(target.delegation?.flow || data.fromChat)
  const ready = await assertTargetCanRun(target, privateBrief)
  // Lazy so importing the tools does not pull in the route graph.
  const { startConversationTurn } = await import('./conversation-turn')
  const prompt = data.prompt + relatedQuestionsNote(target, data.sessionId, 'sub-agent thread')
  const { status, run } = await startConversationTurn(
    {
      ...data,
      queueOnly: !ready,
      persistBeforeStart: ready && data.durable,
      ...(privateBrief ? { workBrief: prompt } : {}),
    },
    target,
    privateBrief ? target.title : prompt,
    'agent.thread',
    {
      version: 1,
      sender: {
        type: 'agent',
        id: data.sessionId,
        displayName: source.title || 'Ngertiin agent',
        ...(source.agentRuntime ? { agentRuntime: source.agentRuntime } : {}),
      },
      source: 'agent.thread',
      sourceSessionId: data.sessionId,
      sentAt: new Date().toISOString(),
    },
  )

  run.catch((error: unknown) => {
    logError('agent.thread.turn_failed', error, {
      session_id: data.targetSessionId,
      source_session_id: data.sessionId,
      message_id: data.messageId,
    })
  })

  return { status, run, target }
}
