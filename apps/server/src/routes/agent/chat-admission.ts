import { agentConversations } from '@/lib/agent/db'
import {
  beginProjectPreparation,
  projectPreparationIsPending,
} from '@/lib/agent/projects/preparation'
import { AppError } from '@/lib/errors'

import { resolveChatLaunch } from './chat-launch'
import { isFirstTurn } from './chat-permission-mode'
import { handleExistingRun, resumeFromRedisOrThrow } from './chat-resume'
import { findSlackBoundThread } from './chat-slack-bound'
import { acceptClientTail } from './chat-validate'
import { resolveAgentCredentialAccess } from './credential-resolve'
import { queueManagedSend } from './managed-task-send'
import { agentRunKey, agentRuns } from './run-registry'
import { queuedChatContext } from './session-queue-turn'
import { sanitizeKubeContextHeader } from './team-scope'
import { getFirstUserMessage, persistAcceptedConversationTurn } from './transcript'

import type { AgentChatBody } from './types'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export async function prepareChatAdmission(
  c: Context<{ Variables: AuthVariables }>,
  prepared?: AgentChatBody,
) {
  const resolved = await resolveChatLaunch(c, prepared)

  if (resolved instanceof Response) return resolved
  const {
    userId,
    requestId,
    locale,
    body,
    id,
    teamId,
    streamId,
    localToolsEnabled,
    runOwnerUserId,
    requestedRuntimeId,
    boundProviderConnectionId,
    newWorkspace,
    checkConnection,
    projectBot,
    launch,
  } = resolved
  let { conversationForResume } = resolved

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
  // Ngertiin AI prepares its own Computer, so this send waits without one being ready.
  const managed = await queueManagedSend(resolved, resumeParams)

  if (managed) return managed
  if (!newWorkspace) await checkConnection(conversationForResume)
  if (launch && !(await launch.claim())) return c.json({ status: 'preparing' }, 202)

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
    newWorkspace: newWorkspace && !resolved.conversationForResume,
    launch,
    readOnlyResume,
    slackThread,
    clientView,
    kubeContext,
    requestedCredentialAccess,
    resumeParams,
  }
}
