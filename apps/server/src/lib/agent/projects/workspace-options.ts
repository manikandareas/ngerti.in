import { validProjectRoot } from './project-path'
import { hostCommand } from './native-command'
import { AppError } from '@/lib/errors'
import { inspectProjectRoot, quoteProjectArgument as quote, runProjectCommand } from './host'
import { requireProject } from './store'
import { resolveRepositoryFolders } from './repositories'
import { projectWorkspaces } from './workspace-store'
import type { Project } from './store'
import type { ProjectScope } from './host'

export const scopeOf = (project: Project): ProjectScope => ({
  ownerId: project.ownerId,
  teamId: project.teamId,
})
export const command = (project: Project, shell: string) =>
  runProjectCommand(scopeOf(project), project.computer, shell)

export function parseWorktrees(output: string) {
  const worktrees: { path: string; branch?: string; head?: string; unavailable: boolean }[] = []
  let current: (typeof worktrees)[number] | undefined

  for (const line of output.split('\0')) {
    if (line.startsWith('worktree ')) {
      const path = line.slice(9)

      current = validProjectRoot(path) ? { path, unavailable: false } : undefined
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

export async function validateRoot(project: Project) {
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

async function gitWorktrees(project: Project, repositoryRoot: string) {
  const git = 'git -C ' + quote(repositoryRoot)
  const list = await command(
    project,
    hostCommand(repositoryRoot, git + ' worktree list --porcelain -z', 'git', {
      args: ['worktree', 'list', '--porcelain', '-z'],
    }),
  )

  if (list.exitCode)
    throw new AppError(409, 'project_git_unavailable', 'Git metadata is unavailable.')

  return parseWorktrees(list.stdout)
}

async function gitRefs(project: Project, repositoryRoot: string) {
  const git = 'git -C ' + quote(repositoryRoot)
  const refs = await command(
    project,
    hostCommand(
      repositoryRoot,
      git + ' for-each-ref --format="%(refname)" refs/heads refs/remotes refs/tags',
      'git',
      { args: ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes', 'refs/tags'] },
    ),
  )

  if (refs.exitCode)
    throw new AppError(409, 'project_git_unavailable', 'Git metadata is unavailable.')

  return refs.stdout.split('\n').filter(Boolean)
}

async function gitOptions(project: Project, repositoryRoot: string) {
  const [worktrees, refs] = await Promise.all([
    gitWorktrees(project, repositoryRoot),
    gitRefs(project, repositoryRoot),
  ])

  return { worktrees, refs }
}

export async function projectCheckoutOptions(scope: ProjectScope, id: string) {
  const project = await requireProject(scope, id)
  const root = await validateRoot(project)

  if (project.settings.repositoryFolders?.length) {
    const sources = await resolveRepositoryFolders(project, project.settings.repositoryFolders)
    const repositories = await Promise.all(
      sources.map(async (repo) => ({
        relativePath: repo.relativePath,
        refs: await gitRefs(project, repo.sourcePath),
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

export async function inspectWorktree(project: Project, repositoryRoot: string, path: string) {
  const root = await inspectProjectRoot(
    scopeOf(project),
    project.computer.deviceId,
    path,
    project.computer.ownerId,
  )
  const worktrees = await gitWorktrees(project, repositoryRoot)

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
