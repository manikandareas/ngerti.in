import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { db } from '@/lib/db'
import { agentConversations } from '../db/shared'
import { AppError } from '@/lib/errors'
import { inspectProjectRoot, quoteProjectArgument as quote, runProjectCommand } from './host'
import { operationStatus, reconcileProjectOperation, runProjectOperation } from './operations'
import { actionOperationId, runSetupActions } from './action-command'
import { releaseConfirmedMutationLease } from './checkout-leases'
import { requireProject } from './store'
import { resolveRepositoryFolders, sortedRepositoryFolders } from './repositories'
import { prepareMultiWorkspace, retryCompensatedLayout } from './multi-workspace'
import type { WorkspaceRepository } from './repositories'
import type { RetainedRepository } from './retention-command'
import type { Project } from './store'
import type { ProjectScope, ProjectComputer } from './host'
import type { ProjectAction, WorkspaceSelection } from './contracts'

export type ProjectWorkspace = ProjectScope & {
  _id: string
  projectId: string
  projectRootPath?: string
  computer: ProjectComputer
  selection: WorkspaceSelection
  state: 'preparing' | 'ready' | 'failed'
  managed: boolean
  path?: string
  repositoryRoot?: string | null
  branch?: string
  baseCommit?: string
  repositoryFolders?: string[]
  repositories?: WorkspaceRepository[]
  layoutAttempt?: number
  setupActions?: (ProjectAction & { attempt: number })[]
  setupProgress?: { completed: number; total: number; current?: string; operationId?: string }
  retentionCheckedAt?: Date
  retention?: {
    state: 'removing' | 'removed' | 'recreating' | 'partial'
    operationId: string
    repositories: RetainedRepository[]
  }
  createdAt: Date
  updatedAt: Date
}

export const projectWorkspaces = () => db().collection<ProjectWorkspace>('agent_project_workspaces')
const identity = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')
const scopeOf = (project: Project): ProjectScope => ({
  ownerId: project.ownerId,
  teamId: project.teamId,
})
const command = (project: Project, shell: string) =>
  runProjectCommand(scopeOf(project), project.computer, shell)

export function parseWorktrees(output: string) {
  const worktrees: { path: string; branch?: string; head?: string; unavailable: boolean }[] = []
  let current: (typeof worktrees)[number] | undefined
  for (const line of output.split('\0')) {
    if (line.startsWith('worktree ')) {
      const path = line.slice(9)
      current =
        path.startsWith('/') && !/[\u0000-\u001f\u007f]/u.test(path)
          ? { path, unavailable: false }
          : undefined
      if (current) worktrees.push(current)
    } else if (current) {
      if (line.startsWith('branch ')) current.branch = line.slice(7)
      if (line.startsWith('HEAD ')) current.head = line.slice(5)
      if (line.startsWith('prunable')) current.unavailable = true
      if (!line) current = undefined
    }
  }
  return worktrees
}

async function validateRoot(project: Project) {
  const root = await inspectProjectRoot(
    scopeOf(project),
    project.computer.deviceId,
    project.rootPath,
    project.computer.ownerId,
  )
  if (root.rootPath !== project.rootPath)
    throw new AppError(
      409,
      'project_folder_changed',
      'The project folder changed. Repair the project before continuing.',
    )
  return root
}

async function gitOptions(project: Project, repositoryRoot: string) {
  const git = 'git -C ' + quote(repositoryRoot)
  const [list, refs] = await Promise.all([
    command(project, git + ' worktree list --porcelain -z'),
    command(project, git + ' for-each-ref --format="%(refname)" refs/heads refs/remotes refs/tags'),
  ])
  if (list.exitCode || refs.exitCode)
    throw new AppError(409, 'project_git_unavailable', 'Git metadata is unavailable.')
  return { worktrees: parseWorktrees(list.stdout), refs: refs.stdout.split('\n').filter(Boolean) }
}

