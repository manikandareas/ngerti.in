import { chatBlock } from '@/lib/claude-code-preview/chat-eligibility'
import {
  requireRuntimeInstance,
  withRuntimeReadiness,
} from '@/lib/claude-code-preview/runtime-catalog'
import { randomUUID } from 'node:crypto'
import { codeLaunch } from '@/lib/agent/projects/code-launch'
import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { boundProviderConnectionId as boundProviderConnectionIdOf } from '@/lib/agent/db/credential-source'
import {
  assertHarnessCanUseConnection,
  requireHarnessConnection,
  providerAccessRevoked,
  requireBoundProviderAccess,
  requireProviderAccess,
} from '@/lib/agent/providers'
import { AppError } from '@/lib/errors'
import { resolveChatConversation } from './chat-conversation'
import { shouldInitializePermissionMode } from './chat-permission-mode'
import { validateChatBody } from './chat-validate'
import { agentRunKey, agentRuns } from './run-registry'
import { streamAgentRunResponse } from './run-stream'
import { queuedChatReply } from './session-queue-turn'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'
import type { AgentChatBody } from './types'
import type { Context } from 'hono'
import type { AuthVariables } from '@/middleware/auth'

export async function resolveChatLaunch(
  c: Context<{ Variables: AuthVariables }>,
  prepared?: AgentChatBody,
) {
  const userId = c.get('userId')
  const requestId = c.get('requestId') ?? randomUUID()
  const locale = c.req.header('X-Atlas-Locale') ?? 'en-US'
  const body =
    prepared ??
    (await c.req.json<AgentChatBody>().catch(() => {
      throw new AppError(400, 'invalid_request', 'The request body is not valid JSON')
    }))
  const { id } = body
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.teamId))

  validateChatBody(body)
  const streamId = body.streamId?.trim() || randomUUID()
  const localToolsEnabled = body.clientCapabilities?.localTools === true
  const conversationForResume = await resolveChatConversation(body, userId, teamId)

  if (conversationForResume?.projectFork?.state === 'copying')
    throw new AppError(409, 'project_fork_preparing', 'Wait for the fork history to be copied.')
  const runOwnerUserId = conversationForResume?.userId ?? userId

  const requestedRuntimeId = body.runtimeId
  const pickedProviderConnectionId = body.providerConnectionId?.trim()
  const storedConnection =
    !body.resume && conversationForResume
      ? await boundProviderConnectionIdOf(conversationForResume)
      : undefined

  if (
    !body.resume &&
    conversationForResume &&
    ((pickedProviderConnectionId && pickedProviderConnectionId !== storedConnection) ||
      (requestedRuntimeId &&
        conversationForResume.runtimeId &&
        requestedRuntimeId !== conversationForResume.runtimeId))
  )
    throw new AppError(
      409,
      'runtime_changed',
      'This chat changed. Review its account before sending.',
    )
  const boundProviderConnectionId = storedConnection ?? pickedProviderConnectionId
  const newWorkspace = !body.resume && body.workspace && !conversationForResume?.workspace

  async function checkConnection(conversation: typeof conversationForResume) {
    const local = requestedRuntimeId ? parseLocalRuntimeId(requestedRuntimeId) : undefined

    if (local && body.agentRuntime && local.provider !== body.agentRuntime)
      throw new AppError(
        409,
        'runtime_provider_mismatch',
        'Choose the agent on this computer again.',
      )
    const harness = local?.provider ?? body.agentRuntime ?? conversation?.agentRuntime

    requireHarnessConnection(harness, boundProviderConnectionId)
    if (boundProviderConnectionId && !teamId) throw providerAccessRevoked()
    const source =
      boundProviderConnectionId && teamId
        ? await (pickedProviderConnectionId
            ? requireProviderAccess(userId, teamId, boundProviderConnectionId, 'use')
            : requireBoundProviderAccess(userId, teamId, boundProviderConnectionId))
        : undefined

    if (source && harness) assertHarnessCanUseConnection(source.connection, harness)

    // Re-read the requested placement before creating a standalone chat. Bound chats and
    // project launches have their own recovery and checkout validation.
    if (!conversation && teamId && !requestedRuntimeId && (harness === 'pi' || source))
      throw new AppError(409, 'runtime_required', 'Choose the computer for this account.')
    if (!conversation && !body.workspace?.projectId && teamId && requestedRuntimeId) {
      const [instance] = await withRuntimeReadiness(teamId, [
        await requireRuntimeInstance(teamId, requestedRuntimeId, userId),
      ])

      if (!instance || (harness && instance.provider !== harness))
        throw new AppError(409, 'runtime_provider_mismatch', 'Choose the account again.')
      const reason = chatBlock(instance, 'workspace', source && { ...source, canUse: true })

      if (reason)
        throw new AppError(409, reason, 'This account is unavailable. Check the connection.')
      const model = body.initialSessionConfig?.model

      if (model && source?.connection.limits?.allowedModels?.length) {
        const { piModelChoices, museModelChoices } =
          await import('@/lib/claude-code-preview/runtime-models')
        const { provider, limits } = source.connection
        const offered =
          provider === 'muse-code'
            ? museModelChoices({ models: [] }, limits?.allowedModels)
            : piModelChoices({ models: [] }, provider, limits?.allowedModels)

        if (!offered.models.some((item) => item.id === model))
          throw new AppError(
            409,
            'provider_model_denied',
            'Choose an allowed model for this account.',
          )
      }
    }
  }

  // An invalid first selection must not reserve a launch ID, bind a checkout or save a turn.
  // A replay can still attach to an already accepted run without granting a new turn.
  if (newWorkspace) await checkConnection(conversationForResume)

  let projectBot: import('@/lib/agent/db').AgentConversation['projectBot']
  let launch: Awaited<ReturnType<typeof codeLaunch>> | undefined

  if (conversationForResume?.projectRecoveryId)
    throw new AppError(
      409,
      'project_history_recovery',
      'Resolve the unfinished rewind before sending.',
    )
  if (!body.resume && (body.workspace?.projectId || conversationForResume?.workspace?.projectId)) {
    const bound = conversationForResume?.workspace
    const projectId = bound?.projectId ?? body.workspace?.projectId

    if (
      !teamId ||
      !projectId ||
      conversationForResume?.archivedAt ||
      conversationForResume?.memberArchivedAt?.[userId]
    )
      throw new AppError(409, 'project_task_unavailable', 'Restore this task before sending.')
    if (
      body.workspace &&
      (body.workspace.scratch ||
        !body.workspace.projectId ||
        (bound?.projectId && bound.projectId !== body.workspace.projectId))
    )
      throw new AppError(
        409,
        'project_binding_conflict',
        'This task belongs to a different checkout.',
      )
    const { requireProject } = await import('@/lib/agent/projects/store')
    const project = await requireProject({ teamId, ownerId: runOwnerUserId }, projectId)

    if (project.archivedAt || project.unregisteredAt)
      throw new AppError(409, 'project_archived', 'Restore this project before sending.')
    if (
      body.workspace &&
      (body.workspace.path !== project.rootPath ||
        (body.workspace.projectRevision !== undefined &&
          body.workspace.projectRevision !== project.revision))
    )
      throw new AppError(
        409,
        'project_binding_conflict',
        'Project changed. Review the checkout before sending.',
      )
    const followup =
      prepared && !body.workspace && bound?.workspaceId
        ? { projectId, workspaceId: bound.workspaceId }
        : undefined

    if ((body.launchIntent === 'code' && body.workspace) || followup) {
      if (runOwnerUserId !== userId)
        throw new AppError(403, 'not_owner', 'Only the owner can launch this task.')
      launch = await codeLaunch(
        body,
        userId,
        teamId,
        streamId,
        project.revision,
        !!bound?.projectId,
        followup,
      )
      if (launch.accepted) {
        if (launch.accepted === 'preparing') return c.json({ status: 'preparing' }, 202)
        const prior = agentRuns.get(agentRunKey(runOwnerUserId, streamId))

        if (!prepared && prior?.sessionId === id)
          return streamAgentRunResponse(prior, body.resumeFrom)
        if (launch.accepted === 'queued')
          return queuedChatReply(body, { status: 'queued', streamId })

        return c.json({ status: 'accepted', streamId, sessionId: id }, 202)
      }
    }
    if (body.codeBot || conversationForResume?.projectBot) {
      const { resolveTaskBot, assertTaskBot } = await import('@/lib/agent/projects/task-bots')
      const scope = { teamId, ownerId: runOwnerUserId }

      if (conversationForResume?.projectBot) {
        await assertTaskBot(scope, conversationForResume)
        if (
          body.providerConnectionId !== undefined &&
          body.providerConnectionId !== conversationForResume.projectBot.providerConnectionId
        )
          throw new AppError(409, 'project_bot_changed', 'Use the connection selected on this Bot.')
      }
      if (body.codeBot) projectBot = await resolveTaskBot(scope, project, body)
    }
    if (body.launchIntent === 'code' && body.initialSessionConfig && body.runtimeId) {
      const { verifyProjectModel } = await import('@/lib/agent/projects/attempt-selection')

      await verifyProjectModel(
        { teamId, ownerId: runOwnerUserId },
        body.runtimeId,
        body.initialSessionConfig,
        boundProviderConnectionId,
      )
    }
    if (bound?.projectId && body.runtimeId && body.runtimeId !== bound.runtimeId)
      throw new AppError(409, 'project_runtime_conflict', 'Select the agent bound to this task.')
  }
  if (
    !projectBot &&
    runOwnerUserId === userId &&
    shouldInitializePermissionMode(body, conversationForResume)
  ) {
    await initializeSessionBypass(id, userId, body.permissionMode === 'bypass')
  }

  return {
    userId,
    requestId,
    locale,
    body,
    id,
    teamId,
    streamId,
    localToolsEnabled,
    conversationForResume,
    runOwnerUserId,
    requestedRuntimeId,
    boundProviderConnectionId,
    newWorkspace,
    checkConnection,
    projectBot,
    launch,
  }
}
