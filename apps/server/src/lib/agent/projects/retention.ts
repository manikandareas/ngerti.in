import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { agentConversations } from '../db/shared'
import { claimAgentRunForSession, activeRunForSession } from '../run-admission'
import { runtimeMatchesProjectComputer } from './computer'
import { assertTaskIdle, assertNativeTaskIdle } from './task-idle'
import { assertSharedCheckoutIdle } from './checkout-mutation'
import { acquireCheckoutLease } from './checkout-leases'
import { assertNoProjectTerminals } from './terminal-store'
import { requireProject } from './store'
import { projectWorkspaces, requireProjectWorkspace } from './workspace-store'
import { runProjectCommand } from './host'
import { operationStatus, runProjectOperation } from './operations'
import { retentionCommand } from './retention-command'
import type { RetainedRepository } from './retention-command'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'
import type { AgentConversation } from '../db/shared'

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export const retentionInput = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('exclude'),
      workspaceId: z.string().min(1).max(320),
      expectedRevision: z.number().int().nonnegative(),
      excluded: z.boolean(),
    })
    .strict(),
  z.object({ action: z.literal('remove'), preview: z.string().regex(/^[0-9a-f]{64}$/) }).strict(),
  z.object({ action: z.literal('recreate') }).strict(),
  z.object({ action: z.literal('reconcile') }).strict(),
])
const repoSchema = z.object({
  relativePath: z.string(),
  path: z.string(),
  sourcePath: z.string(),
  commonDir: z.string(),
  branch: z.string(),
  commit: z.string().regex(/^[0-9a-f]{40,64}$/),
})

async function context(scope: ProjectScope, sessionId: string) {
  const task = await agentConversations().findOne({
    sessionId,
    userId: scope.ownerId,
    teamId: scope.teamId,
  })
  const binding = task?.workspace

  if (!task || !binding?.projectId || !binding.workspaceId || !binding.computer || !task.runtimeId)
    throw new AppError(404, 'project_workspace_missing', 'This task has no project workspace.')
  const workspace = await requireProjectWorkspace(scope, binding.projectId, binding.workspaceId)
  const project = await requireProject(scope, binding.projectId)

  if (
    !workspace.managed ||
    workspace.selection.mode !== 'worktree' ||
    workspace.state !== 'ready' ||
    !workspace.path ||
    !workspace.projectRootPath ||
    workspace.path !== binding.path ||
    workspace.path === project.rootPath ||
    !runtimeMatchesProjectComputer(task.runtimeId, binding.computer) ||
    workspace.projectRootPath !== project.rootPath ||
    workspace.computer.deviceId !== binding.computer.deviceId ||
    workspace.computer.ownerId !== binding.computer.ownerId ||
    project.computer.deviceId !== binding.computer.deviceId ||
    project.computer.ownerId !== binding.computer.ownerId
  )
    throw new AppError(
      409,
      'project_retention_unsupported',
      'Only a managed, registered worktree can be retained.',
    )
  const checkout: TaskCheckout = {
    path: workspace.path,
    repositoryRoot: workspace.repositoryRoot ?? null,
    computer: workspace.computer,
    workspaceId: workspace._id,
    projectId: project._id,
    runtimeId: task.runtimeId,
    sessionId,
  }
  const repos = workspace.repositories ?? [
    {
      relativePath: '',
      path: workspace.path,
      sourcePath: project.rootPath,
    },
  ]

  return {
    task,
    workspace,
    checkout,
    project,
    repos,
    input: {
      root: workspace.path,
      projectRoot: project.rootPath,
      projectId: project._id,
      workspaceId: workspace._id,
    },
  }
}

async function assertEligibleTask(
  task: AgentConversation,
  checkout: TaskCheckout,
  removing: boolean,
) {
  if (
    task.avatar ||
    task.kind === 'channel' ||
    task.workspacePreparation ||
    (task.runtimeOperation && task.runtimeOperation.expiresAt > new Date())
  )
    throw new AppError(
      409,
      'project_retention_busy',
      'This task cannot change its retained workspace now.',
    )
  if (removing) {
    if (
      (!task.archivedAt && !task.projectOrganization?.settledAt) ||
      (!!task.projectOrganization?.settledAt &&
        Date.now() - task.projectOrganization.settledAt.getTime() < 10_000) ||
      ['pending', 'failed'].includes(task.projectOrganization?.settlementStatus ?? '')
    )
      throw new AppError(
        409,
        'project_retention_active',
        'Settle or archive the task and finish its settlement actions first.',
      )
    await assertTaskIdle(task)
  } else await assertNativeTaskIdle(task)
  if (await activeRunForSession(task.userId, task.sessionId))
    throw new AppError(409, 'project_retention_busy', 'The task is still running.')
  await assertSharedCheckoutIdle(checkout, removing)
  await assertNoProjectTerminals(checkout)
}

