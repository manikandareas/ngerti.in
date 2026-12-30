import { validProjectRoot, projectParent } from './project-path'
import { hostCommand, nativeCommand } from './native-command'
import { byCodeUnit } from '../sort-order'
import { hasAsciiControl } from './path-characters'
import { posix } from 'node:path'
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { browseProjectFoldersInput, provisionProjectInput } from './contracts'
import {
  inspectProjectRoot,
  quoteProjectArgument,
  resolveProjectComputer,
  runProjectCommand,
} from './host'
import { operationStatus, runBackgroundProjectOperation, runProjectOperation } from './operations'
import { createProject } from './store'

import type { ProjectScope } from './host'

export async function browseProjectFolders(
  scope: ProjectScope,
  input: z.infer<typeof browseProjectFoldersInput>,
) {
  const computer = await resolveProjectComputer(scope, input.deviceId)
  const target = input.path ? quoteProjectArgument(input.path) : '"$HOME"'
  const command = `cd -- ${target} || exit 1; pwd -P && printf '\\0' || exit 1; count=0; for item in ./*; do [ -d "$item" ] || continue; printf '%s\\0' "\${item#./}"; count=$((count+1)); [ "$count" -lt 200 ] || break; done`
  const result = await runProjectCommand(
    scope,
    computer,
    command,
    nativeCommand('browse', { path: input.path }),
  )
  const [root, ...names] = result.stdout.split('\0')
  const path = root?.replace(/\n$/, '')

  if (result.exitCode !== 0 || !validProjectRoot(path))
    throw new AppError(
      409,
      'project_folder_missing',
      'The folder is not available on this computer.',
    )

  return {
    path,
    parent: projectParent(path),
    folders: names
      .filter((name) => name && !name.includes('/') && !hasAsciiControl(name))
      .sort(byCodeUnit)
      .map((name) => ({ name, path: posix.join(path, name) })),
  }
}

export async function provisionProject(
  scope: ProjectScope,
  input: z.infer<typeof provisionProjectInput>,
) {
  const name = posix.basename(input.rootPath)

  if (
    !name ||
    name === '.' ||
    name === '..' ||
    input.rootPath === '/' ||
    /^[A-Za-z]:\/$/.test(input.rootPath)
  )
    throw new AppError(
      400,
      'project_folder_invalid',
      'Choose a new folder inside an existing folder.',
    )
  const parent = await inspectProjectRoot(scope, input.deviceId, projectParent(input.rootPath))
  const path = posix.join(parent.rootPath, name)
  const target = quoteProjectArgument(path)
  const absent = `[ ! -e ${target} ] && [ ! -L ${target} ] || exit 17`
  const initGit = input.mode === 'create' && input.initGit ? ` && git -C ${target} init -q` : ''
  const posixCommand =
    input.mode === 'create'
      ? `${absent}; mkdir -- ${target}${initGit}`
      : `${absent}; GIT_TERMINAL_PROMPT=0 git -c protocol.ext.allow=never clone --progress --no-local -- ${quoteProjectArgument(input.source)} ${target}`
  const command = hostCommand(
    path,
    posixCommand,
    'provision',
    input.mode === 'create' ? { initGit: input.initGit } : { source: input.source },
  )
  const fingerprint = JSON.stringify([
    path,
    input.mode === 'create' ? Boolean(input.initGit) : input.source,
  ])

  if (input.mode === 'clone') {
    const result = await runBackgroundProjectOperation(
      scope,
      parent.computer,
      input.operationId,
      'clone',
      fingerprint,
      command,
    )

    if (!result)
      return { pending: true as const, operation: await operationStatus(scope, input.operationId) }
  } else
    await runProjectOperation(
      scope,
      parent.computer,
      input.operationId,
      input.mode,
      fingerprint,
      command,
    )

  return createProject(scope, { deviceId: input.deviceId, rootPath: path, name: input.name })
}
