import { getSessionBypass, setSessionBypass } from '@/lib/agent/auto-mode/store'
import {
  getConversationBySessionId,
  recordAgentEvent,
  setConversationArchived,
  setConversationParent,
} from './db'
import { requirePeerManagement } from './bot-management'
import { credentialSource } from './db/credential-source'
import type { ThreadModelPick } from './thread-runtime'

import { authorizeThreadActor, authorizeThreadDelivery } from './thread-authorization'
import type { ThreadActor } from './thread-authorization'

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
