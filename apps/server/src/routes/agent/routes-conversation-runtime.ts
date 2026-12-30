import { stopFromDetail } from './run-cancel'
import {
  codeQueueBlocked,
  codeQueueHeld,
  claimCodeSteering,
  declineCodeSteering,
  finishCodeDelivery,
} from '@/lib/agent/code-queue'
import { getReadableConversation } from '@/lib/agent/db'
import { recordSecretSite, siteAskedFor } from '@/lib/agent/db/pending-decision'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { requeuePendingAtHead } from '@/lib/agent/pending-queue'
import { answerInputRequest } from '@/lib/agent/plan-decision'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { sessionReleased } from '@/lib/agent/session-released'
import {
  SECRET_NAME,
  loginField,
  secretFieldsProblem,
} from '@/lib/agent/tools-skilled/decision-secrets'
import {
  conversationExecutionState,
  putConversationSecret,
  steerConversationRuntime,
} from '@/lib/claude-code-preview/session-execution-state'
import { steeringMessageId, steeringReceipt } from '@/lib/claude-code-preview/steering-receipt'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { stopWebsiteAccess } from '@/lib/website-credentials/cancel'

import { agent } from './router'
import { takeOwnQueued } from './routes-conversation-queue'
import { resolveVerifiedTeamId, readTeamIdCandidate } from './team-scope'

agent.post('/conversations/:sessionId/cancel-runtime', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  const runId = conversation.claudeCodePreviewContext?.activeTurnStreamId

  const [status] = await Promise.all([
    stopFromDetail(conversation, userId),
    runId && userId === conversation.userId
      ? stopWebsiteAccess({ userId, teamId, sessionId, runId })
      : undefined,
  ])

  logEvent('info', 'agent.runtime.cancel_requested', {
    trace_id: c.get('requestId'),
    auth_source: 'authenticated_http',
    user_id: userId,
    team_id: teamId,
    session_id: sessionId,
    runtime_id: conversation.runtimeId,
    status,
  })

  return c.json(
    status === 'runtime_unreachable'
      ? {
          ok: true,
          status,
          message: 'The agent did not respond. Reconnect to check whether it stopped.',
        }
      : { ok: true, status },
  )
})

