import { chunkUpdate } from './openab-text-updates'
import { parseToolUpdate, parseTurnUsageUpdate } from './preview-agent-update'
import { parseSessionExecutionState } from './runtime-execution-snapshot'
import type { PreviewAgentUpdate, PreviewTextMetadata } from './preview-agent-update'
import type { SessionExecutionState } from './runtime-execution-snapshot'

export type ClaudeRateLimitUpdate = {
  rateLimitType: string
  utilization: number
  resetsAt?: number
  status?: string
}

export type OpenAbSessionUpdate =
  | ({ kind: 'text'; text: string } & PreviewTextMetadata)
  | { kind: 'agent'; update: PreviewAgentUpdate }
  | { kind: 'status'; status: string; runtimeSnapshot?: SessionExecutionState }
  | { kind: 'context-window'; used: number; size: number }
  | { kind: 'prompt-suggestion'; suggestion: string }
  | { kind: 'rate-limit'; rateLimit: ClaudeRateLimitUpdate }
  | {
      kind: 'async-task'
      asyncTaskId: string
      phase: 'spawned' | 'terminal'
      state?: 'completed' | 'failed' | 'cancelled' | 'stopped'
      name?: string
      toolCallId?: string
    }
  | { kind: 'complete'; origin?: unknown; runtimeSnapshot?: SessionExecutionState }
  // OpenAB itself reporting that the relay carrying an agent-initiated turn
  // lost its connection: the session was suspended for pool capacity, force
  // evicted, or the agent process died. The agent's own terminal update died
  // with it, so this is the only end-of-turn signal that will ever arrive.
  // `message` is the adapter's own account of why its CLI died, ready to show.
  | {
      kind: 'interrupted'
      reason?: string
      message?: string
      runtimeSnapshot?: SessionExecutionState
    }

const AUTONOMOUS_RESULT_ORIGINS = new Set([
  'task-notification',
  'peer',
  'coordinator',
  'observer',
  'observer-activity',
])

function autonomousResultOrigin(payload: Record<string, unknown>): Record<string, unknown> | null {
  const meta = payload._meta

  if (!meta || typeof meta !== 'object') return null
  const origin = (meta as Record<string, unknown>)['_claude/origin']

  if (!origin || typeof origin !== 'object') return null
  const kind = (origin as Record<string, unknown>).kind

  return typeof kind === 'string' && AUTONOMOUS_RESULT_ORIGINS.has(kind)
    ? (origin as Record<string, unknown>)
    : null
}

function runtimeThreadStatus(payload: Record<string, unknown>): string | null {
  const meta = payload._meta

  if (!meta || typeof meta !== 'object') return null
  const common = (meta as Record<string, unknown>)['ai.ngertiin/sessionState']

  if (
    common &&
    typeof common === 'object' &&
    typeof (common as Record<string, unknown>).state === 'string'
  ) {
    return (common as { state: string }).state
  }
  const codex = (meta as Record<string, unknown>).codex

  if (!codex || typeof codex !== 'object') return null
  const threadStatus = (codex as Record<string, unknown>).threadStatus

  if (!threadStatus || typeof threadStatus !== 'object') return null
  const status = (threadStatus as Record<string, unknown>).type

  return typeof status === 'string' ? status : null
}

export function normalizeUpdate(payload: Record<string, unknown>): OpenAbSessionUpdate | null {
  const kind = payload.sessionUpdate

  if (
    kind === 'steering_message' &&
    typeof payload.id === 'string' &&
    typeof payload.text === 'string'
  )
    return { kind: 'agent', update: { kind: 'steering', id: payload.id, text: payload.text } }

  if (kind === 'runtime_state' && payload.snapshot && typeof payload.snapshot === 'object') {
    try {
      return {
        kind: 'agent',
        update: {
          kind: 'runtime-state',
          snapshot: parseSessionExecutionState(payload.snapshot as Record<string, unknown>),
        },
      }
    } catch {
      return null
    }
  }

  if (kind === 'openab_session_interrupted') {
    const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

    return { kind: 'interrupted', reason: text(payload.reason), message: text(payload.message) }
  }

  if (kind === 'agent_message_chunk' || kind === 'agent_thought_chunk') {
    return chunkUpdate(kind, payload)
  }
  if (kind === 'async_task_spawned') {
    const asyncTaskId = payload.asyncTaskId

    if (typeof asyncTaskId !== 'string' || !asyncTaskId) return null

    return {
      kind: 'async-task',
      asyncTaskId,
      phase: 'spawned',
      ...(typeof payload.name === 'string' && payload.name ? { name: payload.name } : {}),
      ...(typeof payload.toolCallId === 'string' && payload.toolCallId
        ? { toolCallId: payload.toolCallId }
        : {}),
    }
  }
  if (kind === 'async_task_state_update') {
    const asyncTaskId = payload.asyncTaskId
    const state = payload.state

    if (
      typeof asyncTaskId !== 'string' ||
      !asyncTaskId ||
      (state !== 'completed' && state !== 'failed' && state !== 'cancelled' && state !== 'stopped')
    )
      return null

    return {
      kind: 'async-task',
      asyncTaskId,
      phase: 'terminal',
      state,
      ...(typeof payload.toolCallId === 'string' && payload.toolCallId
        ? { toolCallId: payload.toolCallId }
        : {}),
    }
  }
  if (kind === 'tool_call' || kind === 'tool_call_update') {
    const toolCallId = payload.toolCallId

    return typeof toolCallId === 'string' && toolCallId
      ? { kind: 'agent', update: parseToolUpdate(toolCallId, payload) }
      : null
  }
  if (kind === 'session_info_update') {
    const meta = payload._meta as Record<string, Record<string, unknown>> | undefined
    const suggestion = meta?.['ai.ngertiin/promptSuggestion']?.suggestion

    if (typeof suggestion === 'string') return { kind: 'prompt-suggestion', suggestion }
    const rateLimit = meta?.['ai.ngertiin/rateLimit']

    if (
      rateLimit &&
      typeof rateLimit.rateLimitType === 'string' &&
      rateLimit.rateLimitType &&
      typeof rateLimit.utilization === 'number' &&
      Number.isFinite(rateLimit.utilization)
    ) {
      return {
        kind: 'rate-limit',
        rateLimit: {
          rateLimitType: rateLimit.rateLimitType,
          utilization: rateLimit.utilization,
          ...(typeof rateLimit.resetsAt === 'number' && Number.isFinite(rateLimit.resetsAt)
            ? { resetsAt: rateLimit.resetsAt }
            : {}),
          ...(typeof rateLimit.status === 'string' && rateLimit.status
            ? { status: rateLimit.status }
            : {}),
        },
      }
    }
    const status = runtimeThreadStatus(payload)

    return status ? { kind: 'status', status } : null
  }
  if (kind === 'turn_usage') return parseTurnUsageUpdate(payload)
  if (kind !== 'usage_update') return null
  // Claude emits ordinary usage snapshots while an autonomous cycle is still
  // streaming (including between tool start and tool completion). Only the
  // result-scoped update carries an autonomous origin and marks the real turn
  // boundary. Treating every usage update as terminal strands live tools and
  // splits the wakeup across multiple assistant messages.
  const origin = autonomousResultOrigin(payload)

  if (!origin) return null

  return {
    kind: 'complete',
    origin,
  }
}
