import { randomUUID } from 'node:crypto'
import { getConversationBySessionId } from './db'
import { deliverWork, workOrigin } from './work-links'
import { delegationThreadId, prepareThread } from './thread-delegation'

import type { AgentConversation } from './db'
import type { ThreadModelPick } from './thread-runtime'

import { authorizeThreadActor, authorizeThreadDelivery } from './thread-authorization'
import type { ThreadActor } from './thread-authorization'
import { startThreadTurn } from './thread-delivery'

export { delegationThreadId } from './thread-delegation'

function receipt(
  actor: ThreadActor,
  messageId: string,
  { status, target }: Awaited<ReturnType<typeof startThreadTurn>>,
) {
  return {
    status,
    threadId: target.sessionId,
    messageId,
    // Where this message runs, which the chat shows on its card.
    ...(target.agentRuntime ? { agentRuntime: target.agentRuntime } : {}),
    ...(target.runtimeLabel ? { runtimeLabel: target.runtimeLabel } : {}),
    _links: { web: `/teams/${actor.teamId}/agent/${target.sessionId}` },
  }
}

export async function createAgentThread(
  actor: ThreadActor,
  prompt: string,
  title: string,
  pick: ThreadModelPick & {
    acknowledgement?: string
    runtimeId?: string
    requestId?: string
    projectId?: string
    reviewCriteria?: string[]
    workspaceMode?: 'inherit' | 'isolated'
  } = {},
) {
  const source = await authorizeThreadActor(actor)
  const { threadId, messageId } = await prepareThread(actor, source, prompt, title, pick)

  const chat =
    source.avatar && (source.claudeCodePreviewContext?.activeChannelId || actor.activeChannelId)

  if ((source.workspace?.projectId || pick.projectId || chat) && pick.requestId) {
    const target = await getConversationBySessionId(threadId)

    if (
      !target?.delegation?.ready ||
      target.delegation.cancelledAt ||
      (!target.workspace?.projectId && !target.delegation.flow)
    )
      throw new Error('This Task is not ready for delivery.')
    const started = await deliverDelegation(actor, source, target, prompt)

    return { ...receipt(actor, messageId, started), sourceThreadId: actor.sessionId }
  }
  const started = await startThreadTurn({ ...actor, targetSessionId: threadId, messageId, prompt })

  return { ...receipt(actor, messageId, started), sourceThreadId: actor.sessionId }
}

export async function deliverDelegation(
  actor: ThreadActor,
  source: AgentConversation,
  target: AgentConversation,
  prompt: string,
) {
  const definition = target.delegation

  if (!definition?.ready || definition.cancelledAt || target.parentSessionId !== actor.sessionId)
    throw new Error('This delegation is no longer active.')
  const threadId = target.sessionId
  const messageId = 'delegation-' + threadId
  const originId = definition.originId ?? target.originChannelIds?.[0] ?? source.sessionId
  const { status } = await deliverWork({
    actor,
    source,
    target,
    messageId,
    action: 'create',
    requestId: definition.requestId,
    prompt,
    origin: { originId, originMessageId: definition.originMessageId },
    criteria: definition.reviewCriteria,
    dispatch: () =>
      startThreadTurn({
        ...actor,
        targetSessionId: threadId,
        messageId,
        prompt,
        durable: true,
        fromChat: Boolean(source.avatar) && originId !== source.sessionId,
      }),
  })
  const { markProjectDelegationAccepted } = await import('./project-delegation-status')

  await markProjectDelegationAccepted(actor.userId, actor.teamId, threadId, status)

  return { status, target, run: Promise.resolve(undefined) }
}

export async function sendAgentThreadMessage(
  actor: ThreadActor,
  threadId: string,
  prompt: string,
  requestId?: string,
  reviewCriteria?: string[],
) {
  const { source: originator, target } = await authorizeThreadDelivery({
    ...actor,
    targetSessionId: threadId,
  })

  if ((target.workspace?.projectId || target.delegation?.flow) && !requestId)
    throw new Error('Send a stable requestId for this Task. Reuse it for every retry.')
  const data = {
    ...actor,
    targetSessionId: threadId,
    messageId: requestId ? 'work-' + delegationThreadId(actor, requestId) : randomUUID(),
    prompt,
  }

  if (requestId && !target.avatar) {
    const origin = await workOrigin(actor, originator, target, true)

    if (
      target.delegation?.flow &&
      (target.parentSessionId !== actor.sessionId || origin.originId !== target.delegation.originId)
    )
      throw new Error('This Task can only be revised from its original chat.')
    const started = await deliverWork({
      actor,
      source: originator,
      target,
      origin,
      action: 'send',
      requestId,
      prompt,
      messageId: data.messageId,
      criteria: reviewCriteria,
      dispatch: () =>
        startThreadTurn({
          ...data,
          durable: Boolean(target.workspace?.projectId) || Boolean(target.delegation?.flow),
          fromChat:
            Boolean(originator.avatar) &&
            origin.originId !== actor.sessionId &&
            target.parentSessionId === actor.sessionId &&
            target.delegation?.originId === origin.originId,
        }),
    })

    return receipt(actor, data.messageId, { ...started, target, run: Promise.resolve(undefined) })
  }
  const started = await startThreadTurn(data)
  const { getActiveAgentRunForSession, readRunChannels } = await import('./run-store')
  const active = await getActiveAgentRunForSession(actor.userId, actor.sessionId)
  const source = await getConversationBySessionId(actor.sessionId)

  // A message back up to its own parent is a report, not work handed on.
  if (active && source?.parentSessionId !== threadId) {
    const { noteDelegation } = await import('./delegation-note')

    await noteDelegation(
      actor,
      (await readRunChannels(actor.userId, active.streamId)).slice(0, 4),
      started.target,
      'send_message_to_thread',
    )
  }

  return receipt(actor, data.messageId, started)
}

export { authorizeThreadActor, authorizeThreadDelivery } from './thread-authorization'
export type { ThreadActor, ThreadTurn } from './thread-authorization'
export {
  listThreadRuntimes,
  updateThread,
  setAgentThreadParent,
  setAgentThreadArchived,
} from './thread-settings'
export { startThreadTurn } from './thread-delivery'
