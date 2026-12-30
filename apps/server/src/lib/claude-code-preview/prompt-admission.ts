import { registry, sessionsByConversation } from './agent-chat-registry'
import { refusal } from './runtime-refusal'
import { sessionContextStale } from './session-context'
import { probeExecutionState } from './session-execution-state'
import { resumeSessionOn } from './session-reattach'
import { probeFailure } from './turn-diagnostics'

import type { OpenAbSessionRuntime } from './openab-acp-session'
import type { TeamSession } from './team-openab-runtime'
import type { AgentConversation } from '@/lib/agent/db'

import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'

function idleForPrompt(session: TeamSession) {
  const pushed = session.runtimeExecutionSnapshot

  return pushed?.schemaVersion === 2 && pushed.phase === 'idle' && pushed.actions?.send
}

// OpenAB v2 checks session/prompt atomically and acknowledges the winner.
// A ready snapshot only saves the preflight. It cannot accept a prompt.
export async function directChatAdmission(
  session: TeamSession,
  runtime: OpenAbSessionRuntime | undefined,
  systemPrompt: string | undefined,
  opening: boolean,
) {
  if (
    !session.endpoint.local ||
    runtime?.provider !== 'pi' ||
    !(runtime.env?.NGERTIIN_BOT_DM || runtime.env?.NGERTIIN_BOT_WORK) ||
    session.activeTurn ||
    session.reattaching ||
    session.innerSessionLost ||
    systemPrompt !== session.systemPrompt ||
    sessionContextStale(session, Date.now())
  )
    return false
  if (!opening && !idleForPrompt(session)) return false

  return (await registry.connected(session.teamId, session.endpoint)) === session.client
}

// Both lock releases may wake a queue. For a live DM the prompt will
// perform the same atomic admission check as an immediate user send.
export async function readyForBotNotice(target: AgentConversation, channelId: string) {
  const { teamId, userId, sessionId, claudeCodePreview: attachment } = target

  if (!teamId || !attachment || attachment.forceNew || target.agentRuntime !== 'pi') return false
  const session = sessionsByConversation.get(`${teamId}:${sessionId}`)

  if (
    session?.userId !== userId ||
    session.endpoint.local?.userId !== userId ||
    session.openabSessionId !== attachment.openabSessionId ||
    session.endpoint.runtimeId !== target.runtimeId ||
    !sameRuntimeUrl(attachment.runtimeUrl, session.endpoint.url) ||
    session.runtime?.env?.NGERTIIN_BOT_DM !== channelId
  )
    return false

  return directChatAdmission(session, session.runtime, session.systemPrompt, false)
}

export async function checkAdmission(session: TeamSession) {
  // Query runtime admission without attaching a replacement prompt socket.
  const observe = () =>
    probeExecutionState({
      teamId: session.teamId,
      sessionId: session.conversationId,
      userId: session.conversationOwnerUserId ?? session.userId,
      agentRuntime: session.endpoint.provider ?? 'claude-code',
      runtimeId: session.endpoint.runtimeId,
      claudeCodePreview: {
        runtimeUrl: session.endpoint.url,
        openabSessionId: session.openabSessionId,
      },
    }).catch(async (cause: unknown) => {
      throw await probeFailure(cause, session.conversationId, session.endpoint)
    })
  const observed = await observe()

  if (observed.schemaVersion === 2 && observed.phase === 'resume_disconnected') {
    await resumeSessionOn(session, await registry.acquire(session.teamId, session.endpoint))
    const reattached = await observe()

    // Still parked: the next prompt would only land here again. Fail this one.
    if (reattached.schemaVersion === 2 && reattached.phase === 'resume_disconnected')
      throw new Error('The agent could not be reattached to its background work. Try again later.')
    // The same refusal admission gives a busy runtime: the client keeps the
    // message queued and sends it once the continuation finishes.
    throw refusal(
      'Reconnected to the agent; it is continuing after a background task. Send again once it finishes.',
    )
  }
  if (observed.schemaVersion !== 2)
    throw new Error(
      typeof observed.label === 'string' ? observed.label : 'Agent is not accepting messages',
    )
  if (!observed.actions?.send)
    throw refusal(observed.label ?? 'The agent cannot accept a message yet')
}
