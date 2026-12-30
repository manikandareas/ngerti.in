import { selectCheckoutRepository } from '@/lib/agent/projects/repositories'
import { randomUUID } from 'node:crypto'
import { getReadableConversation } from '@/lib/agent/db'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { requireShellAccess } from '@/lib/agent/devices/manage-access'
import { validateTaskWorkspace, assertExpectedWorkspace } from '@/lib/agent/projects/task-binding'
import { assertProjectActionTrust } from '@/lib/agent/projects/project-config'
import { requireProject } from '@/lib/agent/projects/store'
import { quoteProjectArgument } from '@/lib/agent/projects/host'
import { terminalBinding } from '@/lib/agent/projects/terminal-store'
import { AppError } from '@/lib/errors'
import { resolveLocalRuntimeEndpoint } from './local-runtime-catalog'
import { developmentRuntimeEndpoint, requireRuntimeInstance } from './runtime-catalog'
import { resolveTeamRuntimeEndpoints } from './runtime-registry'
import type { ExpectedWorkspace } from '@/lib/agent/projects/contracts'

export async function runtimeTerminalTarget(
  teamId: string,
  userId: string,
  sessionId: string,
  options: {
    terminalId?: string
    attach?: boolean
    after?: number
    shell?: string
    projectOnly?: boolean
    projectRevision?: number
    actionId?: string
    repository?: string
    expectedWorkspace?: ExpectedWorkspace
  } = {},
) {
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (
    !conversation ||
    conversation.userId !== userId ||
    conversation.teamId !== teamId ||
    conversation.archivedAt ||
    !conversation.runtimeId
  )
    throw new AppError(404, 'not_found', 'Conversation runtime not found')
  const runtime = await requireRuntimeInstance(teamId, conversation.runtimeId, userId)
  const local = runtime.kind === 'local' ? parseLocalRuntimeId(runtime.id) : undefined

  // A terminal on a computer is a shell there, not just a way to use its agent.
  const computer = local
    ? await requireShellAccess(userId, teamId, local.deviceId, 'terminal')
    : null
  const endpoint =
    runtime.kind === 'local'
      ? await resolveLocalRuntimeEndpoint(teamId, runtime.id, userId, 'control')
      : runtime.kind === 'development'
        ? developmentRuntimeEndpoint(runtime.provider, 'control')
        : (await resolveTeamRuntimeEndpoints(teamId, runtime.provider, 'control')).find(
            (item) => item.runtimeId === runtime.id,
          )

  if (runtime.status !== 'active' || !endpoint)
    throw new AppError(503, 'runtime_unavailable', 'The conversation runtime is offline')

  const workspace = conversation.workspace?.computer
    ? await validateTaskWorkspace({ teamId, ownerId: userId }, sessionId, runtime.id)
    : undefined

  if (workspace) assertExpectedWorkspace(workspace, options.expectedWorkspace)
  const checkout =
    workspace && options.repository
      ? selectCheckoutRepository(workspace, options.repository)
      : workspace

  if (options.projectOnly && !checkout)
    throw new AppError(409, 'project_workspace_missing', 'Open a prepared project workspace first.')
  let actionCommand: string | undefined

  if (options.actionId) {
    if (!checkout?.projectId)
      throw new AppError(404, 'project_action_missing', 'Project action not found.')
    const project = await requireProject({ teamId, ownerId: userId }, checkout.projectId)

    if (options.projectRevision !== undefined && options.projectRevision !== project.revision)
      throw new AppError(
        409,
        'project_config_changed',
        'Project settings changed. Check the updated command first.',
      )
    const action = project.settings.actions?.find((action) => action.id === options.actionId)

    if (!action) throw new AppError(404, 'project_action_missing', 'Project action not found.')
    await assertProjectActionTrust({ teamId, ownerId: userId }, checkout.projectId, [action])
    // A dedicated action terminal exits with the command. Interactive shells
    // opened from the legacy dialog keep accepting input afterwards.
    actionCommand = options.terminalId
      ? 'exec sh -c ' + quoteProjectArgument(action.command) + '\n'
      : 'sh -c ' +
        quoteProjectArgument(action.command) +
        '; code=$?; printf \'\\nAction exit: %s\\n\' "$code"\n'
    if (Buffer.byteLength(actionCommand, 'utf8') > 16384)
      throw new AppError(400, 'project_action_too_large', 'The action is too large for a terminal.')
  }
  if (options.terminalId && (!checkout?.projectId || !options.expectedWorkspace))
    throw new AppError(
      409,
      'terminal_binding_required',
      'Open the current project checkout before starting a persistent terminal.',
    )
  const binding =
    options.terminalId && checkout
      ? options.attach
        ? await terminalBinding({ teamId, ownerId: userId }, checkout, options.terminalId)
        : randomUUID()
      : undefined

  return {
    binding,
    projectRevision: options.projectRevision,
    terminalId: options.terminalId,
    attach: options.attach,
    after: options.after,
    shell: options.shell ?? 'sh',
    platform: computer?.platform,
    actionId: options.actionId,
    endpoint,
    runtimeId: runtime.id,
    label: runtime.label,
    sessionId,
    userId,
    teamId,
    checkout,
    workspace,
    repository: options.repository,
    cwd: checkout?.path,
    actionCommand,
  }
}

type TerminalTarget = Awaited<ReturnType<typeof runtimeTerminalTarget>>

export async function verifyTerminalAction(target: TerminalTarget) {
  const current = await runtimeTerminalTarget(target.teamId, target.userId, target.sessionId, {
    projectOnly: true,
    repository: target.repository,
    expectedWorkspace: target.workspace,
    actionId: target.actionId,
    terminalId: target.terminalId,
    projectRevision: target.projectRevision,
  })

  if (
    current.runtimeId !== target.runtimeId ||
    current.cwd !== target.cwd ||
    current.actionCommand !== target.actionCommand
  )
    throw new Error('Project action changed')
}

export function watchTerminalAccess(
  target: TerminalTarget,
  isStopped: () => boolean,
  revoke: () => void,
) {
  let checking = false

  const checkAccess = async () => {
    if (checking || isStopped()) return
    checking = true
    try {
      const allowed = await runtimeTerminalTarget(target.teamId, target.userId, target.sessionId, {
        projectOnly: true,
        repository: target.repository,
        expectedWorkspace: target.workspace,
      })

      if (allowed.runtimeId !== target.runtimeId || allowed.checkout?.path !== target.cwd)
        throw new Error('Workspace changed')
    } catch {
      revoke()
    } finally {
      checking = false
    }
  }

  return setInterval(() => void checkAccess(), 30_000)
}
