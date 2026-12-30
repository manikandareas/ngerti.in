import { hostCommand, homeCommand, isNativeCommand, nativeCommand } from './native-command'
import { validProjectRoot, windowsRoot } from './project-path'
import { runtimePresenceStore } from '../devices/local-runtime/presence'
import { supportsWindowsProjects } from '../devices/local-runtime/protocol'
import { isDeviceBridge } from '../devices/box-access'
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
  return hostCommand(
    path,
    `cd -- ${quoteProjectArgument(path)} && pwd -P && printf '\\0' && (git rev-parse --show-toplevel 2>/dev/null || true) && printf '\\0'`,
    'inspect',
  )
}

export function parseProjectRoot(stdout: string): ProjectRoot {
  const [root, repository, tail, ...rest] = stdout.split('\0')
  const rootPath = root?.replace(/\n$/, '')
  const repositoryRoot = repository?.replace(/\n$/, '')

  if (
    !validProjectRoot(rootPath) ||
    (repositoryRoot &&
      (!validProjectRoot(repositoryRoot) ||
        windowsRoot(rootPath) !== windowsRoot(repositoryRoot))) ||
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
async function projectTarget(scope: ProjectScope, deviceId: string, expectedOwnerId?: string) {
  const device = await requireDeviceAccess(scope.ownerId, scope.teamId, deviceId, 'manage')

  if (expectedOwnerId && device.userId !== expectedOwnerId)
    throw new AppError(404, 'project_computer_missing', 'The project computer is not available.')
  if (isDeviceBridge(device) || !device.allowLocalExec)
    throw new AppError(
      409,
      'project_computer_unsupported',
      'Enable Full Local to work with projects on this computer.',
    )
  const windows = device.platform === 'win32' || device.platform === 'windows'

  if (windows) {
    const presence = await runtimePresenceStore().get(device.userId, deviceId)
    if (!supportsWindowsProjects(presence?.status))
      throw new AppError(
        409,
        'project_computer_unsupported',
        'Connect an updated Windows desktop in Full Local and install Git for Windows.',
      )
  }
  return { computer: { ownerId: device.userId, deviceId }, windows }
}

export async function resolveProjectComputer(
  scope: ProjectScope,
  deviceId: string,
  expectedOwnerId?: string,
): Promise<ProjectComputer> {
  return (await projectTarget(scope, deviceId, expectedOwnerId)).computer
}

export async function runProjectCommand(
  scope: ProjectScope,
  computer: ProjectComputer,
  command: string,
  windowsCommand?: string,
) {
  const { windows } = await projectTarget(scope, computer.deviceId, computer.ownerId)
  if (windows)
    command = windowsCommand ?? (command === homeCommand ? nativeCommand('home') : command)
  if (windows !== isNativeCommand(command))
    throw new AppError(
      409,
      'project_host_mismatch',
      'Choose a path and operation supported on the selected computer.',
    )
  const result = await dispatchLocalExec(
    scope.ownerId,
    computer.deviceId,
    windows
      ? command
      : 'unset GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES;\n' +
          command,
    {
      teamId: scope.teamId,
      expectedOwnerId: computer.ownerId,
      ...(windows ? { projectProtocol: 'windows-v1' as const } : {}),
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
