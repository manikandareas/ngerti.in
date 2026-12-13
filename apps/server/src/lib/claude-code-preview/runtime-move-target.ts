import { boundProviderConnectionId } from '@/lib/agent/db/credential-source'
import {
  requireBoundProviderAccess,
  assertHarnessCanUseConnection,
  requireHarnessConnection,
} from '@/lib/agent/providers'
import { randomUUID } from 'node:crypto'
import { assertProjectMoveChoice, committedProjectMove } from '@/lib/agent/projects/runtime-move'
import type { ProjectMoveInput } from '@/lib/agent/projects/contracts'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { resolveLocalRuntimeEndpoint } from './local-runtime-catalog'
import { developmentRuntimeEndpoint, requireRuntimeInstance } from './runtime-catalog'
import { runtimeProvider } from './runtime-provider'
import { resolveTeamRuntimeEndpoints } from './runtime-registry'
import type { SettingsChangeBy } from '@/lib/agent/db/settings-history'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeFallbackReason } from '@/lib/agent/db/timeline-events'

export type RuntimeMoveOptions = {
  reason?: RuntimeFallbackReason
  claimed?: boolean
  by?: SettingsChangeBy
  grantComputerUse?: boolean
  projectMove?: ProjectMoveInput
}

export async function prepareRuntimeMove(
  conversation: AgentConversation,
  targetId: string,
  userId: string,
  options: RuntimeMoveOptions = {},
) {
  const teamId = conversation.teamId
  const ownerId = conversation.userId

  if (!teamId || conversation.userId !== userId)
    throw new AppError(403, 'conversation_read_only', 'Only the conversation owner can move it.')
  if (conversation.projectRecoveryId)
    throw new AppError(
      409,
      'project_history_recovery',
      'Resolve the unfinished rewind before moving this task.',
    )
  if (
    options.projectMove &&
    conversation.runtimeId === targetId &&
    (!options.projectMove.sourceWorkspaceId ||
      options.projectMove.sourceWorkspaceId !== conversation.workspace?.workspaceId)
  ) {
    const workspace = await committedProjectMove(conversation, targetId, options.projectMove)
    const provider = runtimeProvider(conversation.agentRuntime)

    return {
      runtimeId: targetId,
      runtimeLabel: conversation.runtimeLabel ?? targetId,
      agentRuntime: provider,
      workspace,
    }
  }
  const provider = runtimeProvider(conversation.agentRuntime)
  const target = await requireRuntimeInstance(teamId, targetId, userId)
  const crossing = assertProjectMoveChoice(conversation, target.id, options.projectMove)

  if (target.status !== 'active')
    throw new AppError(409, 'runtime_unavailable', 'Choose an agent that is enabled.')
  // Only the conversation history moves: it reaches a freshly created inner
  // session as the plain-text preamble previewHistoryPreamble builds from the
  // stored transcript, so Claude Code ↔ Codex is just another move. Files stay
  // behind, since every conversation on a runtime shares its /workspace.
  if (conversation.runtimeId === target.id && !options.projectMove) {
    const workspace = conversation.workspace

    return {
      runtimeId: target.id,
      runtimeLabel: target.label,
      agentRuntime: target.provider,
      ...(workspace ? { workspace } : {}),
    }
  }
  const checkBilling = async (task: AgentConversation) => {
    if (!task.workspace?.projectId) return
    const connectionId = await boundProviderConnectionId(task)

    requireHarnessConnection(target.provider, connectionId)

    if (connectionId) {
      const { connection } = await requireBoundProviderAccess(userId, teamId, connectionId)

      assertHarnessCanUseConnection(connection, target.provider)
    } else if (target.local?.signedIn === false) {
      throw new AppError(
        409,
        'runtime_sign_in_required',
        'Sign in on the destination Computer before moving this Task.',
      )
    }
  }

  await checkBilling(conversation)
  const endpoints = await resolveTeamRuntimeEndpoints(teamId, target.provider)
  const development = developmentRuntimeEndpoint(target.provider)

  if (development) endpoints.push(development)
  if (target.kind === 'local')
    endpoints.push(await resolveLocalRuntimeEndpoint(teamId, target.id, userId, 'transport'))
  const endpoint = endpoints.find((entry) => entry.runtimeId === target.id)

  if (!endpoint)
    throw new AppError(409, 'runtime_starting', 'The destination agent is not ready yet.')
  const token = randomUUID()
  const locked = await agentConversations().updateOne(
    {
      sessionId: conversation.sessionId,
      teamId,
      userId: ownerId,
      runtimeId: conversation.runtimeId ?? { $exists: false },
      projectRecoveryId: { $exists: false },
      $or: [
        { runtimeOperation: { $exists: false } },
        { 'runtimeOperation.expiresAt': { $lte: new Date() } },
      ],
    },
    { $set: { runtimeOperation: { token, expiresAt: new Date(Date.now() + 10 * 60_000) } } },
  )

  if (!locked.matchedCount)
    throw new AppError(
      409,
      'runtime_moving',
      'This conversation changed or is already being moved. Refresh and try again.',
    )

  return { teamId, ownerId, provider, target, crossing, checkBilling, token }
}