export async function projectCheckoutOptions(scope: ProjectScope, id: string) {
  const project = await requireProject(scope, id)
  const root = await validateRoot(project)
  if (project.settings.repositoryFolders?.length) {
    const sources = await resolveRepositoryFolders(project, project.settings.repositoryFolders)
    const repositories = await Promise.all(
      sources.map(async (repo) => ({
        relativePath: repo.relativePath,
        refs: (await gitOptions(project, repo.sourcePath)).refs,
      })),
    )
    const ready = await projectWorkspaces()
      .find({
        ...scope,
        projectId: id,
        state: 'ready',
        managed: true,
        retention: { $exists: false },
        repositoryFolders: sources.map((row) => row.relativePath),
      })
      .toArray()
    return {
      canWorktree: true,
      repositories,
      refs: [],
      worktrees: [
        { path: project.rootPath, unavailable: false },
        ...ready.flatMap((row) =>
          row.path
            ? [{ path: row.path, branch: row.repositories?.[0]?.branch, unavailable: false }]
            : [],
        ),
      ],
    }
  }
  if (root.repositoryRoot !== root.rootPath) return { canWorktree: false, worktrees: [], refs: [] }
  const options = await gitOptions(project, root.repositoryRoot)
  const unavailable = await projectWorkspaces()
    .find(
      { ...scope, projectId: id, state: { $ne: 'ready' }, path: { $exists: true } },
      { projection: { path: 1 } },
    )
    .toArray()
  const paths = new Set(unavailable.map((row) => row.path))
  return {
    canWorktree: true,
    ...options,
    worktrees: options.worktrees.map((row) => ({
      ...row,
      unavailable: row.unavailable || paths.has(row.path),
    })),
  }
}

/** Store the checkout intent before any host-side mutation. Each new task gets a distinct managed checkout. */
export async function planProjectWorkspace(
  project: Project,
  sessionId: string,
  requested?: WorkspaceSelection,
) {
  const scope = scopeOf(project)
  const folders = sortedRepositoryFolders(project.settings.repositoryFolders ?? [])
  let selection: WorkspaceSelection =
    requested ??
    (project.settings.workspaceMode === 'worktree' ? { mode: 'worktree' } : { mode: 'root' })
  if (selection.mode === 'existing') {
    if (selection.path === project.rootPath) selection = { mode: 'root' }
    else {
      const shared = await projectWorkspaces().findOne({
        ...scope,
        projectId: project._id,
        $or: [{ projectRootPath: project.rootPath }, { projectRootPath: { $exists: false } }],
        path: selection.path,
      })
      if (shared) {
        if (shared.retention)
          throw new AppError(
            409,
            'project_workspace_retained',
            'Recreate the retained workspace before sharing it.',
          )
        if (shared.state !== 'ready')
          throw new AppError(
            409,
            'project_workspace_not_ready',
            'Choose a workspace that has finished preparing.',
          )
        return shared
      }
      if (folders.length)
        throw new AppError(
          409,
          'project_layout_missing',
          'Choose a registered multi-repository workspace.',
        )
    }
  }
  const _id =
    selection.mode === 'root'
      ? folders.length
        ? identity([project._id, 'root', folders])
        : project._id
      : identity([
          project._id,
          selection.mode,
          selection.mode === 'worktree' ? sessionId : selection.path,
        ])
  const now = new Date()
  const row = await projectWorkspaces().findOneAndUpdate(
    { _id, ...scope, projectId: project._id },
    {
      $setOnInsert: {
        _id,
        ...scope,
        projectId: project._id,
        projectRootPath: project.rootPath,
        computer: project.computer,
        selection,
        ...(folders.length ? { repositoryFolders: folders } : {}),
        managed: selection.mode === 'worktree',
        ...(selection.mode === 'worktree'
          ? {
              setupActions: (project.settings.actions ?? [])
                .filter((action) => action.runOnSetup)
                .map((action) => ({ ...action, attempt: 0 })),
            }
          : {}),
        state: 'preparing',
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true, returnDocument: 'after' },
  )
  if (!row || JSON.stringify(row.selection) !== JSON.stringify(selection))
    throw new AppError(
      409,
      'project_workspace_conflict',
      'This workspace already has a different checkout selection.',
    )
  return row
}

export async function requireProjectWorkspace(
  scope: ProjectScope,
  projectId: string,
  workspaceId: string,
) {
  const row = await projectWorkspaces().findOne({ _id: workspaceId, ...scope, projectId })
  if (!row) throw new AppError(404, 'project_workspace_missing', 'Workspace not found.')
  return row
}

async function inspectWorktree(project: Project, repositoryRoot: string, path: string) {
  const root = await inspectProjectRoot(
    scopeOf(project),
    project.computer.deviceId,
    path,
    project.computer.ownerId,
  )
  const { worktrees } = await gitOptions(project, repositoryRoot)
  if (
    root.rootPath !== path ||
    root.repositoryRoot !== path ||
    !worktrees.some((item) => item.path === path && !item.unavailable)
  )
    throw new AppError(
      409,
      'project_worktree_missing',
      'The checkout is not a worktree of this project repository.',
    )
  return root
}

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
      `${git} check-ref-format --branch ${quote(branch)} >/dev/null && ${git} rev-parse --verify --end-of-options ${quote(baseRef + '^{commit}')} && (cd -- "$HOME" && pwd -P)`,
    )
    const [commit, home] = result.stdout.trimEnd().split('\n')
    if (
      result.exitCode ||
      !/^[a-f0-9]{40,64}$/.test(commit ?? '') ||
      !home?.startsWith('/') ||
      /[\u0000-\u001f\u007f]/u.test(home)
    )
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
    shell,
  )
  return await inspectWorktree(project, repositoryRoot, path)
}

