import { boundProviderConnectionId } from '@/lib/agent/db/credential-source'
import { requireBoundProviderAccess, assertHarnessCanUseConnection, requireHarnessConnection } from '@/lib/agent/providers'
import { randomUUID } from 'node:crypto'

import {
  assertProjectMoveChoice,
  committedProjectMove,
  prepareProjectRuntimeMove,
} from '@/lib/agent/projects/runtime-move'
import { assertTaskIdle } from '@/lib/agent/projects/task-idle'
import type { ProjectMoveInput } from '@/lib/agent/projects/contracts'

import { conversationParticipantIds } from '@/lib/agent/db/participants'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { agentConversations } from '@/lib/agent/db/shared'
import { deliverWaitingAnswers } from '@/lib/agent/deliver-waiting-answers'
import { computerUseGap } from '@/lib/agent/devices/conversation-computer'
import { addTeamUse } from '@/lib/agent/devices/device-grants'
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { sessionsByConversation } from './agent-chat-registry'
import { lastFailedPrompt, resendFailedPrompt } from './failed-turn-retry'
import { resolveLocalRuntimeEndpoint } from './local-runtime-catalog'
import { developmentRuntimeEndpoint, requireRuntimeInstance } from './runtime-catalog'
import { runtimeModelCatalog } from './runtime-models'
import { runtimeProvider } from './runtime-provider'
import { resolveTeamRuntimeEndpoints } from './runtime-registry'
import { reclaimSessionHome } from './runtime-session-home'
import { offeredSessionConfig } from './session-config-catalog'
import { storedPick } from './session-config-options'

import type { FailedPrompt } from './failed-turn-retry'
import type { SettingsChangeBy } from '@/lib/agent/db/settings-history'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeFallbackReason } from '@/lib/agent/db/timeline-events'
import type { ClientSession } from 'mongodb'

/** Participants who would lose reply on the runtime being considered. */
export function runtimeMoveComputerGap(
  conversation: AgentConversation,
  userId: string,
  runtimeId: string,
) {
  const people = conversationParticipantIds(conversation).filter((id) => id !== conversation.userId)

  return computerUseGap({ ...conversation, runtimeId }, userId, people)
}

