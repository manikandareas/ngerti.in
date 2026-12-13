import { createHash } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { agentConversations } from '../db/shared'
import { getSessionBypass, rootsWithBypass } from '../auto-mode/store'
import { requireBoundProviderAccess, assertHarnessCanUseConnection, requireHarnessConnection } from '../providers'
import { currentPick } from '../thread-runtime'
import { runtimeMatchesProjectComputer } from './computer'
import { resolveProjectComputer } from './host'
import { requireProject } from './store'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'
import type { Project } from './store'
import type { AgentChatBody } from '@/routes/agent/types'

const changed = () =>
  new AppError(
    409,
    'project_bot_changed',
    'The selected Bot or its connection changed. Review the Bot before starting this Task.',
  )

const botScope = ({ ownerId, teamId }: ProjectScope) => ({
  userId: ownerId,
  teamId,
  avatar: { $exists: true },
  kind: { $ne: 'channel' as const },
  parentSessionId: { $exists: false },
  archivedAt: { $exists: false },
})
const botFields = {
  sessionId: 1,
  title: 1,
  runtimeId: 1,
  agentRuntime: 1,
  providerConnectionId: 1,
  initialSessionConfig: 1,
  'claudeCodePreview.runtimeDefaults': 1,
  'claudeCodePreview.forceNew': 1,
  'claudeCodePreview.sessionConfig': 1,
}

function option(bot: AgentConversation, bypass: boolean) {
  const profile = {
    id: bot.sessionId,
    name: bot.title,
    runtimeId: bot.runtimeId,
    agentRuntime: bot.agentRuntime ?? 'claude-code',
    providerConnectionId: bot.providerConnectionId,
    pick: currentPick(bot),
    permissionMode: bypass ? ('bypass' as const) : ('auto' as const),
  }

  return {
    ...profile,
    revision: createHash('sha256').update(JSON.stringify(profile)).digest('hex'),
  }
}

export async function projectBots(scope: ProjectScope, projectId: string) {
  const project = await requireProject(scope, projectId)

  if (project.archivedAt || project.unregisteredAt) throw changed()
  await resolveProjectComputer(scope, project.computer.deviceId, project.computer.ownerId)
  const bots = await agentConversations()
    .find(botScope(scope), { projection: botFields })
    .sort({ title: 1 })
    .toArray()
  const eligible = bots.filter((bot) =>
    runtimeMatchesProjectComputer(bot.runtimeId, project.computer),
  )
  const full = await rootsWithBypass(
    scope.ownerId,
    eligible.map((bot) => bot.sessionId),
  )

  return eligible.map((bot) => option(bot, full.has(bot.sessionId)))
}

export async function resolveTaskBot(scope: ProjectScope, project: Project, body: AgentChatBody) {
  const choice = body.codeBot

  if (!choice) return
  const bot = await agentConversations().findOne(
    { ...botScope(scope), sessionId: choice.id },
    { projection: botFields },
  )

  if (!bot || !runtimeMatchesProjectComputer(bot.runtimeId, project.computer)) throw changed()
  const selected = option(bot, await getSessionBypass(bot.sessionId, scope.ownerId))

  if (
    choice.revision !== selected.revision ||
    body.runtimeId !== selected.runtimeId ||
    body.agentRuntime !== selected.agentRuntime ||
    body.providerConnectionId !== selected.providerConnectionId ||
    body.credentialAccess !== undefined ||
    body.permissionMode !== selected.permissionMode
  )
    throw changed()
  requireHarnessConnection(selected.agentRuntime, selected.providerConnectionId)
  if (selected.providerConnectionId) {
    const { connection } = await requireBoundProviderAccess(
      scope.ownerId,
      scope.teamId,
      selected.providerConnectionId,
    )

    assertHarnessCanUseConnection(connection, selected.agentRuntime)
  }

  return {
    sessionId: bot.sessionId,
    ...(bot.providerConnectionId ? { providerConnectionId: bot.providerConnectionId } : {}),
  }
}

// The Task keeps its own native session. Bot credentials and permission mode
// come from the existing parent relationship, never from a snapshot of a DM.
export async function assertTaskBot(scope: ProjectScope, task: AgentConversation) {
  const expected = task.projectBot

  if (!expected) return
  if (task.parentSessionId !== expected.sessionId) throw changed()
  const bot = await agentConversations().findOne(
    { ...botScope(scope), sessionId: expected.sessionId },
    { projection: { providerConnectionId: 1 } },
  )

  if (
    !bot ||
    bot.providerConnectionId !== expected.providerConnectionId ||
    (task.providerConnectionId && task.providerConnectionId !== expected.providerConnectionId)
  )
    throw changed()
}
