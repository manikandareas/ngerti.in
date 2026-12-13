import { createHash } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import {
  agentConversations,
  agentMessages,
  appendTranscriptMessages,
  recordMessageEditedInFork,
  upsertConversationShell,
} from '../db'
import { visibleDelivery } from '../message-metadata'
import { resolveProjectBinding } from './binding'
import { workspaceSelection } from './contracts'
import { worktreeFromCheckout } from './delegation-workspace'
import { beginProjectPreparation } from './preparation'
import { prepareProjectTask, requireTaskCheckout } from './task-binding'
import { retryFailedSetup } from './workspaces'
import { requireProject } from './store'
import type { ProjectScope } from './host'
import type { AgentConversation, AgentMessage } from '../db/shared'

export const projectForkInput = z
  .object({
    forkSessionId: z.string().uuid(),
    kind: z.enum(['fork', 'side-chat']),
    selection: z.union([z.object({ mode: z.literal('same') }).strict(), workspaceSelection]),
    selectionOnly: z.boolean().optional(),
    beforeMessageId: z.string().min(1).max(200).optional(),
    retrySetup: z.boolean().optional(),
  })
  .strict()

// Copy only visible text, not native tools, transfers, approvals, credentials or
// private reasoning. The full transcript stays accessible from the source link.
export async function portableForkMessages(
  rows: Iterable<AgentMessage> | AsyncIterable<AgentMessage>,
) {
  let budget = 512_000
  const messages: {
    id: string
    role: 'user' | 'assistant'
    parts: { type: 'text'; text: string }[]
  }[] = []
  let omitted = false
  let scanned = 0

  for await (const row of rows) {
    if (++scanned > 500) {
      omitted = true
      break
    }
    const parts = row.parts.flatMap((part) => {
      const value = part as { type?: unknown; text?: unknown } | null

      return value?.type === 'text' && typeof value.text === 'string' && value.text.trim()
        ? [
            {
              type: 'text' as const,
              text: row.role === 'user' ? visibleDelivery(row.metadata, value.text) : value.text,
            },
          ]
        : []
    })
    const size = parts.reduce((total, part) => total + part.text.length, 0)

    if (!size) continue
    if (size > budget) {
      omitted = true
      break
    }
    budget -= size
    messages.unshift({ id: row.messageId, role: row.role, parts })
  }

  return { messages, omitted }
}

