import { getConversationPreviewAttachment } from '@/lib/agent/db'
import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { logError, logEvent } from '@/lib/observability'
import { clearCodexAsyncTaskState } from './codex-async-task-wakeup'
import type { OpenAbSessionUpdate } from './openab-acp-client'
import type { OpenAbPermissionOutcome, OpenAbPermissionRequest } from './openab-acp-session'
import type { PreviewAgentUpdate } from './preview-agent-update'
import type { TeamSession } from './team-openab-runtime'
import type { SessionExecutionState } from './runtime-execution-snapshot'

export type ClaudeCodeAutonomousContext = {
  teamId: string
  conversationId: string
  fileRuntimeId?: string
  nativeSessionId?: string
  runtimeUrl?: string
  runtimeSnapshot?: SessionExecutionState
  /** Execution principal of the session — the latest interactive turn's actor. */
  userId: string
  /** Durable conversation owner; owner-scoped checks must use this. */
  conversationOwnerUserId: string
  locale: string
}

export type ClaudeCodeAutonomousUpdate = ClaudeCodeAutonomousContext & {
  update: OpenAbSessionUpdate
}

export type ClaudeCodeAutonomousPermission = ClaudeCodeAutonomousContext & {
  request: OpenAbPermissionRequest
}

let updateHandler: ((update: ClaudeCodeAutonomousUpdate) => void | Promise<void>) | undefined
let permissionHandler:
  ((permission: ClaudeCodeAutonomousPermission) => Promise<OpenAbPermissionOutcome>) | undefined

export function setClaudeCodeAutonomousUpdateHandler(
  handler: (update: ClaudeCodeAutonomousUpdate) => void | Promise<void>,
): void {
  updateHandler = handler
}

export function setClaudeCodeAutonomousPermissionHandler(
  handler:
    ((permission: ClaudeCodeAutonomousPermission) => Promise<OpenAbPermissionOutcome>) | undefined,
): void {
  permissionHandler = handler
}

type BackgroundToolHandler = (
  context: ClaudeCodeAutonomousContext,
  update: Extract<PreviewAgentUpdate, { kind: 'tool' }>,
) => Promise<void>
let backgroundToolHandler: BackgroundToolHandler | undefined

export function setClaudeCodeBackgroundToolHandler(handler: BackgroundToolHandler): void {
  backgroundToolHandler = handler
}

export async function invokeBackgroundTool(
  session: TeamSession,
  tool: Extract<PreviewAgentUpdate, { kind: 'tool' }>,
) {
  if (await attachmentIsCurrent(session))
    await backgroundToolHandler?.(autonomousContext(session), tool)
}

export function autonomousContext(session: TeamSession): ClaudeCodeAutonomousContext {
  return {
    teamId: session.teamId,
    conversationId: session.conversationId,
    ...(session.endpoint.runtimeId ? { fileRuntimeId: session.endpoint.runtimeId } : {}),
    nativeSessionId: session.openabSessionId,
    runtimeUrl: session.endpoint.url,
    ...(session.runtimeExecutionSnapshot
      ? { runtimeSnapshot: session.runtimeExecutionSnapshot }
      : {}),
    userId: session.userId,
    conversationOwnerUserId: session.conversationOwnerUserId ?? session.userId,
    locale: session.locale,
  }
}

const cancelled = (): OpenAbPermissionOutcome => ({ outcome: { outcome: 'cancelled' } })

/** The durable attachment still names this exact runtime and inner session. */
async function attachmentIsCurrent(session: TeamSession): Promise<boolean> {
  const attachment = await getConversationPreviewAttachment(session.conversationId, session.teamId)

  return Boolean(
    attachment &&
    sameRuntimeUrl(attachment.runtimeUrl, session.endpoint.url) &&
    attachment.openabSessionId === session.openabSessionId,
  )
}

function evictStaleSession(session: TeamSession): void {
  session.stopObserving?.()
  clearCodexAsyncTaskState(session)
  session.client.cancel(session.openabSessionId)
  session.runtimeThreadStatus = undefined
  session.autonomousTranscriptOpen = false
}

function logPermissionCancel(
  reason: string,
  session: TeamSession,
  request: OpenAbPermissionRequest,
): void {
  logEvent('warn', 'agent.openab_permission.cancelled', {
    reason,
    openab_session_id: request.sessionId,
    tool_call_id: request.toolCall.toolCallId,
    session_id: session.conversationId,
  })
}

export async function invokePermissionHandler(
  session: TeamSession,
  request: OpenAbPermissionRequest,
): Promise<OpenAbPermissionOutcome> {
  if (!permissionHandler) {
    logPermissionCancel('no_autonomous_permission_handler', session, request)

    return cancelled()
  }
  // An authorization path must not outlive the attachment it belongs to. After
  // a runtime migration or a forceNew replacement this listener is stale, and
  // answering here — Full Access auto-allow included — would authorize a tool
  // call on behalf of a conversation that has already moved.
  if (!(await attachmentIsCurrent(session))) {
    evictStaleSession(session)
    logPermissionCancel('stale_session_attachment', session, request)

    return cancelled()
  }
  // The runtime-issued permission RPC is itself the pending request. A stale
  // transcript status must not deny it or invent a second execution state.
  session.autonomousTranscriptOpen = true
  const outcome = await permissionHandler({ ...autonomousContext(session), request })

  // A decision the user has to make can sit here for minutes, long enough for
  // the conversation to migrate or be replaced. Authority is only what holds
  // at the moment the allow is handed back, so check again before returning
  // one; a cancel is already fail-closed and needs no recheck.
  if (outcome.outcome.outcome !== 'selected' || (await attachmentIsCurrent(session))) {
    return outcome
  }
  evictStaleSession(session)
  logPermissionCancel('stale_session_attachment_after_decision', session, request)

  return cancelled()
}

export function logHandlerError(error: unknown, session: TeamSession): void {
  logError('agent.chat.preview_autonomous_handler.error', error, {
    team_id: session.teamId,
    session_id: session.conversationId,
    user_id: session.userId,
  })
}

export async function invokeUpdateHandler(
  session: TeamSession,
  update: OpenAbSessionUpdate,
  context = autonomousContext(session),
): Promise<void> {
  if (!(await attachmentIsCurrent(session))) {
    evictStaleSession(session)

    return
  }
  await updateHandler?.({ ...context, update })
}