agent.post('/conversations/:sessionId/steer', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  if (conversation.workspace?.projectId && (await codeQueueBlocked(conversation.userId, sessionId)))
    throw new AppError(409, 'queue_held', 'Resume the queue before steering.')
  const body = await c.req.json<{
    text?: unknown
    groupId?: unknown
    queuedId?: unknown
    requestId?: unknown
  }>()
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  const groupId = typeof body.groupId === 'string' ? body.groupId : ''
  const queuedId = typeof body.queuedId === 'string' ? body.queuedId : ''

  if (!text && !groupId) throw new AppError(400, 'invalid_request', 'text or groupId is required')
  const runtime = await conversationExecutionState(conversation)
  const refused = (reason: string, extra: Record<string, unknown> = {}) => {
    logEvent('info', 'agent.steer.refused', {
      trace_id: c.get('requestId'),
      session_id: sessionId,
      runtime_id: conversation.runtimeId,
      reason,
      ...extra,
    })
  }

  if (!runtime.actions?.steer) {
    // The runtime's own snapshot decides; these fields say which part of it refused.
    refused('runtime_actions', {
      runtime_state: runtime.state,
      phase: runtime.phase,
      provider_state: runtime.providerState,
      operation: runtime.operation,
      automation_running: runtime.automation?.running,
    })
    throw new AppError(409, 'runtime_steering_unavailable', 'This agent cannot accept steering')
  }
  // Only the turn's actor steers it; anyone else's message waits its turn. Agent,
  // resource and trigger turns act as the session owner, so the owner can steer them.
  const active = await getActiveAgentRunForSession(conversation.userId, sessionId)

  const context = conversation.claudeCodePreviewContext

  if (
    context?.activeTurnKind === 'proactive' ||
    (active?.deferredHeartbeat &&
      (context?.activeTurnKind !== 'ordinary' || context.activeTurnStreamId !== active.streamId))
  ) {
    refused('private_check')
    throw new AppError(
      409,
      'runtime_steering_unavailable',
      'Send your message as a separate turn after this check.',
    )
  }
  if (active?.actorUserId && active.actorUserId !== userId) {
    refused('another_actor')
    throw new AppError(
      409,
      'runtime_steering_unavailable',
      'Someone else started the running turn; send your message to run after it',
    )
  }
  const messageId = steeringMessageId(groupId)
  // A waiting message leaves the queue before it steers, so the queue cannot
  // also start it; a refused steer puts it back at the front.
  const owner = conversation.userId
  const code = Boolean(conversation.workspace?.projectId)

  if (
    code &&
    body.requestId !== undefined &&
    (typeof body.requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(body.requestId))
  )
    throw new AppError(400, 'invalid_request', 'Invalid steering request.')
  const claimed = code
    ? await claimCodeSteering(owner, sessionId, {
        actor: userId,
        receiptId: messageId,
        text,
        queuedId,
        id: queuedId || (typeof body.requestId === 'string' ? body.requestId : messageId),
      })
    : queuedId
      ? await takeOwnQueued(conversation, userId, queuedId)
      : null

  if (code && (await codeQueueHeld(owner, sessionId))) {
    await declineCodeSteering(owner, sessionId, messageId, true)
    throw new AppError(409, 'queue_held', 'Resume the queue before steering.')
  }
  const sent = await steerConversationRuntime(
    conversation,
    {
      text,
      groupId,
      userId,
      // Attributed like a chat message: an agent token's steer is that agent's.
      deviceId: c.req.header('X-Ngertiin-Device-Id')?.trim() || undefined,
      cliToken: c.get('cliToken'),
    },
    messageId,
  ).catch(async (error: unknown) => {
    // The adapter's own outcome (e.g. promptRequired / noRunningTurn) says why it did not inject.
    if (error instanceof AppError && error.code === 'runtime_steering_unavailable') {
      const runtime = (error.details ?? {}) as { outcome?: unknown; reason?: unknown }

      refused('not_injected', { outcome: runtime.outcome, outcome_reason: runtime.reason })
    }
    if (code) {
      const known = error instanceof AppError && error.code === 'runtime_steering_unavailable'

      await declineCodeSteering(owner, sessionId, messageId, known)
      sessionReleased(owner, sessionId)
      if (!known)
        throw new AppError(409, 'delivery_unknown', 'Check delivery before resuming the queue.')
    } else if (claimed) {
      await requeuePendingAtHead(owner, sessionId, [claimed])
      sessionReleased(owner, sessionId)
    }
    throw error
  })

  if (code && claimed) {
    await finishCodeDelivery(owner, sessionId, [claimed])
    sessionReleased(owner, sessionId)
  }
  const answers = claimed?.chat?.decisionReplyTo

  if (!answers && active && conversation.delegation?.flow && owner === userId) {
    // A rejected steer has already been requeued above. An accepted one must never be resent.
    const { recordDirectWork } = await import('@/lib/agent/work-chat')
    const { agentConversations } = await import('@/lib/agent/db/shared')
    const id = await recordDirectWork(conversation, userId, messageId)

    await agentConversations().updateOne(
      { sessionId, userId, 'claudeCodePreviewContext.activeTurnStreamId': active.streamId },
      id
        ? { $set: { 'claudeCodePreviewContext.activeWorkPromptId': id } }
        : { $unset: { 'claudeCodePreviewContext.activeWorkPromptId': '' } },
    )
  }

  // A waiting answer steered in has reached the agent: no turn of its own will resolve it.
  if (claimed && answers)
    await answerInputRequest({
      sessionId,
      userId: conversation.userId,
      requestId: answers,
      answer: text,
      actorUserId: userId,
      teamId: conversation.teamId,
    })

  return c.json({
    ok: true,
    messageId,
    text: sent,
    upload: steeringReceipt(messageId, sent).upload,
  })
})

// The secure input card: the value goes to a file on the runtime and only its
// path comes back. Never log or store the body.
agent.post('/conversations/:sessionId/secrets', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  // The secret lands on the owner's runtime, so only the owner provides it.
  if (conversation.userId !== userId)
    throw new AppError(
      403,
      'secret_owner_only',
      'Only the owner of this conversation can provide a secret',
    )
  const body = await c.req.json<{ name?: unknown; value?: unknown }>()
  const name = typeof body.name === 'string' ? body.name : ''
  const value = typeof body.value === 'string' ? body.value : ''

  if (!SECRET_NAME.test(name) || !value || value.length > 16_384)
    throw new AppError(400, 'invalid_request', 'A valid name and a value up to 16 KB are required')
  if (
    loginField(name) ||
    conversation.inputRequests?.some(
      (row) =>
        (row.secretName === name || row.fields?.some((field) => field.name === name)) &&
        secretFieldsProblem(row) !== null,
    )
  ) {
    throw new AppError(400, 'protected_login_required', 'Use protected sign-in for website logins.')
  }
  const path = await putConversationSecret(conversation, { name, value, userId })
  // Asked for a website's form: `fill` will enter this file only on that site.
  const site = siteAskedFor(conversation, name)

  if (site) await recordSecretSite(sessionId, userId, { path, site })

  logEvent('info', 'agent.secret.saved', {
    trace_id: c.get('requestId'),
    user_id: userId,
    team_id: teamId,
    session_id: sessionId,
    secret_name: name,
  })

  return c.json({ ok: true, path })
})