export async function prepareProjectWorkspace(
  scope: ProjectScope,
  projectId: string,
  workspaceId: string,
  assertContinue?: () => Promise<void>,
  yieldIfPending = false,
) {
  const project = await requireProject(scope, projectId)
  const workspace = await requireProjectWorkspace(scope, projectId, workspaceId)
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
        { assertContinue, yieldIfPending, startAt: workspace.setupProgress?.completed },
      )
    }
    await assertContinue?.()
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

export async function workspacePreparationStatus(scope: ProjectScope, sessionId: string) {
  const task = await agentConversations().findOne(
    { sessionId, teamId: scope.teamId, userId: scope.ownerId },
    { projection: { workspace: 1 } },
  )
  const binding = task?.workspace
  if (!binding) return null
  if (!binding.projectId || !binding.workspaceId)
    return { state: binding.state, path: binding.path }
  const row = await requireProjectWorkspace(scope, binding.projectId, binding.workspaceId)
  const operationId = row.setupProgress?.operationId
  const setupOperation = operationId
    ? await operationStatus(scope, operationId).catch(() => null)
    : null
  const observed =
    setupOperation?.background &&
    setupOperation.status === 'unknown' &&
    Date.now() - setupOperation.updatedAt.getTime() > 2500
      ? await reconcileProjectOperation(scope, operationId!).catch(() => setupOperation)
      : setupOperation
  if (
    observed?.background &&
    ['failed', 'cancelled'].includes(binding.state ?? '') &&
    (observed.status === 'succeeded' || observed.status === 'failed')
  )
    await releaseConfirmedMutationLease(scope, observed.operationId)
  return {
    state: binding.state,
    path: row.path ?? binding.path,
    setupProgress: row.setupProgress,
    setupOperation: observed,
  }
}

/** A deliberate retry may repeat only a setup step with a confirmed failure. */
export async function retryFailedSetup(scope: ProjectScope, sessionId: string) {
  const task = await agentConversations().findOne(
    { sessionId, teamId: scope.teamId, userId: scope.ownerId },
    { projection: { workspace: 1 } },
  )
  const binding = task?.workspace
  if (
    !binding?.projectId ||
    !binding.workspaceId ||
    !['failed', 'cancelled'].includes(binding.state ?? '')
  )
    return { retried: 0 }
  const row = await requireProjectWorkspace(scope, binding.projectId, binding.workspaceId)
  return retryWorkspaceSetup(scope, row)
}

export async function retryWorkspaceSetup(scope: ProjectScope, row: ProjectWorkspace) {
  if (row.state !== 'failed') return { retried: 0 }
  if (await retryCompensatedLayout(scope, row)) return { retried: 1 }
  if (!row.setupActions?.length) return { retried: 0 }
  let retried = 0
  const setupActions = []
  for (const action of row.setupActions) {
    let status = await operationStatus(
      scope,
      actionOperationId(row._id, action, action.attempt),
    ).catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'project_operation_missing') return null
      throw error
    })
    if (status?.background && status.status === 'unknown') {
      status = await reconcileProjectOperation(scope, status.operationId)
      if (status.status === 'unknown' && status.cancelRequestedAt)
        throw new AppError(
          409,
          'project_operation_cancellation_pending',
          'The computer has not confirmed that setup stopped. Check the operation before retrying.',
        )
    }
    if (status?.status === 'failed') {
      await releaseConfirmedMutationLease(scope, status.operationId)
      setupActions.push({ ...action, attempt: action.attempt + 1 })
      retried++
    } else setupActions.push(action)
  }
  if (retried) {
    const result = await projectWorkspaces().updateOne(
      { _id: row._id, ...scope, state: 'failed', updatedAt: row.updatedAt },
      { $set: { setupActions, updatedAt: new Date() } },
    )
    if (!result.modifiedCount)
      throw new AppError(
        409,
        'project_workspace_conflict',
        'The workspace preparation changed. Retry again.',
      )
  }
  return { retried }
}
