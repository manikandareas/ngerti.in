import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { agentConversations, agentMessages } from '../db/shared'
import { activeRunForSession } from '../run-admission'
import { listPendingUserMessages } from '../pending-queue'
import { acquireCheckoutLease } from './checkout-leases'
import { assertSharedCheckoutIdle } from './checkout-mutation'
import { projectRuns } from './project-runs'
import { selectCheckoutRepository } from './repositories'
import { sameCheckout } from './restores'
import { buildRewind, verifyRewind } from './rewind-checkpoint'
import { requireTaskCheckout } from './task-binding'
import { assertTaskIdle } from './task-idle'
import { assertNoProjectTerminals } from './terminal-activity'
import { requireProjectWorkspace } from './workspaces'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'
import type { RewindCheckpoint } from './rewind-checkpoint'

export const historyPreviewInput = z.discriminatedUnion('mode', [
  z
    .object({ mode: z.enum(['conversation', 'files']), messageId: z.string().min(1).max(200) })
    .strict(),
  z.object({ mode: z.enum(['fresh', 'restart']) }).strict(),
])
export const historyApplyInput = z.object({ operationId: z.string().uuid() }).strict()
type Mode = z.infer<typeof historyPreviewInput>['mode']
export type Operation = ProjectScope & {
  _id: string
  sessionId: string
  mode: Mode
  state: 'preview' | 'applying' | 'compensating' | 'recovery' | 'complete' | 'cancelled'
  checkout: TaskCheckout
  messageCount: number
  lastId?: string
  priorId?: string
  from: number
  turns: number
  checkpoints: RewindCheckpoint[]
  createdAt: Date
  changedAt?: Date
}
export const history = () => db().collection<Operation>('agent_project_history')

export async function rewindFinished(
  scope: ProjectScope,
  operationId: string,
  checkout: TaskCheckout,
) {
  const row = await history().findOne(
    {
      ...scope,
      _id: operationId,
      sessionId: checkout.sessionId,
      mode: 'files',
      state: { $in: ['complete', 'cancelled'] },
    },
    { projection: { checkout: 1 } },
  )

  return !!row && sameCheckout(row.checkout, checkout)
}
export const owner = (scope: ProjectScope, sessionId: string) => ({
  teamId: scope.teamId,
  userId: scope.ownerId,
  sessionId,
})
export const changed = () =>
  new AppError(
    409,
    'project_history_changed',
    'The task changed. Preview the new history before continuing.',
  )
export const incomplete = () =>
  new AppError(
    409,
    'project_history_recovery',
    'Some changes are unconfirmed. Sending is blocked until the rewind is reconciled.',
  )
export const result = (row: Operation) => ({
  operationId: row._id,
  mode: row.mode,
  turns: row.turns,
  state: row.state,
  createdAt: row.createdAt,
  repositories: row.checkpoints.map((item) => ({
    repository: item.checkout.selectedRepository,
    files: item.files,
    stagingChanges: item.stagingChanges,
  })),
})

async function busyChildren(scope: ProjectScope, sessionId: string) {
  const children = await agentConversations()
    .find(
      {
        teamId: scope.teamId,
        userId: scope.ownerId,
        $or: [
          { parentSessionId: sessionId },
          { 'projectFork.sourceSessionId': sessionId, 'projectFork.kind': 'side-chat' },
        ],
      },
      { projection: { sessionId: 1, taskReport: 1, workspace: 1, inputRequests: 1 } },
    )
    .limit(101)
    .toArray()
  let pending = 0

  for (const child of children)
    if (
      child.inputRequests?.some((request) => request.status === 'open') ||
      child.workspace?.state === 'preparing' ||
      ['working', 'waiting'].includes(child.taskReport?.status ?? '') ||
      (await activeRunForSession(scope.ownerId, child.sessionId)) ||
      (await listPendingUserMessages(scope.ownerId, child.sessionId)).length
    )
      pending++

  return pending
}
export async function assertIdle(task: AgentConversation, scope: ProjectScope) {
  await assertTaskIdle(task)
  if (
    task.inputRequests?.some((request) => request.status === 'open') ||
    (await activeRunForSession(task.userId, task.sessionId))
  )
    throw new AppError(409, 'task_busy', 'Finish the current turn and outstanding requests first.')
  const pending = await busyChildren(scope, task.sessionId)

  if (pending)
    throw new AppError(409, 'project_children_busy', 'Finish the pending child tasks first.', {
      pending,
    })
}
export async function assertIsolated(scope: ProjectScope, checkout: TaskCheckout) {
  const workspace =
    checkout.projectId &&
    checkout.workspaceId &&
    (await requireProjectWorkspace(scope, checkout.projectId, checkout.workspaceId))

  if (
    !workspace ||
    workspace.retention ||
    !workspace.managed ||
    workspace.selection.mode !== 'worktree' ||
    workspace.path !== checkout.path
  )
    throw new AppError(
      409,
      'project_restore_isolation_required',
      'File rewind requires a managed, isolated worktree.',
    )
  await assertSharedCheckoutIdle(checkout, true)
  await assertNoProjectTerminals(checkout)
}

