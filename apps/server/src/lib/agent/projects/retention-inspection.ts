import { createHash } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { agentConversations } from '../db/shared'
import { activeRunForSession } from '../run-admission'
import { runtimeMatchesProjectComputer } from './computer'
import { assertTaskIdle, assertNativeTaskIdle } from './task-idle'
import { assertSharedCheckoutIdle } from './checkout-mutation'
import { assertNoProjectTerminals } from './terminal-store'
import { requireProject } from './store'
import { requireProjectWorkspace } from './workspace-store'
import { runProjectCommand } from './host'
import { retentionCommand } from './retention-command'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'
import type { AgentConversation } from '../db/shared'

export const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')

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

export async function context(scope: ProjectScope, sessionId: string) {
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

export async function assertEligibleTask(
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

export async function inspect(scope: ProjectScope, ctx: Awaited<ReturnType<typeof context>>) {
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

export function eligibleForAutomaticCleanup(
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
