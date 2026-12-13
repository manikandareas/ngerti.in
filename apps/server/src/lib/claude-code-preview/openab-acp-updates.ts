import type { PreviewAgentUpdate, PreviewTextMetadata } from './preview-agent-update'

import { normalizeUpdate } from './acp-update-normalization'
import type { OpenAbSessionUpdate } from './acp-update-normalization'

export type PromptUpdateTarget = {
  onTextDelta?: (text: string, metadata?: PreviewTextMetadata) => void
  onAgentUpdate?: (update: PreviewAgentUpdate) => void
}

export function observeOpenAbSessionUpdates(
  observers: Map<string, Set<(update: OpenAbSessionUpdate) => void>>,
  cancelledSessions: Set<string>,
  sessionId: string,
  handler: (update: OpenAbSessionUpdate) => void,
): () => void {
  const handlers = observers.get(sessionId) ?? new Set()

  handlers.add(handler)
  observers.set(sessionId, handlers)

  return () => {
    handlers.delete(handler)
    if (handlers.size === 0 && observers.get(sessionId) === handlers) {
      observers.delete(sessionId)
      // With no autonomous listener, late updates are dropped by routing.
      // An evicted session no longer needs a fence in the pooled client.
      cancelledSessions.delete(sessionId)
    }
  }
}

export function deliverOpenAbSessionUpdate(args: {
  cancelledSessions: Set<string>
  params: unknown
  pending: PromptUpdateTarget[]
  notify: (sessionId: string, update: OpenAbSessionUpdate) => void
}): void {
  if (!args.params || typeof args.params !== 'object') return
  const params = args.params as Record<string, unknown>
  const sessionId = params.sessionId
  const rawUpdate = params.update

  if (typeof sessionId !== 'string' || !rawUpdate || typeof rawUpdate !== 'object') return
  const payload = rawUpdate as Record<string, unknown>

  // This is a session reading. It never ends a prompt, counts as output or owns billing.
  if (payload.sessionUpdate === 'usage_update' && !args.cancelledSessions.has(sessionId)) {
    const { used, size } = payload

    if (
      typeof used === 'number' &&
      Number.isSafeInteger(used) &&
      used >= 0 &&
      typeof size === 'number' &&
      Number.isSafeInteger(size) &&
      size > 0
    )
      args.notify(sessionId, { kind: 'context-window', used, size })
  }
  const update = normalizeUpdate(payload)

  if (!update) return
  if (update.kind === 'agent' && update.update.kind === 'runtime-state') {
    // Runtime lifecycle crosses transport-content fences. The runtime owns
    // cancellation and subsequent continuations; the client cannot hide them.
    args.cancelledSessions.delete(sessionId)
  }
  if (args.cancelledSessions.has(sessionId) && args.pending.length === 0) {
    // A cancelled observed session stays fenced until an explicit prompt
    // clears the tombstone. Prompt-owned updates still reach the active prompt
    // sink until the runtime's terminal response; otherwise its final tool
    // states would be discarded before the authoritative turn boundary.
    return
  }
  // Async-task lifecycle, provider status and the next-prompt suggestion
  // belong to the session, not to whichever prompt is currently in flight.
  // The persistent observer uses them to recognize work that outlives the
  // prompt response; passing any of them through PromptUpdateTarget would also
  // be invalid because none is prompt content.
  if (
    update.kind === 'async-task' ||
    update.kind === 'status' ||
    update.kind === 'context-window' ||
    update.kind === 'prompt-suggestion' ||
    update.kind === 'rate-limit'
  ) {
    if (args.cancelledSessions.has(sessionId)) return
    args.notify(sessionId, update)

    return
  }
  if (args.pending.length === 0) {
    args.notify(sessionId, update)

    return
  }
  // A streaming prompt owns its deadline; autonomous turn boundaries do not end it.
  if (update.kind === 'complete' || update.kind === 'interrupted') return
  for (const target of args.pending) {
    if (update.kind === 'text') {
      if (update.messageId || update.phase)
        target.onTextDelta?.(update.text, {
          ...(update.messageId ? { messageId: update.messageId } : {}),
          ...(update.phase ? { phase: update.phase } : {}),
        })
      else target.onTextDelta?.(update.text)
    } else target.onAgentUpdate?.(update.update)
  }
}

export function routeOpenAbSessionUpdate(args: {
  cancelledSessions: Set<string>
  handlers: Map<string, Set<(update: OpenAbSessionUpdate) => void>>
  params: unknown
  pending: (PromptUpdateTarget & { sessionId?: string; accepted?: boolean })[]
}): void {
  const sessionId =
    args.params && typeof args.params === 'object'
      ? (args.params as Record<string, unknown>).sessionId
      : undefined

  deliverOpenAbSessionUpdate({
    params: args.params,
    pending:
      typeof sessionId === 'string'
        ? args.pending.filter(
            (call) =>
              call.sessionId === sessionId &&
              Boolean(call.onTextDelta ?? call.onAgentUpdate) &&
              (call.accepted !== false ||
                (args.params as { update?: { sessionUpdate?: string } }).update?.sessionUpdate ===
                  'runtime_state'),
          )
        : [],
    notify: (id, update) => {
      for (const handler of args.handlers.get(id) ?? []) handler(update)
    },
    cancelledSessions: args.cancelledSessions,
  })
}

export type { ClaudeRateLimitUpdate, OpenAbSessionUpdate } from './acp-update-normalization'
