import { randomUUID } from 'node:crypto'

import { codeLaunch } from '@/lib/agent/projects/code-launch'
import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations } from '@/lib/agent/db'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { boundProviderConnectionId as boundProviderConnectionIdOf } from '@/lib/agent/db/credential-source'
import {
  beginProjectPreparation,
  projectPreparationIsPending,
} from '@/lib/agent/projects/preparation'
import {
  assertHarnessCanUseConnection,
  requireHarnessConnection,
  providerAccessRevoked,
  requireBoundProviderAccess,
  requireProviderAccess,
} from '@/lib/agent/providers'
import { startTraceSpan } from '@/lib/agent/tracing'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import { signNgertiinToken } from '@/lib/identity'
import { logEvent } from '@/lib/observability'
import { requestClient } from '@/lib/request-origin'

import { resolveChatConversation } from './chat-conversation'
import { isFirstTurn, shouldInitializePermissionMode } from './chat-permission-mode'
import { launchAcceptedChatTurn, persistAppTurn } from './chat-post-run'
import { awaitAdoptedPreviewRun, resolvePreviewWaitFromChat } from './chat-preview-resume'
import { handleExistingRun, resumeFromRedisOrThrow } from './chat-resume'
import { buildSlackBoundTurnPlan, findSlackBoundThread } from './chat-slack-bound'
import { acceptClientTail, validateChatBody } from './chat-validate'
import { resolveAgentCredentialAccess } from './credential-resolve'
import { agent } from './router'
import { agentRunKey, agentRuns, claimAgentRunForSession, createAgentRun } from './run-registry'
import { streamAgentRunResponse } from './run-stream'
import { admitRuntimeChat } from './runtime-chat-admission'
import { isQueued, queuedReply, queueForWaitingRuntime } from './session-queue-share-approval'
import { queueForSignIn } from './session-queue-sign-in'
import { admitQueueableChat, queuedChatContext, queuedChatReply } from './session-queue-turn'
import { readTeamIdCandidate, resolveVerifiedTeamId, sanitizeKubeContextHeader } from './team-scope'
import { getFirstUserMessage, persistAcceptedConversationTurn } from './transcript'
import { acceptAgentRun } from './turn-start-frame'

import type { AgentChatBody, AgentRunTrace, InternalChatCtx } from './types'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'

import type { Context } from 'hono'
import type { AuthVariables } from '@/middleware/auth'

agent.post('/chat', (c) => postAgentChat(c))

