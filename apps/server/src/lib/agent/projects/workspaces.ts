import { validProjectRoot } from './project-path'
import { hostCommand } from './native-command'
import { posix } from 'node:path'
import { AppError } from '@/lib/errors'
import { quoteProjectArgument as quote } from './host'
import { runProjectOperation } from './operations'
import { runSetupActions } from './action-command'
import { requireProject } from './store'
import { prepareMultiWorkspace } from './multi-workspace'
import type { WorkspaceRepository } from './repositories'
import { projectWorkspaces, requireProjectWorkspace } from './workspace-store'
import type { ProjectWorkspace } from './workspace-store'
import type { Project } from './store'
import type { ProjectScope } from './host'

import { scopeOf, command, inspectWorktree, validateRoot } from './workspace-options'

export { projectWorkspaces, requireProjectWorkspace } from './workspace-store'
export type { ProjectWorkspace } from './workspace-store'

async function prepareManagedWorktree(
  project: Project,
  repositoryRoot: string,
  workspace: ProjectWorkspace,
) {
  if (
    workspace.selection.mode === 'worktree' &&
    workspace.selection.baseRefs &&
    Object.keys(workspace.selection.baseRefs).length
  )
    throw new AppError(
      400,
      'project_base_invalid',
      'Choose a single base reference for this repository.',
    )
  const filter = { _id: workspace._id, ...scopeOf(project), projectId: project._id }
  const git = 'git -C ' + quote(repositoryRoot)

  if (!workspace.path || !workspace.branch || !workspace.baseCommit) {
    const baseRef =
      workspace.selection.mode === 'worktree' ? (workspace.selection.baseRef ?? 'HEAD') : 'HEAD'
    const branch = (project.settings.branchPrefix || 'ngertiin/') + workspace._id.slice(0, 24)
    const result = await command(
      project,
      hostCommand(
        repositoryRoot,
        `${git} check-ref-format --branch ${quote(branch)} >/dev/null && ${git} rev-parse --verify --end-of-options ${quote(baseRef + '^{commit}')} && (cd -- "$HOME" && pwd -P)`,
        'base',
        { branch, ref: baseRef, includeHome: true },
      ),
    )
    const [commit, home] = result.stdout.trimEnd().split('\n')

    if (result.exitCode || !/^[a-f0-9]{40,64}$/.test(commit ?? '') || !validProjectRoot(home))
      throw new AppError(
        409,
        'project_base_invalid',
        'Choose an existing Git base reference and a valid branch prefix.',
      )
    const path = posix.join(home, '.ngertiin/project-worktrees', project._id, workspace._id)

    await projectWorkspaces().updateOne(
      { ...filter, path: { $exists: false } },
      {
        $set: {
          path,
          branch,
          baseCommit: commit,
          repositoryRoot: path,
          updatedAt: new Date(),
        },
      },
    )
    workspace = await requireProjectWorkspace(scopeOf(project), project._id, workspace._id)
  }
  const { path, branch, baseCommit } = workspace

  if (!path || !branch || !baseCommit) throw new Error('Workspace checkout plan missing')
  const shell = `mkdir -p -- ${quote(posix.dirname(path))} && [ ! -e ${quote(path)} ] && [ ! -L ${quote(path)} ] && ${git} worktree add -b ${quote(branch)} -- ${quote(path)} ${quote(baseCommit)}`

  await runProjectOperation(
    scopeOf(project),
    project.computer,
    workspace._id,
    'worktree',
    JSON.stringify([repositoryRoot, path, branch, baseCommit]),
    hostCommand(repositoryRoot, shell, 'worktree', { destination: path, branch, baseCommit }),
  )

  return await inspectWorktree(project, repositoryRoot, path)
}

function sameRepositories(
  existing: WorkspaceRepository[] | undefined,
  next: WorkspaceRepository[] | undefined,
) {
  if (!next) return true
  if (!existing || existing.length !== next.length) return false
  for (let i = 0; i < next.length; i++) {
    const a = existing[i]!
    const b = next[i]!

    if (
      a.relativePath !== b.relativePath ||
      a.path !== b.path ||
      a.sourcePath !== b.sourcePath ||
      a.commonDir !== b.commonDir ||
      a.branch !== b.branch ||
      a.baseCommit !== b.baseCommit
    )
      return false
  }

  return true
}

