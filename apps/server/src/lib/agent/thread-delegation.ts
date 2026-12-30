import { createHash, randomUUID } from 'node:crypto'

import { logError } from '@/lib/observability'

import { delegatedProjectBinding, prepareDelegatedWorkspace } from './projects/delegation-workspace'
import { workOrigin } from './work-links'
import { requireProject } from './projects/store'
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
    acknowledgement?: string
    runtimeId?: string
    requestId?: string
    projectId?: string
    reviewCriteria?: string[]
    workspaceMode?: 'inherit' | 'isolated'
  },
) {
  const { assertThreadRuntime, currentPick, setThreadModel } = await import('./thread-runtime')
  const runtime = await assertThreadRuntime(actor, pick.runtimeId)
  const runtimeId = runtime?.id ?? source.runtimeId
  const scope = { ownerId: actor.userId, teamId: actor.teamId }
  const project = Boolean(source.workspace?.projectId || pick.workspaceMode || pick.projectId)

  if (
    source.workspace?.projectId &&
    pick.projectId &&
    source.workspace.projectId !== pick.projectId
  )
    throw new Error(
      'This parent already uses a different Project. Choose the correct parent or start from its Bot.',
    )
  const selected = pick.projectId ?? source.workspace?.projectId

  if (project && !selected)
    throw new Error('Choose a registered Project before starting Code work.')
  if (selected) {
    const row = await requireProject(scope, selected)

    if (row.archivedAt || row.unregisteredAt)
      throw new Error('Restore this Project before delegating work.')
  }
  const chat = Boolean(
    source.avatar && (source.claudeCodePreviewContext?.activeChannelId || actor.activeChannelId),
  )
  // A group may only delegate if the parent's existing grants cover its audience.
  const origin =
    project || chat ? await workOrigin(actor, source, chat ? source : undefined, true) : undefined
  const flow = chat && !project
  const inherits =
    !pick.model && !pick.effort && !pick.fast && (!runtime || runtime.id === source.runtimeId)
  const inheritedPick = flow && inherits ? currentPick(source) : undefined

  if (pick.reviewCriteria?.length && !project)
    throw new Error('Choose a registered Project for a Code review.')
  if (origin && !pick.requestId)
    throw new Error('Supply a stable requestId for this Task. Reuse it on retry.')
  const threadId = pick.requestId ? delegationThreadId(actor, pick.requestId) : randomUUID()
  const messageId = pick.requestId ? `delegation-${threadId}` : randomUUID()
  const delegation = pick.requestId
    ? {
        requestId: pick.requestId,
        promptHash: createHash('sha256').update(prompt).digest('hex'),
        ...(origin
          ? {
              workspaceKey: createHash('sha256')
                .update(
                  JSON.stringify([
                    flow ? 'flow' : (pick.workspaceMode ?? 'inherit'),
                    ...(flow ? [title] : []),
                    ...(chat && pick.acknowledgement ? [{ acknowledgement: pick.acknowledgement }] : []),
                    ...(pick.projectId ? [pick.projectId] : []),
                    ...(pick.reviewCriteria ? [pick.reviewCriteria] : []),
                    pick.runtimeId ?? null,
                    pick.model ?? null,
                    pick.effort ?? null,
                    pick.fast ?? null,
                  ]),
                )
                .digest('hex'),
              pendingPrompt: prompt,
              originId: origin.originId,
              originMessageId: origin.originMessageId,
              ...(chat && pick.acknowledgement ? { acknowledgement: pick.acknowledgement } : {}),
              ...(flow ? { flow: true as const, inherited: inherits } : {}),
              ...(pick.reviewCriteria?.length ? { reviewCriteria: pick.reviewCriteria } : {}),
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
      (task.delegation?.originId && task.delegation.originId !== origin?.originId) ||
      (flow && task.delegation?.originMessageId !== origin?.originMessageId) ||
      task.delegation?.requestId !== delegation?.requestId ||
      task.delegation?.promptHash !== delegation?.promptHash ||
      (task.delegation?.workspaceKey ?? null) !== (delegation?.workspaceKey ?? null)
    )
      throw new Error(
        'This requestId already identifies different or archived work. Read the existing Task before delegating again.',
      )
    if (task.delegation?.cancelledAt)
      throw new Error(
        'This Task was stopped before delivery. Use a new requestId only for newly requested work.',
      )

    return task
  }

  if (existing && delegation) {
    if (verify(existing).delegation?.ready) return { threadId, messageId }
    if (!flow && (!project || !existing.workspace?.projectId))
      throw new Error(
        'This Task is still preparing or its preparation was interrupted. Inspect the existing Task before retrying; do not create duplicate work.',
      )
  }
  const { getActiveAgentRunForSession, readRunChannels } = await import('./run-store')
  const active = origin ? null : await getActiveAgentRunForSession(actor.userId, actor.sessionId)
  const originChannelIds = origin
    ? origin.originId === actor.sessionId
      ? []
      : [origin.originId]
    : active
      ? await readRunChannels(actor.userId, active.streamId)
      : []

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
        pick.projectId && !source.workspace?.projectId
          ? {
              mode: 'project',
              projectId: pick.projectId,
              selection: { mode: pick.workspaceMode === 'isolated' ? 'worktree' : 'root' },
            }
          : pick.workspaceMode
            ? { mode: pick.workspaceMode }
            : undefined,
      )
      const { isNew } = await upsertConversationShell({
        ...filter,
        title,
        firstMessage: chat ? title : prompt,
        initialSessionConfig: inheritedPick,
        locale: actor.locale,
        source: 'agent.thread',
        agentRuntime: runtime?.provider ?? source.agentRuntime,
        runtimeId,
        runtimeLabel: runtime?.label ?? source.runtimeLabel,
        parentSessionId: actor.sessionId,
        delegation,
        originChannelIds,
        parentGrants: chat ? { generalAccess: 'none' } : source,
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
    // Inherited Flow picks are applied on first use, without a model-catalog round trip.
    try {
      if (!inheritedPick)
        await setThreadModel(threadId, actor.userId, inherits ? currentPick(source) : pick, {
          actorId: actor.userId,
          agentSessionId: actor.sessionId,
          via: 'create_thread',
        })
    } catch (error) {
      if (project) throw error
      if (inherits) logError('agent.thread.parent_model_failed', error, { session_id: threadId })
      else {
        // Keep a prepared Project Task repairable; legacy unused Tasks retain their old behavior.
        await setConversationArchived(threadId, true)
        throw error
      }
    }
    if (delegation)
      await agentConversations().updateOne(filter, { $set: { 'delegation.ready': true } })
    const { noteDelegation } = await import('./delegation-note')

    if (!origin)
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
