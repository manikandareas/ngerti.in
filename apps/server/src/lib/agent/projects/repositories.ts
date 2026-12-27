import { discoveryProgram } from './repositories-program'
import { hostCommand } from './native-command'
import { validProjectRoot } from './project-path'
import { byCodeUnit } from '../sort-order'
import { posix } from 'node:path'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { repositoryFolders, repositoryPath } from './contracts'
import { inspectProjectRoot, quoteProjectArgument as quote, runProjectCommand } from './host'
import type { ProjectComputer, ProjectScope } from './host'
import type { Project } from './store'

export type WorkspaceRepository = {
  relativePath: string
  sourcePath: string
  path: string
  commonDir: string
  branch?: string
  baseCommit?: string
}

export function sortedRepositoryFolders(paths: string[]) {
  const sorted = repositoryFolders.parse(paths).sort(byCodeUnit)
  const keys = sorted.map((path) => path.normalize('NFC').toLowerCase()).sort(byCodeUnit)

  if (
    keys.some((path, index) =>
      keys.slice(0, index).some((parent) => path === parent || path.startsWith(parent + '/')),
    )
  )
    throw new AppError(
      400,
      'project_repository_overlap',
      'Choose separate, non-overlapping repository folders.',
    )

  return sorted
}

// The common Git directory identifies a repository across its worktrees. A path
// which only happens to contain another Git checkout must not be rebound.
export async function inspectRepository(
  scope: ProjectScope,
  computer: ProjectComputer,
  path: string,
) {
  const result = await runProjectCommand(
    scope,
    computer,
    hostCommand(
      path,
      `cd -- ${quote(path)} && [ "$(pwd -P)" = ${quote(path)} ] && [ "$(git rev-parse --show-toplevel)" = ${quote(path)} ] && cd -- "$(git rev-parse --git-common-dir)" && pwd -P`,
      'common',
    ),
  )
  const commonDir = result.stdout.trimEnd()

  if (result.exitCode || !validProjectRoot(commonDir))
    throw new AppError(
      409,
      'project_repository_changed',
      'A configured repository is missing or is not a canonical Git root.',
    )

  return commonDir
}

export async function resolveRepositoryFolders(project: Project, folders: string[]) {
  const scope = { ownerId: project.ownerId, teamId: project.teamId }
  const sorted = sortedRepositoryFolders(folders)

  if (!sorted.length) return []
  const root = await inspectProjectRoot(
    scope,
    project.computer.deviceId,
    project.rootPath,
    project.computer.ownerId,
  )

  if (root.rootPath !== project.rootPath)
    throw new AppError(409, 'project_folder_changed', 'The project folder changed.')
  const rows = await Promise.all(
    sorted.map(async (relativePath) => {
      const path = posix.join(project.rootPath, relativePath)

      return {
        relativePath,
        sourcePath: path,
        path,
        commonDir: await inspectRepository(scope, project.computer, path),
      }
    }),
  )

  if (new Set(rows.map((row) => row.commonDir)).size !== rows.length)
    throw new AppError(
      400,
      'project_repository_duplicate',
      'Choose one folder per Git repository, rather than several worktrees of it.',
    )

  return rows
}

// Discovery is read-only, bounded and never follows directory symlinks. Explicit
// folders remain available when a repository lies outside this scan's bounds.
export async function discoverRepositoryFolders(project: Project) {
  const scope = { ownerId: project.ownerId, teamId: project.teamId }
  const result = await runProjectCommand(
    scope,
    project.computer,
    hostCommand(
      project.rootPath,
      `runner=$(command -v node || command -v bun) || exit 1; exec "$runner" --input-type=module -e ${quote(discoveryProgram)} -- ${quote(project.rootPath)}`,
      'discover',
    ),
  )

  if (result.exitCode)
    throw new AppError(
      409,
      'project_repository_discovery_failed',
      'The computer could not list repository folders.',
    )
  try {
    const decoded = z
      .object({ folders: z.array(z.string()).max(100), truncated: z.boolean() })
      .parse(JSON.parse(result.stdout))

    return {
      ...decoded,
      folders: decoded.folders.filter((path) => repositoryPath.safeParse(path).success),
    }
  } catch {
    throw new AppError(
      502,
      'project_host_invalid',
      'The computer returned invalid repository discovery results.',
    )
  }
}

/** Only a stored repository path can become the cwd of a repository operation. */
export function selectCheckoutRepository(
  checkout: import('./task-binding').TaskCheckout,
  relativePath?: string,
) {
  if (!checkout.repositories?.length && relativePath === undefined) return checkout
  const repository = checkout.repositories?.find((row) => row.relativePath === relativePath)

  if (!repository)
    throw new AppError(
      409,
      'project_repository_required',
      'Choose a repository from this workspace.',
    )

  return {
    ...checkout,
    workspacePath: checkout.workspacePath ?? checkout.path,
    path: repository.path,
    repositoryRoot: repository.path,
    selectedRepository: repository.relativePath,
  }
}
