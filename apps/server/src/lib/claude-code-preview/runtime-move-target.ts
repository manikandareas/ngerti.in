import { reviewMove, assertEquivalentMove } from './move-review'
import { bindingChanged } from './runtime-binding'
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
  revision?: string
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

  assertProjectMoveChoice(conversation, target.id, options.projectMove)

  if (target.status !== 'active')
    throw new AppError(409, 'runtime_unavailable', 'Choose an agent that is enabled.')
  // Only the conversation history moves: it reaches a freshly created inner
  // session as the plain-text preamble previewHistoryPreamble builds from the
  // stored transcript, so Claude Code ↔ Codex is just another move. Files stay
  // behind, since every conversation on a runtime shares its /workspace.
  const review = await reviewMove(conversation, target, userId)

  if (options.revision && options.revision !== review.revision) throw bindingChanged()
  if (conversation.runtimeId === target.id && !options.projectMove && review.impact.unchanged) {
    const workspace = conversation.workspace

    return {
      runtimeId: target.id,
      runtimeLabel: target.label,
      agentRuntime: target.provider,
      ...(workspace ? { workspace } : {}),
    }
  }
  if (conversation.runtimeId === target.id && !options.revision && !review.impact.unchanged)
    throw bindingChanged()
  if (options.grantComputerUse && target.local?.privateComputer)
    throw new AppError(
      409,
      'private_computer',
      'A private computer cannot be shared by moving a conversation.',
    )
  const checkBilling = async (task: AgentConversation) => {
    const current = await requireRuntimeInstance(teamId, target.id, userId)
    const checked = await reviewMove(task, current, userId)

    if (checked.revision !== review.revision) throw bindingChanged()
    if (options.reason || options.by?.via === 'update_thread')
      await assertEquivalentMove(task, current)
    if (current.kind === 'local')
      await resolveLocalRuntimeEndpoint(
        teamId,
        current.id,
        userId,
        'transport',
        undefined,
        checked.connectionId,
      )
  }

  if (options.reason || options.by?.via === 'update_thread')
    await assertEquivalentMove(conversation, target)
  const endpoints = await resolveTeamRuntimeEndpoints(teamId, target.provider)
  const development = developmentRuntimeEndpoint(target.provider)

  if (development) endpoints.push(development)
  if (target.kind === 'local')
    endpoints.push(
      await resolveLocalRuntimeEndpoint(
        teamId,
        target.id,
        userId,
        'transport',
        undefined,
        review.connectionId,
      ),
    )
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
      settingsRevision: conversation.settingsRevision ?? { $exists: false },
      runtimeBinding: conversation.runtimeBinding ?? { $exists: false },
      providerConnectionId: conversation.providerConnectionId ?? { $exists: false },
      parentSessionId: conversation.parentSessionId ?? { $exists: false },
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

  return { teamId, ownerId, provider, target, review, checkBilling, token }
}
