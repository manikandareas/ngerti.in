import { createHash, randomUUID } from 'node:crypto'

import { logError } from '@/lib/observability'

import { delegatedProjectBinding, prepareDelegatedWorkspace } from './projects/delegation-workspace'
import { claimAgentRunForSession } from './run-admission'
import { getSessionBypass, initializeSessionBypass } from './auto-mode/store'
import {
  agentConversations,
  getConversationBySessionId,
  setConversationArchived,
  upsertConversationShell,
} from './db'

import type { AgentConversation } from './db'
import type { ThreadActor } from './thread-bridge'
import type { ThreadModelPick } from './thread-runtime'

/** A request key identifies one delegation, never the next unrelated task. */
export function delegationThreadId(actor: ThreadActor, requestId: string): string {
  const digest = createHash('sha256')
    .update(JSON.stringify([actor.userId, actor.teamId, actor.sessionId, requestId]))
    .digest('hex')

  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`
}

export async function prepareThread(
  actor: ThreadActor,
  source: AgentConversation,
  prompt: string,
  title: string,
  pick: ThreadModelPick & {
    runtimeId?: string
    requestId?: string
    workspaceMode?: 'inherit' | 'isolated'
  },
) {
  const { assertThreadRuntime } = await import('./thread-runtime')
  const runtime = await assertThreadRuntime(actor, pick.runtimeId)
  const runtimeId = runtime?.id ?? source.runtimeId
  const scope = { ownerId: actor.userId, teamId: actor.teamId }
  const project = Boolean(source.workspace?.projectId || pick.workspaceMode)
  if (project && !pick.requestId)
    throw new Error(
      'Supply a stable requestId for a Project Task so workspace preparation can be resumed.',
    )
  const threadId = pick.requestId ? delegationThreadId(actor, pick.requestId) : randomUUID()
  const messageId = pick.requestId ? `delegation-${threadId}` : randomUUID()
  const delegation = pick.requestId
    ? {
        requestId: pick.requestId,
        promptHash: createHash('sha256').update(prompt).digest('hex'),
        ...(project
          ? {
              workspaceKey: createHash('sha256')
                .update(
                  JSON.stringify([
                    pick.workspaceMode ?? 'inherit',
                    pick.runtimeId ?? null,
                    pick.model ?? null,
                    pick.effort ?? null,
                    pick.fast ?? null,
                  ]),
                )
                .digest('hex'),
              pendingPrompt: prompt,
            }
          : {}),
      }
    : undefined
  const filter = { sessionId: threadId, userId: actor.userId, teamId: actor.teamId }
  const existing = pick.requestId ? await agentConversations().findOne(filter) : null
  const verify = (task: AgentConversation | null) => {
    if (
      !task ||
      task.userId !== actor.userId ||
      task.teamId !== actor.teamId ||
      task.parentSessionId !== actor.sessionId ||
      task.archivedAt ||
      task.delegation?.requestId !== delegation?.requestId ||
      task.delegation?.promptHash !== delegation?.promptHash ||
      (task.delegation?.workspaceKey ?? null) !== (delegation?.workspaceKey ?? null)
    )
      throw new Error(
        'This requestId already identifies different or archived work. Read the existing Task before delegating again.',
      )
    if (task.delegation?.cancelledAt)
      throw new Error(
        'This Project Task was stopped before delivery. Use a new requestId only for newly requested work.',
      )
    return task
  }
  if (existing && delegation) {
    if (verify(existing).delegation?.ready) return { threadId, messageId }
    if (!project || !existing.workspace?.projectId)
      throw new Error(
        'This Task is still preparing or its preparation was interrupted. Inspect the existing Task before retrying; do not create duplicate work.',
      )
  }
  const { getActiveAgentRunForSession, readRunChannels } = await import('./run-store')
  const active = await getActiveAgentRunForSession(actor.userId, actor.sessionId)
  const originChannelIds = active ? await readRunChannels(actor.userId, active.streamId) : []

  const release = project ? await claimAgentRunForSession(actor.userId, threadId, true) : undefined
  if (project && !release) throw new Error('This Task is preparing. Retry the same requestId.')
  try {
    let child: AgentConversation | null = existing
    if (!child) {
      const workspace = await delegatedProjectBinding(
        scope,
        source,
        runtimeId,
        threadId,
        pick.workspaceMode ? { mode: pick.workspaceMode } : undefined,
      )
      const { isNew } = await upsertConversationShell({
        ...filter,
        title,
        firstMessage: prompt,
        locale: actor.locale,
        source: 'agent.thread',
        agentRuntime: runtime?.provider ?? source.agentRuntime,
        runtimeId,
        runtimeLabel: runtime?.label ?? source.runtimeLabel,
        parentSessionId: actor.sessionId,
        delegation,
        originChannelIds,
        parentGrants: source,
        workspace,
      })
      child = await getConversationBySessionId(threadId)
      if (delegation && !isNew) {
        if (verify(child).delegation?.ready) return { threadId, messageId }
        if (!project)
          throw new Error(
            'This Task is still preparing. Retry the same requestId after it finishes.',
          )
      }
    }
    if (project) await prepareDelegatedWorkspace(scope, verify(child), messageId)
    // A thread runs in its parent's permission mode, as a hand-opened chat in the user's pick.
    await initializeSessionBypass(
      threadId,
      actor.userId,
      await getSessionBypass(actor.sessionId, actor.userId),
    )
    const { currentPick, setThreadModel } = await import('./thread-runtime')
    const inherits =
      !pick.model && !pick.effort && !pick.fast && (!runtime || runtime.id === source.runtimeId)
    try {
      await setThreadModel(threadId, actor.userId, inherits ? currentPick(source) : pick, {
        actorId: actor.userId,
        agentSessionId: actor.sessionId,
        via: 'create_thread',
      })
    } catch (error) {
      if (inherits) logError('agent.thread.parent_model_failed', error, { session_id: threadId })
      else {
        // Keep a prepared Project Task repairable; legacy unused Tasks retain their old behavior.
        if (!project) await setConversationArchived(threadId, true)
        throw error
      }
    }
    if (delegation)
      await agentConversations().updateOne(filter, { $set: { 'delegation.ready': true } })
    const { noteDelegation } = await import('./delegation-note')
    await noteDelegation(
      actor,
      originChannelIds,
      { sessionId: threadId, title, agentRuntime: runtime?.provider ?? source.agentRuntime },
      'create_thread',
    )
    return { threadId, messageId }
  } finally {
    release?.()
  }
}
