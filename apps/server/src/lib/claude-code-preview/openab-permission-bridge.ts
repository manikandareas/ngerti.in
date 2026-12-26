import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { hasWaitingMessageFrom } from '@/lib/agent/pending-queue'
import { logEvent } from '@/lib/observability'
import { capture } from '@/lib/posthog'
import { notifyPermissionClosed } from '@/lib/push/notify'

import {
  awaitPreviewDecision,
  registerPreviewWait,
  supersedePendingAgentPermissions,
} from './decision-waiter'
import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from './permission-timeout'

import type { PreviewDecision, PreviewWait } from './decision-waiter'
import type {
  OpenAbPermissionOption,
  OpenAbPermissionOutcome,
  OpenAbPermissionRequest,
} from './openab-acp-session'
import type { PreviewAgentUpdate } from './preview-agent-update'
import type { UnapprovedPermission } from '@/lib/agent/db/timeline-events'

export { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from './permission-timeout'

const LONGEST_WAIT_MS = 8 * 60_000 // below the 10 minutes after which a turn reads as stalled

export const PERMISSION_TIMED_OUT_TEXT = 'Permission request timed out'
const PERMISSION_CANCELLED_TEXT = 'Permission request was cancelled'
const PERMISSION_SUPERSEDED_TEXT =
  'Not run: a new message cancelled the pending approval. Ask again if you still want it.'

type PermissionBridgeDeps = {
  getSessionBypass: (conversationId: string, userId: string) => Promise<boolean>
  registerWait: (args: {
    userId: string
    sessionId: string
    waitId?: string
    kind: 'agent-permission'
    ref: string
    expiresAt?: number
  }) => Promise<PreviewWait>
  awaitDecision: (args: {
    userId: string
    sessionId: string
    waitId: string
    timeoutMs: number
    signal?: AbortSignal
  }) => Promise<
    { timedOut: true; reason?: string } | { timedOut: false; decision: PreviewDecision }
  >
  hasPendingMessages?: (userId: string, sessionId: string, actorUserId: string) => Promise<boolean>
  supersedePermissions?: (args: {
    userId: string
    sessionId: string
    supersededByUserId?: string
  }) => Promise<number>
}

const defaultDeps: PermissionBridgeDeps = {
  getSessionBypass,
  registerWait: registerPreviewWait,
  awaitDecision: awaitPreviewDecision,
  hasPendingMessages: hasWaitingMessageFrom,
  supersedePermissions: supersedePendingAgentPermissions,
}

const cancelled = (): OpenAbPermissionOutcome => ({ outcome: { outcome: 'cancelled' } })

function optionById(
  options: OpenAbPermissionOption[],
  optionId: unknown,
): OpenAbPermissionOption | undefined {
  return typeof optionId === 'string'
    ? options.find((option) => option.optionId === optionId)
    : undefined
}

function allowOnce(options: OpenAbPermissionOption[]): OpenAbPermissionOption | undefined {
  return options.find((option) => option.kind === 'allow_once')
}

export function permissionWaitMs(request: { waitMs?: number }): number {
  return Math.min(request.waitMs ?? OPENAB_PERMISSION_DECISION_TIMEOUT_MS, LONGEST_WAIT_MS)
}

export async function handleOpenAbPermissionRequest(
  args: {
    userId: string
    conversationOwnerUserId?: string
    conversationId: string
    request: OpenAbPermissionRequest
    emit: (frame: Record<string, unknown>) => void
    handleTool: (update: Extract<PreviewAgentUpdate, { kind: 'tool' }>) => void
    /** Stops waiting when the turn is stopped; the agent is then answered with a cancel. */
    signal?: AbortSignal
    /** Called with the decision before the agent is answered, so the continuation lands on the decider's stream. */
    onDecision?: (decision: PreviewDecision) => void | Promise<void>
    /** Only an explicit refusal or an elapsed permission deadline, never a cancelled turn. */
    onNotGranted?: (notice: UnapprovedPermission) => void | Promise<void>
  },
  deps: PermissionBridgeDeps = defaultDeps,
): Promise<OpenAbPermissionOutcome> {
  const { request } = args
  const toolCallId = request.toolCall.toolCallId

  if (!toolCallId || request.options.length === 0) {
    logEvent('warn', 'agent.openab_permission.cancelled', {
      reason: toolCallId ? 'no_options' : 'missing_tool_call_id',
      conversation_id: args.conversationId,
    })

    return cancelled()
  }
  const bypass = await deps.getSessionBypass(
    args.conversationId,
    args.conversationOwnerUserId ?? args.userId,
  )

  // Ngertiin MCP tool cards are normally hidden (the handler renders its own);
  // an approval request has nowhere to attach unless this card is visible.
  // Full Access asks nothing, so revealing it would show such a call twice,
  // beside the card its handler renders.
  args.handleTool({
    kind: 'tool',
    toolCallId,
    title: request.toolCall.title,
    status: 'pending',
    ...(bypass ? {} : { revealed: true }),
    ...(request.toolCall.rawInput === undefined ? {} : { rawInput: request.toolCall.rawInput }),
  })

  if (bypass) {
    const allowed = allowOnce(request.options)

    // Logged so a lost answer can be told apart from a request that never arrived.
    logEvent('info', 'agent.openab_permission.bypassed', {
      conversation_id: args.conversationId,
      tool_call_id: toolCallId,
      allowed: Boolean(allowed),
    })

    args.emit({
      type: 'authorization-decision',
      toolCallId,
      decision: allowed ? 'allow' : 'deny',
      layer: 'bypass',
      reason: allowed
        ? 'Full Access is enabled for this conversation.'
        : 'The agent did not offer an allow option.',
    })

    return allowed ? { outcome: { outcome: 'selected', optionId: allowed.optionId } } : cancelled()
  }

  const settleDenied = (errorText: string): OpenAbPermissionOutcome => {
    args.handleTool({
      kind: 'tool',
      toolCallId,
      title: request.toolCall.title,
      status: 'failed',
      contentText: errorText,
      revealed: true,
    })
    logEvent('info', 'agent.openab_permission.denied', {
      conversation_id: args.conversationId,
      tool_call_id: toolCallId,
      reason: errorText,
    })

    return cancelled()
  }

  const timeoutMs = permissionWaitMs(request)
  const wait = await deps.registerWait({
    userId: args.userId,
    sessionId: args.conversationId,
    kind: 'agent-permission',
    ref: toolCallId,
    expiresAt: Date.now() + timeoutMs,
  })

  // Close both sides of the enqueue/register race. If the message arrived
  // first, this check resolves the wait we just registered. If the wait was
  // already visible first, the Slack enqueue path resolves it. In neither
  // ordering can an acknowledged message sit behind an approval timeout.
  const conversationOwnerUserId = args.conversationOwnerUserId ?? args.userId
  const hasPendingMessages = deps.hasPendingMessages ?? defaultDeps.hasPendingMessages!
  const supersedePermissions = deps.supersedePermissions ?? defaultDeps.supersedePermissions!

  // Only the person whose turn this is supersedes it; an agent's message waits its turn.
  if (await hasPendingMessages(conversationOwnerUserId, args.conversationId, args.userId)) {
    const superseded = await supersedePermissions({
      userId: args.userId,
      sessionId: args.conversationId,
    })

    const properties = {
      session_id: args.conversationId,
      conversation_owner_user_id: conversationOwnerUserId,
      active_actor_user_id: args.userId,
      tool_call_id: toolCallId,
      superseded_count: superseded,
      source: 'openab_permission_bridge',
      race_order: 'message_before_permission',
    }

    logEvent('info', 'agent.permission.superseded_by_user_message', properties)
    capture('agent_permission_superseded_by_user_message', {
      distinctId: args.userId,
      properties,
    })

    return settleDenied(PERMISSION_SUPERSEDED_TEXT)
  }

  args.emit({
    type: 'authorization-decision',
    toolCallId,
    decision: 'require_auth',
    layer: 'openab_acp',
  })
  args.emit({
    type: 'tool-approval-request',
    toolCallId,
    approvalId: `openab:${wait.waitId}`,
    expiresAt: wait.expiresAt,
    source: 'openab',
    options: request.options,
  })

  const resolved = await deps.awaitDecision({
    userId: args.userId,
    sessionId: args.conversationId,
    waitId: wait.waitId,
    timeoutMs,
    ...(args.signal ? { signal: args.signal } : {}),
  })

  const closed =
    args.signal?.aborted ||
    (resolved.timedOut
      ? resolved.reason !== 'timeout'
      : resolved.decision.payload.reason !== undefined)
  notifyPermissionClosed(
    args.conversationId,
    wait.waitId,
    closed
      ? 'This request is closed'
      : resolved.timedOut
        ? 'This request timed out'
        : 'Already answered',
  )
  if (args.signal?.aborted) return settleDenied(PERMISSION_CANCELLED_TEXT)
  if (resolved.timedOut) {
    if (resolved.reason !== 'timeout') return settleDenied(PERMISSION_CANCELLED_TEXT)
    await args.onNotGranted?.({ waitId: wait.waitId, outcome: 'expired' })

    return settleDenied(PERMISSION_TIMED_OUT_TEXT)
  }
  await args.onDecision?.(resolved.decision)
  if (args.signal?.aborted) return settleDenied(PERMISSION_CANCELLED_TEXT)
  const { payload } = resolved.decision

  if (payload.decision !== 'approved') {
    if (payload.reason === 'superseded_by_user_message')
      return settleDenied(PERMISSION_SUPERSEDED_TEXT)

    // A person's deny carries no reason; abandoned waits (runtime Stop, supersede,
    // OpenAB's own cancel) always do.
    if (payload.decision === 'rejected' && payload.reason === undefined)
      await args.onNotGranted?.({ waitId: wait.waitId, outcome: 'denied' })
    return settleDenied(
      payload.reason === undefined ? 'Permission denied' : PERMISSION_CANCELLED_TEXT,
    )
  }
  const selected =
    payload.selectedOptionId === undefined
      ? allowOnce(request.options)
      : optionById(request.options, payload.selectedOptionId)

  return selected
    ? { outcome: { outcome: 'selected', optionId: selected.optionId } }
    : settleDenied('Permission denied')
}