async function inspect(scope: ProjectScope, ctx: Awaited<ReturnType<typeof context>>) {
  const result = await runProjectCommand(
    scope,
    ctx.checkout.computer,
    retentionCommand({ ...ctx.input, mode: 'preview', repos: ctx.repos }),
  )

  if (result.exitCode)
    throw new AppError(
      409,
      'project_retention_unavailable',
      'The computer could not inspect this workspace.',
    )
  let parsed: unknown

  try {
    parsed = JSON.parse(result.stdout)
  } catch {
    throw new AppError(
      502,
      'project_retention_unavailable',
      'The computer returned an invalid workspace preview.',
    )
  }
  const response = z
    .discriminatedUnion('eligible', [
      z.object({ eligible: z.literal(true), repositories: z.array(repoSchema).min(1).max(8) }),
      z.object({ eligible: z.literal(false), reason: z.string() }),
    ])
    .safeParse(parsed)

  if (!response.success)
    throw new AppError(
      502,
      'project_retention_unavailable',
      'The computer returned an invalid workspace preview.',
    )

  return response.data
}

/** Lightweight state lookup, including historical repository identities while offline. */
export async function workspaceRetention(scope: ProjectScope, sessionId: string) {
  try {
    const { workspace, task, project } = await context(scope, sessionId)

    return {
      managed: true,
      workspaceId: workspace._id,
      cleanupExcluded: !!workspace.cleanupExcluded,
      cleanupRevision: workspace.cleanupRevision ?? 0,
      cleanupDays: project.settings.cleanupDays ?? null,
      state: workspace.retention?.state ?? 'ready',
      repositories: workspace.retention?.repositories ?? [],
      canPreview: Boolean(task.archivedAt || task.projectOrganization?.settledAt),
    }
  } catch (e) {
    if (
      e instanceof AppError &&
      ['project_retention_unsupported', 'project_workspace_missing'].includes(e.code)
    )
      return { managed: false, state: 'ready' as const, repositories: [], canPreview: false }
    throw e
  }
}

export async function previewWorkspaceRetention(scope: ProjectScope, sessionId: string) {
  const ctx = await context(scope, sessionId)

  if (ctx.workspace.retention)
    throw new AppError(
      409,
      'project_workspace_retained',
      'This workspace already has a retention operation.',
    )
  await assertEligibleTask(ctx.task, ctx.checkout, true)
  const result = await inspect(scope, ctx)

  return result.eligible
    ? { ...result, preview: hash([ctx.workspace._id, result.repositories]) }
    : result
}

