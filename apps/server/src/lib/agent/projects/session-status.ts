import { controlRegistry, registry } from '@/lib/claude-code-preview/agent-chat-registry'
import { localRuntimeUrl, parseLocalRuntimeId } from '../devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { boundProviderConnectionId } from '../db/credential-source'
import { agentConversations } from '../db/shared'
import { requireDeviceAccess } from '../devices/box-access'
import { runtimePresenceStore } from '../devices/local-runtime/presence'
import { deviceStreamRefusal } from '../devices/local-runtime/socket'
import { withCostUsd } from '../model-pricing'
import { currentPick } from '../thread-runtime'
import { assertExpectedWorkspace } from './task-binding'
import type { ExpectedWorkspace } from './contracts'
import type { ProjectScope, ProjectComputer } from './host'

async function capabilities(scope: ProjectScope, computer: ProjectComputer, runtimeId?: string) {
  const { ownerId: actorId, teamId } = scope
  const { ownerId: userId, deviceId } = computer
  const unavailable = { exec: false, terminal: false, browser: false, attachments: null }
  const device = await requireDeviceAccess(actorId, teamId, deviceId, 'manage').catch(
    (error: unknown) => {
      if (error instanceof AppError && [403, 404].includes(error.status)) return null
      throw error
    },
  )

  if (!device || device.userId !== userId || !device.allowLocalExec)
    return { ...unavailable, state: 'access' as const }
  const presence = await runtimePresenceStore().get(userId, deviceId)

  if (!presence) return { ...unavailable, state: 'offline' as const }
  const available = (purpose: 'exec' | 'control' | 'projectBrowser' | 'attachments') =>
    !deviceStreamRefusal(presence.status, { userId, deviceId, actorId, teamId, purpose })
  const exec = available('exec')
  // Client headers can be arbitrary strings. Only surface a numeric build.
  const version = presence.client?.match(
    /^ngertiin-(?:desktop|cli)\/(\d{1,6}\.\d{1,6}\.\d{1,6})(?:$|[- ])/i,
  )?.[1]
  // Project PTYs use the runtime control channel. A generic localTerminal
  // stream does not advertise working directories or durable attachment.
  // An unopened channel stays unknown until its normal ACP handshake.
  const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined
  let terminal: boolean | null = false
  let attachments: boolean | null = presence.status?.localAttachments
    ? available('attachments')
    : null

  if (exec && available('control') && ref?.deviceId === deviceId && ref.userId === userId) {
    const endpoint = { url: localRuntimeUrl(ref, teamId, actorId), authKey: 'control' }

    attachments ??=
      controlRegistry.attachmentSupport(teamId, endpoint) ??
      registry.attachmentSupport(teamId, endpoint) ??
      null
    terminal =
      controlRegistry.terminalSupport(teamId, endpoint) ??
      registry.terminalSupport(teamId, endpoint) ??
      null
  }

  return {
    state: 'connected' as const,
    version,
    exec,
    terminal,
    attachments,
    browser: exec && available('projectBrowser'),
  }
}

// Never open or prepare a checkout for a status read. Usage remains readable while a host is away.
export async function projectSessionStatus(
  scope: ProjectScope,
  sessionId: string,
  expected: ExpectedWorkspace,
) {
  const task = await agentConversations().findOne(
    {
      sessionId,
      teamId: scope.teamId,
      userId: scope.ownerId,
      'workspace.projectId': { $exists: true },
    },
    {
      projection: {
        _id: 0,
        sessionId: 1,
        teamId: 1,
        userId: 1,
        parentSessionId: 1,
        providerConnectionId: 1,
        workspace: 1,
        runtimeId: 1,
        'claudeCodePreview.contextWindow': 1,
        'claudeCodePreview.forceNew': 1,
        'claudeCodePreview.sessionConfig': 1,
        'claudeCodePreview.runtimeDefaults': 1,
        initialSessionConfig: 1,
        tokenUsage: 1,
      },
    },
  )
  const workspace = task?.workspace

  if (!task || !workspace?.computer)
    throw new AppError(404, 'project_task_unavailable', 'Choose a Code task that you own.')
  const { path, workspaceId, computer } = workspace

  assertExpectedWorkspace({ path, workspaceId, computer }, expected)
  const [connection, host] = await Promise.all([
    boundProviderConnectionId(task),
    capabilities(scope, computer, task.runtimeId),
  ])
  const { model, fast, effort } = currentPick(task)

  return {
    revision: 1,
    host,
    pick: { model, fast, effort },
    runtimeId: task.runtimeId,
    billing: connection ? 'provider' : 'agent',
    inherited: !!connection && !task.providerConnectionId,
    contextWindow: task.claudeCodePreview?.forceNew
      ? undefined
      : task.claudeCodePreview?.contextWindow,
    usage: task.tokenUsage && withCostUsd(task.tokenUsage),
  }
}

// Advertise references only. Never mint a runtime token, return a schema or
// expose instructions, connection identifiers or credential hints to a client.
export async function projectSessionTools(
  scope: ProjectScope,
  sessionId: string,
  expected: ExpectedWorkspace,
) {
  const { teamId, ownerId: userId } = scope
  const task = await agentConversations().findOne(
    {
      sessionId,
      userId,
      teamId,
      'workspace.projectId': { $exists: true },
      archivedAt: { $exists: false },
    },
    { projection: { _id: 0, workspace: 1 } },
  )
  const workspace = task?.workspace

  if (!workspace?.computer)
    throw new AppError(404, 'project_task_unavailable', 'Choose a Code task that you own.')
  assertExpectedWorkspace({ ...workspace, computer: workspace.computer }, expected)
  const [{ resolvePreviewToolContext }, { previewToolModules }, { listSelectedCredentials }] =
    await Promise.all([
      import('@/lib/claude-code-preview/preview-tool-context-resolve'),
      import('@/lib/claude-code-preview/preview-tools'),
      import('@/lib/claude-code-preview/credential-listing'),
    ])
  const actor = { sessionId, userId }
  const [modules, connections] = await Promise.all([
    resolvePreviewToolContext({ ...actor, teamId }).then(previewToolModules),
    listSelectedCredentials(actor, teamId),
  ])
  const tools = modules.flatMap((module) =>
    module.definitions.flatMap((definition) => {
      const name = (definition as { name?: unknown })?.name

      return typeof name === 'string' && /^[a-zA-Z0-9_.-]{1,100}$/.test(name) ? [name] : []
    }),
  )

  return {
    tools: [...new Set(tools)].sort((a, b) => a.localeCompare(b)),
    connectors: connections
      .filter((item) => item.provider === 'composio')
      .map((item) => item.label),
  }
}