export async function prepareProjectWorkspace(
  scope: ProjectScope,
  projectId: string,
  workspaceId: string,
  assertContinue?: () => Promise<void>,
  yieldIfPending = false,
) {
  const [project, workspace] = await Promise.all([
    requireProject(scope, projectId),
    requireProjectWorkspace(scope, projectId, workspaceId),
  ])

  if (workspace.retention)
    throw new AppError(
      409,
      'project_workspace_retained',
      'Recreate the retained workspace before continuing.',
    )
  const filter = { _id: workspaceId, ...scope, projectId, retention: { $exists: false } }

  try {
    await assertContinue?.()
    if (workspace.projectRootPath && workspace.projectRootPath !== project.rootPath)
      throw new AppError(
        409,
        'project_folder_changed',
        'The workspace was planned for a different project folder.',
      )
    const root = await validateRoot(project)

    await assertContinue?.()
    let checkout = root
    let repositories: WorkspaceRepository[] | undefined

    if (workspace.repositoryFolders?.length) {
      const layout = await prepareMultiWorkspace(project, workspace, assertContinue)

      checkout = { ...root, rootPath: layout.path, repositoryRoot: null }
      repositories = layout.repositories
    } else if (workspace.selection.mode !== 'root') {
      if (root.repositoryRoot !== root.rootPath)
        throw new AppError(
          409,
          'project_worktree_unsupported',
          'Open the Git repository root to use worktrees.',
        )
      checkout =
        workspace.state === 'ready' && workspace.path
          ? await inspectWorktree(project, root.repositoryRoot, workspace.path)
          : workspace.selection.mode === 'existing'
            ? await inspectWorktree(project, root.repositoryRoot, workspace.selection.path)
            : await prepareManagedWorktree(project, root.repositoryRoot, workspace)
    }
    await assertContinue?.()
    if (workspace.state !== 'ready' && workspace.managed && workspace.setupActions?.length) {
      const { assertProjectActionTrust } = await import('./project-config')

      await assertProjectActionTrust(scope, projectId, workspace.setupActions)
      await runSetupActions(
        scope,
        project.computer,
        checkout.rootPath,
        projectId,
        workspaceId,
        workspace.setupActions,
        async (setupProgress) => {
          await assertContinue?.()
          await projectWorkspaces().updateOne(filter, {
            $set: { setupProgress, updatedAt: new Date() },
          })
        },
        {
          assertContinue: async () => {
            await assertContinue?.()
            await assertProjectActionTrust(scope, projectId, workspace.setupActions!)
          },
          yieldIfPending,
          startAt: workspace.setupProgress?.completed,
        },
      )
    }
    await assertContinue?.()
    if (
      workspace.state === 'ready' &&
      workspace.path === checkout.rootPath &&
      (workspace.repositoryRoot ?? null) === checkout.repositoryRoot &&
      sameRepositories(workspace.repositories, repositories)
    ) {
      const stillActive = await projectWorkspaces().findOne(filter, { projection: { _id: 1 } })

      if (!stillActive)
        throw new AppError(
          409,
          'project_workspace_changed',
          'The workspace changed while validating it.',
        )

      return workspace
    }
    const result = await projectWorkspaces().findOneAndUpdate(
      filter,
      {
        $set: {
          path: checkout.rootPath,
          repositoryRoot: checkout.repositoryRoot,
          ...(repositories ? { repositories } : {}),
          state: 'ready',
          updatedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    )

    if (!result)
      throw new AppError(
        409,
        'project_workspace_changed',
        'The workspace changed while validating it.',
      )

    return result
  } catch (error) {
    if (!(error instanceof AppError && error.code === 'project_preparation_pending'))
      await projectWorkspaces().updateOne(
        { ...filter, state: { $ne: 'ready' } },
        { $set: { state: 'failed', updatedAt: new Date() } },
      )
    throw error
  }
}

export { parseWorktrees, validateRoot, projectCheckoutOptions } from './workspace-options'
export { planProjectWorkspace } from './workspace-plan'
export {
  workspacePreparationStatus,
  retryFailedSetup,
  retryWorkspaceSetup,
} from './workspace-setup'
