import { randomUUID } from 'node:crypto'

import { getSessionBypass, setSessionBypass } from '@/lib/agent/auto-mode/store'
import { wakeOfflineBox } from '@/lib/agent/devices/box-wake'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { fallBackBeforeTurn } from '@/lib/claude-code-preview/runtime-fallback'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'

import {
  getConversationBySessionId,
  recordAgentEvent,
  setConversationArchived,
  setConversationParent,
} from './db'
import { isChannel } from './db/channels'
import { requirePeerManagement } from './bot-management'
import { credentialSource } from './db/credential-source'
import { relatedQuestionsNote } from './db/pending-decision'
import { assertWorkTarget, deliverWork, workOrigin } from './work-links'
import { delegationThreadId } from './thread-delegation'
import { prepareThread } from './thread-delegation'

import type { AgentConversation } from './db'
import type { ThreadModelPick } from './thread-runtime'

export { delegationThreadId } from './thread-delegation'

export type ThreadActor = {
  userId: string
  teamId: string
  sessionId: string
  locale: string
  activeChannelId?: string
  sharedChannel?: true
  turnKey?: string
  streamId?: string
}
export type ThreadTurn = ThreadActor & {
  durable?: boolean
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
    runtimeId?: string
    requestId?: string
    projectId?: string
    reviewCriteria?: string[]
    workspaceMode?: 'inherit' | 'isolated'
  } = {},
) {
  const source = await authorizeThreadActor(actor)
  const { threadId, messageId } = await prepareThread(actor, source, prompt, title, pick)

  if ((source.workspace?.projectId || pick.projectId) && pick.requestId) {
    const target = await getConversationBySessionId(threadId)

    if (!target?.delegation?.ready || target.delegation.cancelledAt || !target.workspace?.projectId)
      throw new Error('This Project Task is not ready for delivery.')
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
      startThreadTurn({ ...actor, targetSessionId: threadId, messageId, prompt, durable: true }),
  })
  const { markProjectDelegationAccepted } = await import('./project-delegation-recovery')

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

  if (target.workspace?.projectId && !requestId)
    throw new Error('Send a stable requestId for this Code Task. Reuse it for every retry.')
  const data = {
    ...actor,
    targetSessionId: threadId,
    messageId: requestId ? 'work-' + delegationThreadId(actor, requestId) : randomUUID(),
    prompt,
  }

  if (requestId && !target.avatar) {
    const origin = await workOrigin(actor, originator, target)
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
      dispatch: () => startThreadTurn({ ...data, durable: !!target.workspace?.projectId }),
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

/** The agents the owner can run a thread on, each with its readiness and usage. */
export async function listThreadRuntimes(actor: ThreadActor) {
  const source = await authorizeThreadActor(actor)
  const { threadRuntimes } = await import('./thread-runtime')

  return threadRuntimes(actor, source.runtimeId)
}

/**
 * Controls for another conversation the actor owns: its permission mode, never
 * more than this conversation has, and the agent it runs on. A Task under a Bot
 * takes its credentials and its permission mode from its topmost parent
 * (credentialSource), so neither can be changed on the Task.
 */
export async function updateThread(
  actor: ThreadActor,
  threadId: string,
  change: {
    fullAccess?: boolean
    runtimeId?: string
  } & ThreadModelPick,
) {
  const { source, target } = await authorizeThreadDelivery({ ...actor, targetSessionId: threadId })

  await requirePeerManagement(actor, source, target)
  if (
    target.avatar &&
    change.fullAccess === true &&
    !(await getSessionBypass(threadId, actor.userId))
  )
    throw new Error('Only the owner can widen a Bot’s permission mode.')

  if (change.fullAccess && !(await getSessionBypass(actor.sessionId, actor.userId))) {
    throw new Error('Only a conversation in Full Access can give a thread Full Access.')
  }
  // First, so a Task under a Bot is refused before anything else changes.
  if (change.fullAccess !== undefined) {
    await setSessionBypass(threadId, actor.userId, change.fullAccess)
    recordAgentEvent({
      conversationId: threadId,
      userId: actor.userId,
      event: change.fullAccess ? 'auth.bypass_enabled' : 'auth.bypass_disabled',
      data: { sourceSessionId: actor.sessionId },
    })
  }
  const { assertThreadRuntime, setThreadModel } = await import('./thread-runtime')

  await assertThreadRuntime(actor, change.runtimeId)
  const { moveConversationRuntime } =
    await import('@/lib/claude-code-preview/conversation-runtime-move')
  const by = {
    actorId: actor.userId,
    agentSessionId: actor.sessionId,
    via: 'update_thread',
  } as const
  const runtime = change.runtimeId
    ? await moveConversationRuntime(target, change.runtimeId, actor.userId, { by })
    : undefined
  // Apply any explicit choice after the move has preserved compatible settings.
  const model = await setThreadModel(threadId, actor.userId, change, by)

  return {
    threadId,
    ...(change.fullAccess === undefined
      ? {}
      : { mode: change.fullAccess ? 'full_access' : 'auto' }),
    ...(runtime ? { runtime } : {}),
    ...(model ? { model } : {}),
  }
}

/**
 * Answered before any receipt: a target whose agent cannot run, removed, signed
 * out or offline, is the sender's error now rather than a "started" that never runs.
 */
async function assertTargetCanRun(target: AgentConversation): Promise<boolean> {
  try {
    await resolveConversationChatRuntime(target.teamId, target, { userId: target.userId })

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

  // A thread's turn acts as its owner.
  if (delivered.workspace?.projectId) {
    await assertWorkTarget(data, delivered)
    if (delivered.workspace.state !== 'ready' || delivered.delegation?.cancelledAt)
      throw new Error('This Project Task is not ready. Check its status before sending again.')
  }
  const target = delivered.workspace?.projectId
    ? delivered
    : await fallBackBeforeTurn(delivered, delivered.userId)

  const ready = await assertTargetCanRun(target)
  // Lazy so importing the tools does not pull in the route graph.
  const { startConversationTurn } = await import('./conversation-turn')
  const prompt = data.prompt + relatedQuestionsNote(target, data.sessionId, 'sub-agent thread')
  const { status, run } = await startConversationTurn(
    { ...data, queueOnly: !ready || data.durable },
    target,
    prompt,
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

export async function setAgentThreadParent(
  actor: ThreadActor,
  threadId: string,
  parentThreadId: string | null,
) {
  const source = await authorizeThreadActor(actor)
  const target = await getConversationBySessionId(threadId)

  if (!target || target.userId !== actor.userId || target.teamId !== actor.teamId || target.avatar)
    throw new Error('Only an owned Task can be reparented.')
  await requirePeerManagement(actor, source, target)
  const [sourceRoot, targetRoot] = await Promise.all([
    credentialSource(source),
    credentialSource(target),
  ])

  if (sourceRoot.sessionId !== targetRoot.sessionId && target.parentSessionId)
    throw new Error('Only the person can move a Task out of another Bot’s credential scope.')
  if (parentThreadId) {
    const parent = await getConversationBySessionId(parentThreadId)

    if (!parent || parent.userId !== actor.userId || parent.teamId !== actor.teamId)
      throw new Error('Parent must be owned by you.')
    await requirePeerManagement(actor, source, parent)
    if ((await credentialSource(parent)).sessionId !== sourceRoot.sessionId)
      throw new Error('Only the person can move a Task into another Bot’s credential scope.')
  }
  const result = await setConversationParent(threadId, actor.userId, actor.teamId, parentThreadId)

  if (result === 'not_found') throw new Error('Thread must be a conversation you own in this team.')
  if (result === 'invalid_parent') {
    throw new Error(
      'Parent must be another conversation you own in this team, and not one nested below the thread.',
    )
  }

  return { threadId, parentThreadId }
}

/** Archive or restore an owned conversation in the actor's team, including this one. */
export async function setAgentThreadArchived(
  actor: ThreadActor,
  threadId: string,
  archived: boolean,
) {
  const source = await authorizeThreadActor(actor)
  const target = await getConversationBySessionId(threadId)

  if (!target || target.userId !== actor.userId || target.teamId !== actor.teamId) {
    throw new Error('Target must be a conversation you own in this team.')
  }
  await requirePeerManagement(actor, source, target)
  await setConversationArchived(threadId, archived)

  return { threadId, archived, _links: { web: `/teams/${actor.teamId}/agent/${threadId}` } }
}
