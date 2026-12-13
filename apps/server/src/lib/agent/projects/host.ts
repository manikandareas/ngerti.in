import { hasAsciiControl } from './path-characters'
import { dispatchLocalExec } from '../devices/dispatch'
import { requireDeviceAccess } from '../devices/box-access'
import { AppError } from '@/lib/errors'

export type ProjectScope = { teamId: string; ownerId: string }
export type ProjectComputer = { ownerId: string; deviceId: string }
export type ProjectRoot = { rootPath: string; repositoryRoot: string | null }

/** Arguments are single-quoted even when the path contains spaces or shell syntax. */
export function quoteProjectArgument(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'"
}

export function inspectRootCommand(path: string) {
  return `cd -- ${quoteProjectArgument(path)} && pwd -P && printf '\\0' && (git rev-parse --show-toplevel 2>/dev/null || true) && printf '\\0'`
}

export function parseProjectRoot(stdout: string): ProjectRoot {
  const [root, repository, tail, ...rest] = stdout.split('\0')
  const rootPath = root?.replace(/\n$/, '')
  const repositoryRoot = repository?.replace(/\n$/, '')

  if (
    !rootPath?.startsWith('/') ||
    (repositoryRoot && !repositoryRoot.startsWith('/')) ||
    hasAsciiControl(rootPath) ||
    (repositoryRoot && hasAsciiControl(repositoryRoot)) ||
    tail !== '' ||
    rest.length
  )
    throw new AppError(
      502,
      'project_host_invalid',
      'The computer returned an invalid folder identity.',
    )

  return { rootPath, repositoryRoot: repositoryRoot || null }
}

/** Project operations that touch the host use its existing manager-gated tunnel. */
export async function resolveProjectComputer(
  scope: ProjectScope,
  deviceId: string,
  expectedOwnerId?: string,
): Promise<ProjectComputer> {
  const device = await requireDeviceAccess(scope.ownerId, scope.teamId, deviceId, 'manage')

  if (expectedOwnerId && device.userId !== expectedOwnerId)
    throw new AppError(404, 'project_computer_missing', 'The project computer is not available.')
  if (device.platform === 'win32' || device.platform === 'windows')
    throw new AppError(409, 'project_computer_unsupported', 'Choose a supported project computer.')

  return { ownerId: device.userId, deviceId }
}

export async function runProjectCommand(
  scope: ProjectScope,
  computer: ProjectComputer,
  command: string,
) {
  await resolveProjectComputer(scope, computer.deviceId, computer.ownerId)
  const result = await dispatchLocalExec(
    scope.ownerId,
    computer.deviceId,
    'unset GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES;\n' +
      command,
    {
      teamId: scope.teamId,
      expectedOwnerId: computer.ownerId,
    },
  )

  if (result.status !== 'ok')
    throw new AppError(
      409,
      'project_computer_unavailable',
      'The project computer is not reachable.',
    )

  return result.result
}

export async function inspectProjectRoot(
  scope: ProjectScope,
  deviceId: string,
  path: string,
  expectedOwnerId?: string,
): Promise<ProjectRoot & { computer: ProjectComputer }> {
  const computer = await resolveProjectComputer(scope, deviceId, expectedOwnerId)
  const result = await runProjectCommand(scope, computer, inspectRootCommand(path))

  if (result.exitCode !== 0)
    throw new AppError(
      409,
      'project_folder_missing',
      'The project folder is not available on this computer.',
    )

  return { ...parseProjectRoot(result.stdout), computer }
}