export async function createProjectFork(
  scope: ProjectScope,
  sourceSessionId: string,
  input: z.infer<typeof projectForkInput>,
  routine?: { title: string; credentials?: NonNullable<AgentConversation['credentialAccess']> },
) {
  const source = await agentConversations().findOne({
    sessionId: sourceSessionId,
    userId: scope.ownerId,
    teamId: scope.teamId,
  })

  if (
    !source?.workspace?.projectId ||
    !source.runtimeId ||
    source.avatar ||
    source.kind === 'channel'
  )
    throw new AppError(404, 'project_fork_source_missing', 'Choose an owned Project Task to fork.')
  if (source.projectRecoveryId)
    throw new AppError(
      409,
      'project_history_recovery',
      'Resolve the unfinished rewind before forking this task.',
    )
  if (sourceSessionId === input.forkSessionId)
    throw new AppError(409, 'project_fork_conflict', 'Choose a new Task ID.')
  if (input.selectionOnly && !routine && (input.kind !== 'side-chat' || input.beforeMessageId))
    throw new AppError(
      400,
      'project_fork_selection',
      'Only a new side chat can start with a selection.',
    )
  const requestHash = createHash('sha256')
    .update(
      JSON.stringify([
        sourceSessionId,
        input.kind,
        input.selection,
        input.beforeMessageId,
        ...(input.selectionOnly ? [true] : []),
        ...(routine ? ['routine'] : []),
      ]),
    )
    .digest('hex')
  const filter = { sessionId: input.forkSessionId, userId: scope.ownerId, teamId: scope.teamId }
  let fork: AgentConversation | null = await agentConversations().findOne(filter)
  const sourceMessages = { sessionId: sourceSessionId, userId: scope.ownerId }

  if (!fork) {
    const { checkout } = await requireTaskCheckout(scope, sourceSessionId)
    const cut = input.beforeMessageId
      ? await agentMessages().findOne(
          { ...sourceMessages, messageId: input.beforeMessageId },
          { projection: { index: 1 } },
        )
      : await agentMessages().findOne(sourceMessages, {
          sort: { index: -1 },
          projection: { index: 1 },
        })

    if (input.beforeMessageId && !cut)
      throw new AppError(
        404,
        'project_fork_message_missing',
        'The source message is no longer available.',
      )
    const throughIndex =
      !input.selectionOnly && cut ? cut.index - (input.beforeMessageId ? 1 : 0) : -1
    let selection =
      input.selection.mode === 'same'
        ? { mode: 'existing' as const, path: checkout.path }
        : input.selection

    if (selection.mode === 'worktree')
      selection = await worktreeFromCheckout(scope, checkout, selection)
    const project = await requireProject(scope, source.workspace.projectId)

    if (project.archivedAt || project.unregisteredAt)
      throw new AppError(409, 'project_archived', 'Restore the project before creating a fork.')
    const { currentPick } = await import('../thread-runtime')
    const initialSessionConfig = currentPick(source)
    const { boundProviderConnectionId } = await import('../db/credential-source')
    const providerConnectionId = await boundProviderConnectionId(source)
    const workspace =
      input.selection.mode === 'same' && source.workspace.workspaceId
        ? { ...source.workspace }
        : await resolveProjectBinding(
            scope,
            source.workspace.projectId,
            source.runtimeId,
            input.forkSessionId,
            selection,
          )

    await upsertConversationShell({
      ...filter,
      ...(routine?.credentials ? { credentialAccess: routine.credentials } : {}),
      title:
        routine?.title ??
        `${input.kind === 'side-chat' ? 'Side chat' : 'Fork'}: ${source.title}`.slice(0, 200),
      firstMessage: '',
      source: 'app',
      agentRuntime: source.agentRuntime,
      runtimeId: source.runtimeId,
      runtimeLabel: source.runtimeLabel,
      ...(providerConnectionId ? { providerConnectionId } : {}),
      ...(Object.keys(initialSessionConfig).length ? { initialSessionConfig } : {}),
      workspace,
      projectFork: {
        sourceSessionId,
        kind: input.kind,
        context: 'portable',
        requestHash,
        throughIndex,
        state: 'copying',
      },
      // A side chat never reports to the source Bot or receives its credential grants.
      ...(!routine && input.kind === 'fork' && source.parentSessionId
        ? { parentSessionId: source.parentSessionId }
        : {}),
    })
    fork = await agentConversations().findOne(filter)
  }
  if (
    !fork?.projectFork ||
    fork.projectFork.requestHash !== requestHash ||
    !fork.workspace?.projectId
  )
    throw new AppError(
      409,
      'project_fork_conflict',
      'This Task ID already has a different purpose.',
    )
  if (fork.projectFork.state === 'copying') {
    const rows = agentMessages()
      .find({
        ...sourceMessages,
        excludedFromContext: { $ne: true },
        index: { $lte: fork.projectFork.throughIndex },
      })
      .sort({ index: -1 })
      .limit(501)
      .batchSize(10)
    const copied = await portableForkMessages(rows)

    // The application uses its existing portable history preamble on the first
    // prompt. A new native session is created, never an implicit native rewind.
    await appendTranscriptMessages({
      sessionId: fork.sessionId,
      userId: scope.ownerId,
      teamId: scope.teamId,
      title: fork.title,
      firstMessage:
        copied.messages
          .find((m) => m.role === 'user')
          ?.parts.map((p) => p.text)
          .join('\n') ?? '',
      messages: copied.messages,
      source: 'app',
      preserveTitle: true,
      agentRuntime: fork.agentRuntime,
      runtimeId: fork.runtimeId,
      runtimeLabel: fork.runtimeLabel,
    })
    await agentConversations().updateOne(
      { ...filter, 'projectFork.requestHash': requestHash, 'projectFork.state': 'copying' },
      {
        $set: {
          'projectFork.state': 'ready',
          'projectFork.omittedHistory': copied.omitted,
        },
      },
    )
  }
  if (!routine && input.kind !== 'side-chat')
    await recordMessageEditedInFork(
      sourceSessionId,
      scope.ownerId,
      input.forkSessionId,
      input.beforeMessageId ? 'message_edited' : 'conversation_forked',
    )
  fork = await agentConversations().findOne(filter)
  if (!fork?.workspace)
    throw new AppError(409, 'project_workspace_missing', 'The fork workspace is missing.')
  if (fork.workspace.state !== 'ready') {
    if (input.retrySetup) await retryFailedSetup(scope, fork.sessionId)
    const preparation = await beginProjectPreparation(
      scope,
      fork.sessionId,
      `fork:${fork.sessionId}`,
    )

    try {
      fork = await prepareProjectTask(scope, fork, preparation.assertContinue)
      await preparation.ready()
    } catch (error) {
      await preparation.failed(error)
    }
  }

  return {
    sessionId: input.forkSessionId,
    workspace: fork?.workspace,
    context: 'portable' as const,
  }
}
