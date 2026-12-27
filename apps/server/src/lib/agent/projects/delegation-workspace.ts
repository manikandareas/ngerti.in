import { hostCommand } from './native-command'
import { byCodeUnit } from '../sort-order'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { resolveProjectBinding } from './binding'
import { workspaceSelection, projectId } from './contracts'
import { assertProjectRuntime } from './computer'
import { quoteProjectArgument as quote, runProjectCommand } from './host'
import { beginProjectPreparation } from './preparation'
import { prepareProjectTask, requireTaskCheckout } from './task-binding'
import { retryFailedSetup } from './workspaces'
import { requireProject } from './store'
import type { WorkspaceSelection } from './contracts'
import type { ProjectScope } from './host'
import type { AgentConversation } from '../db/shared'
import type { TaskCheckout } from './task-binding'

export const delegatedWorkspaceMode = z.enum(['inherit', 'isolated'])
export const assignmentWorkspaceInput = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('inherit') }).strict(),
  z.object({ mode: z.literal('isolated') }).strict(),
  z.object({ mode: z.literal('project'), projectId, selection: workspaceSelection }).strict(),
])
export type AssignmentWorkspace = z.infer<typeof assignmentWorkspaceInput>

async function committedHead(scope: ProjectScope, checkout: TaskCheckout, path: string) {
  const result = await runProjectCommand(
    scope,
    checkout.computer,
    hostCommand(path, `git -C ${quote(path)} rev-parse --verify HEAD`, 'git', {
      args: ['rev-parse', '--verify', 'HEAD'],
    }),
  )
  const commit = result.stdout.trim()

  if (result.exitCode || !/^[a-f0-9]{40,64}$/.test(commit))
    throw new AppError(409, 'project_base_invalid', 'The source checkout has no committed base.')

  return commit
}

/** A new delegated checkout starts at actual committed HEAD, not the mutable
 * root's current branch or the parent's unsaved working tree. */
export async function worktreeFromCheckout(
  scope: ProjectScope,
  checkout: TaskCheckout,
  requested: Extract<WorkspaceSelection, { mode: 'worktree' }>,
) {
  if (checkout.repositories?.length) {
    const baseRefs = Object.fromEntries(
      await Promise.all(
        checkout.repositories.map(
          async (repo) =>
            [
              repo.relativePath,
              requested.baseRefs?.[repo.relativePath] ??
                (await committedHead(scope, checkout, repo.path)),
            ] as const,
        ),
      ),
    )

    return { ...requested, baseRefs: { ...baseRefs, ...requested.baseRefs } }
  }
  if (checkout.repositoryRoot !== checkout.path)
    throw new AppError(
      409,
      'project_worktree_unsupported',
      'Choose the shared workspace for a non-Git project.',
    )

  return {
    ...requested,
    baseRef: requested.baseRef ?? (await committedHead(scope, checkout, checkout.path)),
  }
}

export async function delegatedProjectBinding(
  scope: ProjectScope,
  source: AgentConversation,
  targetRuntimeId: string | undefined,
  taskId: string,
  request?: AssignmentWorkspace,
) {
  if (request?.mode === 'project') {
    if (!targetRuntimeId)
      throw new AppError(409, 'project_computer_required', 'Choose a computer agent.')

    return resolveProjectBinding(
      scope,
      request.projectId,
      targetRuntimeId,
      taskId,
      request.selection,
    )
  }
  if (!source.workspace?.projectId || !source.workspace.workspaceId) {
    if (request)
      throw new AppError(
        409,
        'project_workspace_missing',
        'The source Task has no registered project workspace.',
      )
    assertProjectRuntime(source.workspace, targetRuntimeId)

    return (
      source.workspace && {
        ...source.workspace,
        runtimeId: targetRuntimeId ?? source.workspace.runtimeId,
      }
    )
  }
  if (!targetRuntimeId)
    throw new AppError(409, 'project_computer_required', 'Choose a computer agent.')
  assertProjectRuntime(source.workspace, targetRuntimeId)
  const { checkout } = await requireTaskCheckout(scope, source.sessionId)
  const project = await requireProject(scope, source.workspace.projectId)

  if (project.archivedAt || project.unregisteredAt)
    throw new AppError(409, 'project_archived', 'Restore the project before delegating work.')
  if (!request || request.mode === 'inherit')
    return { ...source.workspace, runtimeId: targetRuntimeId }
  // Reconfiguration must not turn an isolated child into a different layout.
  const currentFolders = [...(project.settings.repositoryFolders ?? [])].sort(byCodeUnit)
  const sourceFolders = (checkout.repositories ?? [])
    .map((repo) => repo.relativePath)
    .sort(byCodeUnit)

  if (JSON.stringify(currentFolders) !== JSON.stringify(sourceFolders))
    throw new AppError(
      409,
      'project_workspace_changed',
      'The project layout changed. Choose an explicit destination workspace.',
    )

  return resolveProjectBinding(
    scope,
    project._id,
    targetRuntimeId,
    taskId,
    await worktreeFromCheckout(scope, checkout, { mode: 'worktree' }),
  )
}

export async function prepareDelegatedWorkspace(
  scope: ProjectScope,
  task: AgentConversation,
  streamId: string,
) {
  if (!task.workspace?.projectId || !task.workspace.workspaceId) return
  if (task.workspace.state === 'ready') {
    await requireTaskCheckout(scope, task.sessionId)

    return
  }
  if (task.workspace.state === 'failed') await retryFailedSetup(scope, task.sessionId)
  const preparation = await beginProjectPreparation(scope, task.sessionId, streamId)

  try {
    await prepareProjectTask(scope, task, preparation.assertContinue)
    await preparation.ready()
  } catch (error) {
    await preparation.failed(error)
  }
}