export async function changeWorkspaceRetention(
  scope: ProjectScope,
  sessionId: string,
  request: z.infer<typeof retentionInput>,
  automatic = false,
) {
  const original = await context(scope, sessionId)

  if (request.action === 'exclude') {
    const { workspace } = original

    if (workspace._id !== request.workspaceId || workspace.retention || automatic)
      throw new AppError(
        409,
        'project_retention_conflict',
        'Refresh this worktree before changing cleanup settings.',
      )
    const changed = await projectWorkspaces().updateOne(
      {
        _id: workspace._id,
        ...scope,
        projectId: workspace.projectId,
        retention: { $exists: false },
        cleanupRevision:
          request.expectedRevision === 0 ? { $exists: false } : request.expectedRevision,
      },
      {
        $set: { cleanupExcluded: request.excluded, updatedAt: new Date() },
        $inc: { cleanupRevision: 1 },
      },
    )

    if (!changed.modifiedCount)
      throw new AppError(
        409,
        'project_retention_conflict',
        'Cleanup settings changed. Refresh this worktree.',
      )

    return { state: 'ready' as const }
  }
  const release = await claimAgentRunForSession(scope.ownerId, sessionId, true)

  if (!release)
    throw new AppError(409, 'project_retention_busy', 'Wait for the current task operation.')
  try {
    const ctx = await context(scope, sessionId)
    const prior = ctx.workspace.retention
    const reconcile = request.action === 'reconcile'
    const removing = reconcile ? prior?.state === 'removing' : request.action === 'remove'
    const inProgress = prior?.state === 'removing' || prior?.state === 'recreating'

    if (
      (reconcile && !inProgress) ||
      (!reconcile && inProgress) ||
      (request.action === 'remove' && prior) ||
      (request.action === 'recreate' && !prior)
    )
      throw new AppError(
        409,
        'project_retention_conflict',
        'Refresh the workspace retention state.',
      )
    if (original.workspace._id !== ctx.workspace._id)
      throw new AppError(409, 'project_retention_conflict', 'The workspace binding changed.')
    const operationId = reconcile ? prior!.operationId : randomUUID()
    const lease = await acquireCheckoutLease(scope, ctx.checkout, 'mutation', operationId)
    const filter = { _id: ctx.workspace._id, ...scope, projectId: ctx.workspace.projectId }
    let dispatched = false
    let confirmed = false
    let persisted = false

    try {
      let repositories: RetainedRepository[]

      if (reconcile) repositories = prior!.repositories
      else {
        await assertEligibleTask(ctx.task, ctx.checkout, removing)
        if (
          automatic &&
          (ctx.workspace.cleanupExcluded ||
            ctx.project.unregisteredAt ||
            !eligibleForAutomaticCleanup(ctx.task, ctx.project.settings.cleanupDays, new Date()))
        )
          throw new AppError(
            409,
            'project_retention_active',
            'Automatic cleanup is no longer enabled or due.',
          )
        if (removing) {
          const preview = await inspect(scope, ctx)

          if (!preview.eligible) throw new AppError(409, 'project_retention_unsafe', preview.reason)
          if (
            request.action !== 'remove' ||
            request.preview !== hash([ctx.workspace._id, preview.repositories])
          )
            throw new AppError(
              409,
              'project_retention_conflict',
              'The workspace changed. Preview cleanup again.',
            )
          repositories = preview.repositories
        } else repositories = prior!.repositories
        const latest = await context(scope, sessionId)

        if (latest.workspace._id !== ctx.workspace._id)
          throw new AppError(409, 'project_retention_conflict', 'The workspace binding changed.')
        await assertEligibleTask(latest.task, ctx.checkout, removing)
        if (
          automatic &&
          (latest.workspace.cleanupExcluded ||
            latest.project.unregisteredAt ||
            !eligibleForAutomaticCleanup(
              latest.task,
              latest.project.settings.cleanupDays,
              new Date(),
            ))
        )
          throw new AppError(
            409,
            'project_retention_active',
            'Automatic cleanup is no longer enabled or due.',
          )
        await lease.assertHeld()
        const claim = await projectWorkspaces().updateOne(
          {
            ...filter,
            ...(automatic ? { cleanupExcluded: { $ne: true as const } } : {}),
            ...(prior
              ? { 'retention.operationId': prior.operationId }
              : { retention: { $exists: false } }),
          },
          {
            $set: {
              retention: { state: removing ? 'removing' : 'recreating', operationId, repositories },
              updatedAt: new Date(),
            },
          },
        )

        if (!claim.modifiedCount)
          throw new AppError(409, 'project_retention_conflict', 'The workspace retention changed.')
        persisted = true
      }
      // On recovery, the receipt can only be read; a missing operation record is
      // an interrupted pre-dispatch claim, not permission to repeat the command.
      if (reconcile) {
        const operation = await operationStatus(scope, operationId).catch((e: unknown) => {
          if (e instanceof AppError && e.code === 'project_operation_missing') return null
          throw e
        })

        if (!operation || operation.status === 'pending') {
          await projectWorkspaces().updateOne(
            { ...filter, 'retention.operationId': operationId },
            { $set: { 'retention.state': 'partial' } },
          )
          confirmed = true

          return { state: 'partial' as const }
        }
      }
      await lease.assertHeld()
      dispatched = true
      const mode = removing ? 'remove' : 'recreate'

      await runProjectOperation(
        scope,
        ctx.checkout.computer,
        operationId,
        'workspace_retention',
        JSON.stringify([ctx.input, mode, repositories]),
        retentionCommand({ ...ctx.input, mode, repos: repositories }),
      )
      const updated = await projectWorkspaces().updateOne(
        { ...filter, 'retention.operationId': operationId },
        removing
          ? { $set: { 'retention.state': 'removed', updatedAt: new Date() } }
          : { $unset: { retention: '' }, $set: { updatedAt: new Date() } },
      )

      if (!updated.modifiedCount)
        throw new AppError(
          409,
          'project_retention_conflict',
          'The workspace receipt needs reconciliation.',
        )
      confirmed = true

      return { state: removing ? ('removed' as const) : ('ready' as const) }
    } catch (error) {
      if (error instanceof AppError && error.code === 'project_operation_failed') {
        await projectWorkspaces().updateOne(
          { ...filter, 'retention.operationId': operationId },
          { $set: { 'retention.state': 'partial', updatedAt: new Date() } },
        )
        confirmed = true
      }
      throw error
    } finally {
      if (confirmed || (!dispatched && !persisted && !reconcile)) await lease.release()
      else await lease.unknown()
    }
  } finally {
    release()
  }
}

