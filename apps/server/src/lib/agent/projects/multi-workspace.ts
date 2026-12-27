import { hostCommand } from './native-command'
import { validProjectRoot } from './project-path'
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { AppError } from '@/lib/errors'
import { quoteProjectArgument as quote, runProjectCommand } from './host'
import { inspectRepository, resolveRepositoryFolders } from './repositories'
import { layoutCommand } from './layout-command'
import { operationStatus, runProjectOperation } from './operations'
import { projectWorkspaces, requireProjectWorkspace } from './workspace-store'
import type { Project } from './store'
import type { ProjectWorkspace } from './workspace-store'
import type { WorkspaceRepository } from './repositories'

const scopeOf = (project: Project) => ({ ownerId: project.ownerId, teamId: project.teamId })

export const layoutOperationId = (workspace: ProjectWorkspace) =>
  createHash('sha256')
    .update(JSON.stringify([workspace._id, 'layout', workspace.layoutAttempt ?? 0]))
    .digest('hex')

async function validateRepositories(
  project: Project,
  rows: WorkspaceRepository[],
  managed: boolean,
) {
  const scope = scopeOf(project)

  await Promise.all(
    rows.map(async (row) => {
      if (
        (await inspectRepository(scope, project.computer, row.sourcePath)) !== row.commonDir ||
        (await inspectRepository(scope, project.computer, row.path)) !== row.commonDir
      )
        throw new AppError(
          409,
          'project_repository_changed',
          'A configured repository or checkout changed.',
        )
      if (managed) {
        const result = await runProjectCommand(
          scope,
          project.computer,
          hostCommand(
            row.sourcePath,
            `git -C ${quote(row.sourcePath)} worktree list --porcelain -z`,
            'git',
            { args: ['worktree', 'list', '--porcelain', '-z'] },
          ),
        )

        if (result.exitCode || !result.stdout.split('\0').includes('worktree ' + row.path))
          throw new AppError(
            409,
            'project_worktree_missing',
            'A repository worktree is no longer registered.',
          )
      }
    }),
  )
}

export async function prepareMultiWorkspace(
  project: Project,
  workspace: ProjectWorkspace,
  assertContinue?: () => Promise<void>,
) {
  const scope = scopeOf(project)
  const filter = { _id: workspace._id, ...scope, projectId: project._id }

  if (workspace.state === 'ready' && workspace.path && workspace.repositories?.length) {
    await validateRepositories(project, workspace.repositories, workspace.managed)

    return { path: workspace.path, repositories: workspace.repositories }
  }
  if (workspace.selection.mode === 'existing')
    throw new AppError(
      409,
      'project_layout_missing',
      'Choose a registered multi-repository workspace.',
    )
  if (!workspace.repositories?.length || !workspace.path) {
    const sources = await resolveRepositoryFolders(project, workspace.repositoryFolders ?? [])

    if (!sources.length)
      throw new AppError(
        409,
        'project_repositories_missing',
        'Configure repository folders before preparing this workspace.',
      )
    let path = project.rootPath
    let repositories: WorkspaceRepository[] = sources

    if (workspace.selection.mode === 'worktree') {
      const selection = workspace.selection

      if (
        selection.baseRef ||
        Object.keys(selection.baseRefs ?? {}).some(
          (key) => !sources.some((row) => row.relativePath === key),
        )
      )
        throw new AppError(
          400,
          'project_base_invalid',
          'Choose a base reference for each configured repository.',
        )
      const homeResult = await runProjectCommand(scope, project.computer, 'cd -- "$HOME" && pwd -P')
      const home = homeResult.stdout.trimEnd()

      if (homeResult.exitCode || !validProjectRoot(home))
        throw new AppError(409, 'project_computer_unavailable', 'The computer home is unavailable.')
      path = posix.join(home, '.ngertiin/project-worktrees', project._id, workspace._id)
      const branch = (project.settings.branchPrefix || 'ngertiin/') + workspace._id.slice(0, 24)

      repositories = await Promise.all(
        sources.map(async (row) => {
          const ref = selection.baseRefs?.[row.relativePath] ?? 'HEAD'
          const git = 'git -C ' + quote(row.sourcePath)
          const result = await runProjectCommand(
            scope,
            project.computer,
            hostCommand(
              row.sourcePath,
              `${git} check-ref-format --branch ${quote(branch)} >/dev/null && ${git} rev-parse --verify --end-of-options ${quote(ref + '^{commit}')}`,
              'base',
              { ref, branch },
            ),
          )
          const baseCommit = result.stdout.trim()

          if (result.exitCode || !/^[a-f0-9]{40,64}$/.test(baseCommit))
            throw new AppError(
              409,
              'project_base_invalid',
              `Choose an existing base reference in ${row.relativePath}.`,
            )

          return { ...row, path: posix.join(path, row.relativePath), branch, baseCommit }
        }),
      )
    }
    // All repository identities and base commits are persisted before the single host layout effect.
    await projectWorkspaces().updateOne(
      { ...filter, path: { $exists: false } },
      { $set: { path, repositories, repositoryRoot: null, updatedAt: new Date() } },
    )
    workspace = await requireProjectWorkspace(scope, project._id, workspace._id)
  }
  const { path, repositories } = workspace

  if (!path || !repositories?.length) throw new Error('Multi-repository workspace plan missing')
  await assertContinue?.()
  if (workspace.managed) {
    try {
      await runProjectOperation(
        scope,
        project.computer,
        layoutOperationId(workspace),
        'project_layout',
        JSON.stringify([path, repositories]),
        layoutCommand(path, repositories),
      )
    } catch (error) {
      if (error instanceof AppError && error.code === 'project_operation_failed') {
        const code = (error.details as { exitCode?: number } | undefined)?.exitCode

        throw new AppError(
          409,
          code === 31 ? 'project_layout_compensated' : 'project_layout_partial',
          code === 31
            ? 'The checkout layout failed. Created worktrees were removed safely; branches were retained. Retry the preparation to create a new layout.'
            : 'The checkout layout is incomplete. Inspect the computer before retrying; files and worktrees were preserved.',
        )
      }
      throw error
    }
  }
  await validateRepositories(project, repositories, workspace.managed)

  return { path, repositories }
}

export async function retryCompensatedLayout(
  scope: ReturnType<typeof scopeOf>,
  workspace: ProjectWorkspace,
) {
  if (!workspace.managed || !workspace.repositories?.length) return false
  const status = await operationStatus(scope, layoutOperationId(workspace)).catch(
    (error: unknown) => {
      if (error instanceof AppError && error.code === 'project_operation_missing') return null
      throw error
    },
  )

  if (status?.status !== 'failed' || status.exitCode !== 31) return false
  const attempt = (workspace.layoutAttempt ?? 0) + 1
  const result = await projectWorkspaces().updateOne(
    { _id: workspace._id, ...scope, state: 'failed', updatedAt: workspace.updatedAt },
    {
      $set: {
        layoutAttempt: attempt,
        repositories: workspace.repositories.map((row) => ({
          ...row,
          branch: row.branch ? `${row.branch.replace(/-r\d+$/, '')}-r${attempt}` : row.branch,
        })),
        updatedAt: new Date(),
      },
    },
  )

  if (!result.modifiedCount)
    throw new AppError(
      409,
      'project_workspace_conflict',
      'The workspace preparation changed. Retry again.',
    )

  return true
}