export async function moveConversationRuntime(
  conversation: AgentConversation,
  targetId: string,
  userId: string,
  /** A fallback names its reason; `claimed` when the caller already holds the session's run claim.
   *  `by` names who asked and from where; absent, the owner moved it, or a fallback did. */
  options: {
    reason?: RuntimeFallbackReason
    claimed?: boolean
    by?: SettingsChangeBy
    grantComputerUse?: boolean
    projectMove?: ProjectMoveInput
  } = {},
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
  let release: (() => void) | null = null
  let retry: FailedPrompt | null | undefined
  let projectMove: Awaited<ReturnType<typeof prepareProjectRuntimeMove>>

  try {
    release = options.claimed
      ? () => {}
      : await claimAgentRunForSession(ownerId, conversation.sessionId, true)
    if (!release)
      throw new AppError(
        409,
        'conversation_busy',
        'Wait for the current response to finish before moving this conversation.',
      )
    const latestTarget = await requireRuntimeInstance(teamId, target.id, userId)

    if (latestTarget.status !== 'active')
      throw new AppError(
        409,
        'runtime_unavailable',
        'The destination was disabled during the move. Choose another agent and retry.',
      )
    const latest = await agentConversations().findOne({
      sessionId: conversation.sessionId,
      teamId,
      userId: ownerId,
      'runtimeOperation.token': token,
    })

    if (!latest)
      throw new AppError(409, 'runtime_move_conflict', 'The conversation changed before the move.')
    const assertContinue = async () => {
      const held = await agentConversations().findOne(
        {
          sessionId: conversation.sessionId,
          teamId,
          userId: ownerId,
          'runtimeOperation.token': token,
          'runtimeOperation.expiresAt': { $gt: new Date() },
        },
        { projection: { _id: 1 } },
      )

      if (!held)
        throw new AppError(409, 'runtime_move_conflict', 'The runtime move is no longer owned.')
    }

    projectMove = await prepareProjectRuntimeMove(
      latest,
      target.id,
      options.projectMove,
      assertContinue,
    )
    // A cross-Computer move carries history only. Do not automatically replay
    // a failed prompt whose files or effects may belong to the old checkout.
    retry =
      options.reason || crossing || latest.workspace?.projectId
        ? null
        : await lastFailedPrompt(conversation.sessionId, ownerId)
    const sourceUrl = latest.claudeCodePreview?.runtimeUrl
    const saved = latest?.claudeCodePreview
      ? storedPick(latest.claudeCodePreview)
      : latest?.initialSessionConfig
    // The choices the destination still offers, and its own effort and fast
    // where none is, so the moved Task never runs on a level nobody sees.
    // Another provider's ids mean nothing there: its choices start over.
    const sameProvider = target.provider === provider
    const connectionId = target.provider === 'muse-code' ? await boundProviderConnectionId(latest) : undefined
    const pick = await offeredSessionConfig(
      (model) => runtimeModelCatalog(teamId, target.id, model, userId, connectionId),
      (sameProvider && saved) || {},
    ).then(
      ({ kept }) => kept,
      () => (sameProvider ? (saved ?? {}) : undefined),
    )
    const by: SettingsChangeBy = {
      ...(options.by ??
        (options.reason
          ? { actorId: 'system', via: 'runtime_fallback', reason: options.reason }
          : { actorId: userId, via: 'runtime_move' })),
      ...(retry ? { retrying: true as const } : {}),
    }

    if (projectMove) {
      await projectMove.assertHeld()
      await assertTaskIdle(latest)
      await checkBilling(latest)
      const currentTarget = await requireRuntimeInstance(teamId, target.id, userId)

      if (currentTarget.status !== 'active')
        throw new AppError(409, 'runtime_unavailable', 'The destination agent was disabled.')
      if (currentTarget.kind === 'local')
        await resolveLocalRuntimeEndpoint(teamId, target.id, userId, 'transport')
    }
    const commit = async (session?: ClientSession) => {
      const result = await updateConversationSettings(
        {
          sessionId: conversation.sessionId,
          teamId,
          userId: ownerId,
          'runtimeOperation.token': token,
          'runtimeOperation.expiresAt': { $gt: new Date() },
        },
        {
          $set: {
            ...(pick ? { initialSessionConfig: pick } : {}),
            runtimeId: target.id,
            runtimeLabel: target.label,
            agentRuntime: target.provider,
            ...(projectMove ? { workspace: projectMove.workspace } : {}),
            ...(projectMove?.crossing ? { lastActiveAt: new Date() } : {}),
            runtimeMigration: {
              fromRuntimeId: conversation.runtimeId,
              toRuntimeId: target.id,
              movedAt: new Date(),
              movedBy: userId,
            },
          },
          ...(sourceUrl ? { $addToSet: { previousRuntimeUrls: sourceUrl } } : {}),
          ...(projectMove?.crossing
            ? {
                $push: { workspaceHistory: { workspace: projectMove.source, movedAt: new Date() } },
              }
            : {}),
          // A move leaves the conversation exactly where a brand-new one starts:
          // no session anywhere. It used to mint `openabSessionId: randomUUID()`
          // with forceNew, but that id is not in the runtime's namespace, and
          // every path that reads the attachment before the next prompt handed it
          // to the runtime and got "Invalid sessionId" — a 500 on /agent/chat and
          // on model-config. Clearing it means the first prompt creates the
          // session. Same-provider choices seed that session; another provider
          // starts from its own choices instead of inheriting incompatible ids.
          $unset: {
            runtimeOperation: '',
            claudeCodePreviewContext: '',
            claudeCodePreview: '',
            ...(pick ? {} : { initialSessionConfig: '' }),
          },
        },
        by,
        session,
      )

      if (!result.matchedCount)
        throw new AppError(
          409,
          'runtime_move_conflict',
          'The conversation changed before the move completed. Refresh and retry.',
        )
      if (projectMove?.crossing) await projectMove.commitReceipt(session)
      if (session && options.grantComputerUse) {
        const moved = await agentConversations().findOne(
          { sessionId: conversation.sessionId, teamId, userId: ownerId },
          { session },
        )

        if (!moved) throw new AppError(404, 'not_found', 'Conversation not found')
        const gap = await runtimeMoveComputerGap(moved, userId, target.id)

        if (!gap) return
        if (!gap.computer || !gap.canGrant)
          throw new AppError(
            403,
            'computer_manage_required',
            'Only the owner or a manager of that computer can give teammates use of it.',
            { userIds: gap.needing },
          )
        const by = { actorUserId: userId, via: 'conversation_move' as const }

        if (!(await addTeamUse(gap.computer, teamId, gap.needing, by, session)))
          throw new AppError(404, 'device_not_found', 'Device is not available')
      }
    }

    if (options.grantComputerUse || projectMove?.crossing) await withTransaction(commit)
    else await commit()
    closeMovedSession(teamId, conversation.sessionId)
  } finally {
    try {
      await projectMove?.release()
    } catch (error) {
      logError('agent.project_move.checkout_release_failed', error, {
        session_id: conversation.sessionId,
      })
    } finally {
      release?.()
    }
    await agentConversations().updateOne(
      { sessionId: conversation.sessionId, teamId, 'runtimeOperation.token': token },
      { $unset: { runtimeOperation: '' } },
    )
  }
  if (retry) resendFailedPrompt(conversation.sessionId, retry)
  void deliverWaitingAnswers(conversation.sessionId)

  return {
    runtimeId: target.id,
    runtimeLabel: target.label,
    agentRuntime: target.provider,
    ...(projectMove ? { workspace: projectMove.workspace } : {}),
  }
}

/**
 * The old runtime keeps an idle session for hours so it can be resumed, and a
 * moved one never is: end it there, then remove the home it leaves on another
 * computer. Best effort, since the move is already done; the hourly reclaim
 * sweep retries a home still in use, and the runtime's idle sweep frees the rest.
 */
export function closeMovedSession(teamId: string, conversationId: string) {
  const key = `${teamId}:${conversationId}`
  const session = sessionsByConversation.get(key)

  session?.stopObserving?.()
  sessionsByConversation.delete(key)
  void (session?.client.closeSession(session.openabSessionId) ?? Promise.resolve())
    .catch(() => {})
    .then(() => reclaimSessionHome(conversationId))
    .catch(() => {})
}