function eligibleForAutomaticCleanup(
  task: AgentConversation,
  days: number | null | undefined,
  now: Date,
) {
  if (!days || !task.projectOrganization?.settledAt || !task.lastActiveAt) return false
  const cutoff = now.getTime() - days * 86_400_000

  return (
    task.projectOrganization.settledAt.getTime() < cutoff && task.lastActiveAt.getTime() < cutoff
  )
}

/** Existing hourly sweep; opt-in settled tasks only, bounded per pass. */
export async function cleanupRetainedWorkspaces(now = new Date()) {
  const candidates = await agentConversations()
    .aggregate<AgentConversation>([
      {
        $match: {
          'workspace.workspaceId': { $exists: true },
          'projectOrganization.settledAt': { $lt: new Date(now.getTime() - 86_400_000) },
          lastActiveAt: { $lt: new Date(now.getTime() - 86_400_000) },
          avatar: { $exists: false },
        },
      },
      {
        $lookup: {
          from: 'agent_projects',
          localField: 'workspace.projectId',
          foreignField: '_id',
          as: 'retentionProject',
        },
      },
      { $unwind: '$retentionProject' },
      {
        $match: {
          'retentionProject.settings.cleanupDays': { $gt: 0 },
          'retentionProject.unregisteredAt': null,
          $expr: {
            $and: [
              { $eq: ['$teamId', '$retentionProject.teamId'] },
              { $eq: ['$userId', '$retentionProject.ownerId'] },
              {
                $lt: [
                  '$projectOrganization.settledAt',
                  {
                    $subtract: [
                      now,
                      { $multiply: ['$retentionProject.settings.cleanupDays', 86_400_000] },
                    ],
                  },
                ],
              },
              {
                $lt: [
                  '$lastActiveAt',
                  {
                    $subtract: [
                      now,
                      { $multiply: ['$retentionProject.settings.cleanupDays', 86_400_000] },
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
      {
        $lookup: {
          from: 'agent_project_workspaces',
          localField: 'workspace.workspaceId',
          foreignField: '_id',
          as: 'retentionWorkspace',
        },
      },
      { $unwind: '$retentionWorkspace' },
      {
        $match: {
          'retentionWorkspace.cleanupExcluded': { $ne: true },
          'retentionWorkspace.managed': true,
          'retentionWorkspace.state': 'ready',
          'retentionWorkspace.retention': { $exists: false },
          $expr: {
            $and: [
              { $eq: ['$teamId', '$retentionWorkspace.teamId'] },
              { $eq: ['$userId', '$retentionWorkspace.ownerId'] },
              { $eq: ['$workspace.projectId', '$retentionWorkspace.projectId'] },
            ],
          },
        },
      },
      { $sort: { 'retentionWorkspace.retentionCheckedAt': 1, 'projectOrganization.settledAt': 1 } },
      { $limit: 50 },
      { $unset: ['retentionWorkspace', 'retentionProject'] },
    ])
    .toArray()

  for (const task of candidates) {
    if (!task.teamId) continue
    const scope = { teamId: task.teamId, ownerId: task.userId }

    try {
      const ctx = await context(scope, task.sessionId)

      if (
        ctx.workspace.retention ||
        ctx.workspace.cleanupExcluded ||
        ctx.project.unregisteredAt ||
        !eligibleForAutomaticCleanup(task, ctx.project.settings.cleanupDays, now)
      )
        continue
      await projectWorkspaces().updateOne(
        { _id: ctx.workspace._id, ...scope },
        { $set: { retentionCheckedAt: now } },
      )
      const preview = await previewWorkspaceRetention(scope, task.sessionId)

      if (preview.eligible)
        await changeWorkspaceRetention(
          scope,
          task.sessionId,
          { action: 'remove', preview: preview.preview! },
          true,
        )
    } catch (error) {
      if (!(error instanceof AppError)) logError('agent.project_retention.failed', error)
    }
  }
}