/** Account-owned launches reuse chat admission and lifecycle, including the durable first-send receipt. */
export async function postAgentChat(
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
  let conversationForResume = await resolveChatConversation(body, userId, teamId)

  if (conversationForResume?.projectFork?.state === 'copying')
    throw new AppError(409, 'project_fork_preparing', 'Wait for the fork history to be copied.')
  const runOwnerUserId = conversationForResume?.userId ?? userId

  const requestedRuntimeId = body.runtimeId
  const pickedProviderConnectionId = body.providerConnectionId?.trim()
  const boundProviderConnectionId =
    pickedProviderConnectionId ||
    (!body.resume && conversationForResume
      ? await boundProviderConnectionIdOf(conversationForResume)
      : undefined)
  const newWorkspace = !body.resume && body.workspace && !conversationForResume?.workspace

  async function checkConnection() {
    const local = requestedRuntimeId ? parseLocalRuntimeId(requestedRuntimeId) : undefined

    if (local && body.agentRuntime && local.provider !== body.agentRuntime)
      throw new AppError(409, 'runtime_provider_mismatch', 'Choose the agent on this computer again.')
    const harness = local?.provider ?? body.agentRuntime ?? conversationForResume?.agentRuntime

    requireHarnessConnection(harness, boundProviderConnectionId)
    if (!boundProviderConnectionId) return
    if (!teamId) throw providerAccessRevoked()
    const { connection } = pickedProviderConnectionId
      ? await requireProviderAccess(userId, teamId, boundProviderConnectionId, 'use')
      : await requireBoundProviderAccess(userId, teamId, boundProviderConnectionId)

    if (harness) assertHarnessCanUseConnection(connection, harness)
  }

  // An invalid first selection must not reserve a launch ID, bind a checkout or save a turn.
  // A replay can still attach to an already accepted run without granting a new turn.
  if (newWorkspace) await checkConnection()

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
  const readOnlyResume = body.resume === true && runOwnerUserId !== userId
  // Resolve Slack binding alongside attribution.
  const clientViewPromise = acceptClientTail(
    body,
    id,
    runOwnerUserId,
    conversationForResume,
    userId,
    c.req.header('X-Ngertiin-Device-Id')?.trim() || undefined,
    c.get('cliToken'),
    teamId,
  )
  const slackThread =
    !body.resume && conversationForResume
      ? await findSlackBoundThread(id, conversationForResume.metadata?.source)
      : null
  const clientView = await clientViewPromise

  if ((body.workspace?.projectId || body.workspace?.scratch) && !body.resume) {
    if (
      !teamId ||
      !body.runtimeId ||
      runOwnerUserId !== userId ||
      (!isFirstTurn(body, conversationForResume) &&
        !(body.workspace.projectId
          ? conversationForResume?.workspace?.projectId === body.workspace.projectId
          : conversationForResume?.workspace?.scratchId))
    )
      throw new AppError(
        409,
        'project_binding_conflict',
        'Choose a project and agent before starting a task.',
      )
    const { bindProjectTask, bindScratchTask } = await import('@/lib/agent/projects/task-binding')
    const binding = {
      scope: { teamId, ownerId: userId },
      sessionId: id,
      runtimeId: body.runtimeId,
      firstMessage: getFirstUserMessage(clientView),
      locale,
      existing: conversationForResume,
    }

    if (launch && !(await launch.prepare())) return c.json({ status: 'preparing' }, 202)
    try {
      conversationForResume = body.workspace.projectId
        ? await bindProjectTask({
            ...binding,
            projectBot,
            projectId: body.workspace.projectId,
            selection: body.workspace.selection,
          })
        : await bindScratchTask(binding)
    } finally {
      await launch?.bound()
    }
  }

  const boundWorkspace = conversationForResume?.workspace

  if (!body.resume && teamId && boundWorkspace?.projectId && boundWorkspace.workspaceId) {
    const { requireProjectWorkspace } = await import('@/lib/agent/projects/workspaces')
    const row = await requireProjectWorkspace(
      { teamId, ownerId: runOwnerUserId },
      boundWorkspace.projectId,
      boundWorkspace.workspaceId,
    )

    if (row.retention)
      throw new AppError(
        409,
        'project_workspace_retained',
        'Recreate the retained workspace before sending another message.',
      )
  }

  if (
    !body.resume &&
    (conversationForResume?.workspace?.workspaceId ||
      conversationForResume?.workspace?.scratchId) &&
    conversationForResume.workspace.state !== 'ready'
  ) {
    if (!teamId || runOwnerUserId !== userId)
      throw new AppError(
        409,
        'project_workspace_not_ready',
        'The task owner must prepare the workspace.',
      )
    const { prepareProjectTask } = await import('@/lib/agent/projects/task-binding')
    const preparation = await beginProjectPreparation(
      { teamId, ownerId: userId },
      id,
      streamId,
    ).catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'project_preparation_pending') return null
      throw error
    })

    if (!preparation) return c.json({ status: 'preparing' }, 202)
    try {
      await persistAcceptedConversationTurn({
        sessionId: id,
        userId,
        teamId,
        messages: clientView,
        firstMessage: getFirstUserMessage(clientView),
        locale,
        credentialAccess: undefined,
        source: 'app',
        agentRuntime: body.agentRuntime,
        runtimeId: conversationForResume.runtimeId,
      })
      conversationForResume = await prepareProjectTask(
        { teamId, ownerId: userId },
        conversationForResume,
        preparation.assertContinue,
        true,
      )
      await preparation.ready()
    } catch (error) {
      if (error instanceof AppError && error.code === 'project_preparation_pending') {
        try {
          await preparation.pending()

          return c.json({ status: 'preparing' }, 202)
        } catch (pendingError) {
          await preparation.failed(pendingError)
        }
      }
      await preparation.failed(error)
    }
  }

  const kubeContext = sanitizeKubeContextHeader(c.req.header('X-Atlas-Kube-Context'))
  const requestedCredentialAccess =
    body.credentialAccess !== undefined && !readOnlyResume && runOwnerUserId === userId
      ? await resolveAgentCredentialAccess({
          teamId,
          userId,
          selection: body.credentialAccess,
          stored: conversationForResume?.credentialAccess,
          kubeContext,
        })
      : null
  const runKey = agentRunKey(runOwnerUserId, streamId)
  const existingRun = agentRuns.get(runKey)
  const resumeParams = {
    requestId,
    userId,
    runOwnerUserId,
    sessionId: id,
    teamId,
    streamId,
    body,
    readOnlyResume,
    conversation: conversationForResume,
    clientView,
    credentialAccess: requestedCredentialAccess?.access,
    context: queuedChatContext(c, locale, body, kubeContext),
  }

  if (existingRun) {
    const attached = handleExistingRun(existingRun, resumeParams)

    if (attached) return attached
  }
  if (body.resume) {
    if (
      teamId &&
      runOwnerUserId === userId &&
      conversationForResume?.workspace?.state === 'preparing' &&
      (await projectPreparationIsPending({ teamId, ownerId: userId }, id, streamId))
    )
      return c.json({ status: 'preparing' }, 202)

    return await resumeFromRedisOrThrow(resumeParams)
  }
  if (
    conversationForResume?.projectOrganization?.settledAt ||
    conversationForResume?.projectOrganization?.snoozedUntil
  ) {
    await agentConversations().updateOne(
      { sessionId: id, userId: runOwnerUserId, teamId },
      {
        $set: {
          'projectOrganization.settledAt': null,
          'projectOrganization.snoozedUntil': null,
          'projectOrganization.settlementStatus': 'ready',
        },
        $inc: { 'projectOrganization.revision': 1 },
        $unset: { projectSettlementActions: '' },
      },
    )
  }
  if (!newWorkspace) await checkConnection()
  if (launch && !(await launch.claim())) return c.json({ status: 'preparing' }, 202)
  let handedOff = false

  try {
    // Someone was asked to sign this agent in: the send waits for them.
    const chatRuntime =
      (await queueForSignIn(resumeParams)) ??
      (await resolveConversationChatRuntime(teamId, conversationForResume, {
        userId,
        sessionId: id,
        providerConnectionId: boundProviderConnectionId,
        ...(body.agentRuntime ? { runtime: body.agentRuntime } : {}),
        ...(requestedRuntimeId ? { runtimeId: requestedRuntimeId } : {}),
      }).catch((error: unknown) => queueForWaitingRuntime(error, resumeParams)))

    if (isQueued(chatRuntime)) {
      handedOff = true
      await launch?.acknowledge('queued')

      return queuedChatReply(body, queuedReply(streamId, chatRuntime))
    }
    requireHarnessConnection(chatRuntime.runtime, boundProviderConnectionId)
    const runtimeProvider = chatRuntime.runtime
    const runtimeModelId = chatRuntime.runtime
    let releaseAgentRunClaim: (() => void) | null = null
    let queuedItem: PendingUserMessage | undefined

    // The runtime says whether it can take work; a new message also holds the session claim.
    const runtimeSnapshot = conversationForResume?.claudeCodePreview
      ? await conversationExecutionState(conversationForResume)
      : undefined

    if (body.resumeQueueRevision !== undefined) {
      if (
        !conversationForResume?.workspace?.projectId ||
        userId !== runOwnerUserId ||
        c.get('cliToken')?.kind === 'agent' ||
        !Number.isSafeInteger(body.resumeQueueRevision) ||
        body.resume ||
        body.continueAfterInterruption ||
        body.resumeReason ||
        body.decisionReplyTo ||
        body.messages.at(-1)?.role !== 'user'
      )
        throw new AppError(
          403,
          'queue_owner_required',
          'Only the task owner can resume with a new message.',
        )
      const { hasActiveAgentRunForSession } = await import('@/lib/agent/run-admission')

      if (
        (await hasActiveAgentRunForSession(userId, id)) ||
        (runtimeSnapshot &&
          (!runtimeSnapshot.actions?.send || runtimeSnapshot.state === 'disconnected'))
      )
        throw new AppError(409, 'stop_pending', 'Wait for confirmation that the agent is idle.')
    }
    const runtimeOwnsAdmission = runtimeSnapshot?.schemaVersion === 2

    if (!readOnlyResume) {
      // A runtime that does not answer cannot say what it waits for: a new message queues for it.
      // The queue holds on the same state (queued-turn.ts `ready`); keep the two in step.
      const previewWait =
        runtimeSnapshot?.state === 'disconnected' && !body.resumeReason
          ? null
          : await resolvePreviewWaitFromChat({
              userId,
              sessionId: id,
              streamId,
              body,
              snapshot: runtimeSnapshot,
            })

      if (previewWait) {
        const adopted = await awaitAdoptedPreviewRun(runOwnerUserId, streamId)
        const attached = adopted ? handleExistingRun(adopted, resumeParams) : null

        return await (attached ?? resumeFromRedisOrThrow(resumeParams))
      }
      const queue = await admitQueueableChat({ ...resumeParams, snapshot: runtimeSnapshot })

      if (queue?.mode === 'queued') {
        handedOff = true
        await launch?.acknowledge('queued')

        return queuedChatReply(body, { status: 'queued', streamId })
      }
      if (queue) [releaseAgentRunClaim, queuedItem] = [queue.release, queue.item]
      else {
        // A continuation or a reply belongs to a turn already running: the runtime admits it.
        await admitRuntimeChat(runtimeSnapshot, {
          attached: conversationForResume?.claudeCodePreview ? conversationForResume : undefined,
          replying: Boolean(body.resumeReason),
          read: conversationExecutionState,
        })
        if (!runtimeOwnsAdmission)
          releaseAgentRunClaim = await claimAgentRunForSession(runOwnerUserId, id)
      }
    }

    try {
      const slackPlan =
        slackThread || conversationForResume
          ? await buildSlackBoundTurnPlan({
              body,
              clientView,
              sessionId: id,
              runOwnerUserId,
              teamId,
              serverHistoryOnly: !body.continueAfterInterruption || runOwnerUserId !== userId,
            })
          : null
      const messages = slackPlan?.messages ?? clientView
      const firstMessage = getFirstUserMessage(messages)
      const isPotentialNewConversation = messages.length === 1 && messages[0]?.role === 'user'
      const turn = {
        body,
        teamId,
        messages,
        firstMessage,
        locale,
        credentialAccess: requestedCredentialAccess?.access,
        chatRuntime,
      }

      // A conversation the server does not have yet is stored before the run is
      // accepted: the app takes the run's first frame to mean the chat exists, and
      // reads it (participants, model config) from then on. A failure here is the
      // request's own error, before any run or frame exists.
      if (!conversationForResume && !teamId) {
        throw new AppError(
          400,
          'invalid_request',
          'An agent conversation is missing its Team scope.',
        )
      }
      const storedTurn = conversationForResume
        ? undefined
        : await persistAppTurn(runOwnerUserId, turn).catch((err: unknown) => {
            logEvent('error', 'agent.chat.accepted_turn_persist.error', {
              request_id: requestId,
              session_id: id,
              team_id: teamId,
              credential_access_requested: requestedCredentialAccess !== null,
              error_message: err instanceof Error ? err.message : String(err),
            })
            throw err
          })

      const chatSpan = startTraceSpan({
        name: 'turn',
        type: 'task',
        metadata: {
          route: '/agent/chat',
          method: 'POST',
          requestId,
          userId,
          sessionId: id,
          teamId,
          streamId,
          locale,
          provider: runtimeProvider,
          modelId: runtimeModelId,
          isNewConversation: isPotentialNewConversation,
          messageCount: messages.length,
        },
      })

      const header = (name: string) => c.req.header(name)
      const chatCtx: InternalChatCtx = {
        requestId,
        streamId,
        userId,
        // Never this sign-in: the runtime gets its own token; a CLI token passes as is (team limit).
        ngertiinToken: c.get('cliToken')
          ? c.get('authToken')
          : signNgertiinToken(userId, 8 * 60 * 60),
        locale,
        currentUrl: header('X-Atlas-Url') ?? header('referer') ?? header('origin') ?? null,
        localToolsEnabled,
        secretCardEnabled: body.clientCapabilities?.secretCard === true,
        kubeContext,
        diagramId: c.req.header('X-Atlas-Diagram-Id')?.trim() || undefined,
        isInApp: true,
        agentOrigin: 'user',
        client: requestClient(header),
      }

      logEvent('info', 'agent.chat.start', {
        request_id: requestId,
        user_id: userId,
        session_id: id,
        team_id: teamId,
        stream_id: streamId,
        provider: runtimeProvider,
        model_id: runtimeModelId,
        locale,
        message_count: messages.length,
        is_new_conversation: isPotentialNewConversation,
        resume: Boolean(body.resume),
        continue_after_interruption: Boolean(body.continueAfterInterruption),
        local_tools_enabled: localToolsEnabled,
        client_version: c.req.header('X-Atlas-Client') ?? undefined,
      })

      const runTrace: AgentRunTrace = {
        requestId,
        userId,
        sessionId: id,
        teamId,
        streamId,
        route: '/agent/chat',
        method: 'POST',
        chatSpan,
      }
      const run = createAgentRun(runOwnerUserId, id, streamId, runTrace)

      acceptAgentRun(run, messages)
      launchAcceptedChatTurn({
        ...turn,
        run,
        chatCtx,
        chatSpan,
        credentialAccessRequested: requestedCredentialAccess !== null,
        releaseClaim: releaseAgentRunClaim,
        queued: queuedItem,
        direct: true,
        storedTurn,
        ...(boundProviderConnectionId ? { providerConnectionId: boundProviderConnectionId } : {}),
      })

      handedOff = true
      if (launch)
        await launch.acknowledge('started').catch(() =>
          logEvent('warn', 'agent.code.launch_receipt_failed', {
            session_id: id,
            stream_id: streamId,
          }),
        )
      if (prepared) return c.json({ status: 'started', sessionId: id }, 202)

      return streamAgentRunResponse(run, body.resumeFrom)
    } catch (err) {
      releaseAgentRunClaim?.()
      throw err
    }
  } finally {
    if (launch && !handedOff) await launch.refused()
  }
}