export async function projectHistory(scope: ProjectScope, sessionId: string) {
  const task = await agentConversations().findOne(owner(scope, sessionId))

  if (!task?.workspace?.projectId)
    throw new AppError(404, 'project_task_missing', 'Project task unavailable.')
  const pending = task.projectRecoveryId
    ? await history().findOne({ _id: task.projectRecoveryId, ...scope, sessionId })
    : null
  const recent = await history()
    .find({ ...scope, sessionId, state: { $in: ['complete', 'cancelled'] } })
    .sort({ changedAt: -1 })
    .limit(12)
    .toArray()

  return {
    pending: pending ? result(pending) : null,
    recent: recent.map((row) => ({ ...result(row), changedAt: row.changedAt })),
  }
}

export async function previewHistory(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof historyPreviewInput>,
) {
  const { task, checkout } = await requireTaskCheckout(scope, sessionId)

  if (
    !checkout.projectId ||
    task.kind === 'channel' ||
    task.avatar ||
    !task.runtimeId ||
    task.archivedAt
  )
    throw changed()
  if (task.projectRecoveryId) throw incomplete()
  await assertIdle(task, scope)
  const filter = { sessionId, userId: scope.ownerId }
  const last = await agentMessages().findOne(filter, {
    sort: { index: -1 },
    projection: { messageId: 1, index: 1 },
  })
  let from = input.mode === 'restart' ? (last?.index ?? -1) + 1 : 0

  if ('messageId' in input) {
    const cut = await agentMessages().findOne({
      ...filter,
      messageId: input.messageId,
      excludedFromContext: { $ne: true },
      role: 'user',
    })

    if (
      !cut ||
      cut.turnKind === 'plan-approval' ||
      (cut.metadata?.sender && cut.metadata.sender.id !== scope.ownerId)
    )
      throw new AppError(
        409,
        'project_history_message',
        'Choose one of your current messages to rewind.',
      )
    from = cut.index
  }
  const affected = {
    ...filter,
    excludedFromContext: { $ne: true },
    index: { $gte: from },
    role: 'user' as const,
  }
  const turns = await agentMessages().countDocuments(affected)
  const row: Operation = {
    _id: randomUUID(),
    ...scope,
    sessionId,
    mode: input.mode,
    state: 'preview',
    checkout,
    messageCount: task.messageCount,
    ...(last ? { lastId: last.messageId } : {}),
    ...(task.projectHistory ? { priorId: task.projectHistory.operationId } : {}),
    from,
    turns,
    checkpoints: [],
    createdAt: new Date(),
  }

  if (input.mode === 'files') {
    if (!turns || turns > 50)
      throw new AppError(
        409,
        'project_history_limit',
        'Choose up to 50 consecutive turns for file rewind.',
      )
    const messages = await agentMessages()
      .find(affected, { projection: { messageId: 1 } })
      .sort({ index: -1 })
      .toArray()
    const ids = messages.map((message) => message.messageId)
    const runs = await projectRuns()
      .find({ ...scope, sessionId, promptMessageId: { $in: ids } })
      .sort({ createdAt: -1 })
      .toArray()

    if (runs.length !== turns || new Set(runs.map((run) => run.promptMessageId)).size !== turns)
      throw new AppError(
        409,
        'project_checkpoint_unavailable',
        'Each affected turn needs a complete, unambiguous checkpoint.',
      )
    await assertIsolated(scope, checkout)
    const lease = await acquireCheckoutLease(scope, checkout, 'mutation', row._id)

    try {
      await assertIsolated(scope, checkout)
      const repositories = checkout.repositories?.length
        ? checkout.repositories.map((repo) => selectCheckoutRepository(checkout, repo.relativePath))
        : [checkout]

      for (const repo of repositories) {
        await lease.assertHeld()
        const point = await buildRewind(scope, repo, runs)

        await verifyRewind(scope, point, 'before')
        row.checkpoints.push(point)
      }
    } finally {
      await lease.release()
    }
  }
  await history().insertOne(row)

  return result(row)
}
