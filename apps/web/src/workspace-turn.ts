import { storedMessageCountFromDetails, windowTranscript } from '../host/agent/transcript-window.ts'
import { agentHttpProductEvent } from '../shared/agent-product-events.ts'
import {
  CHAT_STREAM_FIRST_BYTE_MAX_ATTEMPTS,
  CHAT_STREAM_IDLE_MAX_ATTEMPTS,
  CHAT_STREAM_IDLE_TIMEOUT_MS,
  CHAT_STREAM_NO_CONTENT_TIMEOUT_MS,
  CHAT_STREAM_RECONNECT_BASE_MS,
  CHAT_STREAM_RECONNECT_MAX_ATTEMPTS,
  CHAT_STREAM_RECONNECT_MAX_MS,
  abortableSleep,
  effectiveFirstByteTimeout,
  isAgentGatewayStatus,
} from '../shared/agent-stream-recovery.ts'

import { parseAtlasError } from './api/errors.ts'
import { refreshPlan } from './lib/managedOffer.ts'
import { workspaceEvents } from './workspace-events.ts'
import { workspaceError, workspaceFetch } from './workspace-request.ts'

import type { AgentStartArgs } from './api/agent-chat-types'
import type { WindowAgentApi } from './api/window-agent'

type AgentEvent = { streamId: string; event: unknown }
type StopResponse = Awaited<ReturnType<WindowAgentApi['agentAbort']>>
const listeners = new Set<(payload: AgentEvent) => void>()
const streams = new Map<string, AbortController>()

export function onWorkspaceTurn(listener: (payload: AgentEvent) => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function stopWorkspaceTurnReaders() {
  for (const stream of streams.values()) stream.abort()
  streams.clear()
}

export async function startWorkspaceTurn(args: AgentStartArgs) {
  const { streamId, sessionId, locale, url, kubeContext, diagramId, ...input } = args
  const existing = streams.get(streamId)
  const controller = new AbortController()

  streams.set(streamId, controller)
  existing?.abort()

  const emit = (event: unknown) => {
    if (streams.get(streamId) !== controller) return
    for (const listener of listeners) listener({ streamId, event })
  }

  // Browser and Tauri only advertise tools that the backend runs itself.
  const body = {
    ...input,
    ...windowTranscript(input.messages as { role?: unknown }[], input.baseIndex),
    id: sessionId,
    streamId,
    clientCapabilities: { serverQueue: true },
    decisionReplyTo: input.resume ? undefined : input.decisionReplyTo,
  }
  const requestedOffset = args.resumeFrom ?? 0
  let resumeFrom = Number.isFinite(requestedOffset) ? Math.max(0, Math.floor(requestedOffset)) : 0
  let reattach = args.resume === true || resumeFrom > 0
  let preparationPending = false
  let rebased = false
  let reconnectAttempts = 0
  let firstByteTimeouts = 0
  let idleTimeouts = 0
  let contentTimer: ReturnType<typeof setTimeout> | undefined
  const contentTimeout = () => controller.abort('content-timeout')
  const resetContentTimer = () => {
    clearTimeout(contentTimer)
    contentTimer = setTimeout(contentTimeout, CHAT_STREAM_NO_CONTENT_TIMEOUT_MS)
  }

  resetContentTimer()
  const headers = {
    accept: 'text/event-stream',
    ...(locale ? { 'x-atlas-locale': locale } : {}),
  }

  try {
    for (;;) {
      controller.signal.throwIfAborted()
      const attempt = new AbortController()
      const signal = AbortSignal.any([controller.signal, attempt.signal])
      let responseTimer: ReturnType<typeof setTimeout> | undefined
      const resetIdle = () => {
        clearTimeout(responseTimer)
        responseTimer = setTimeout(() => attempt.abort('idle-timeout'), CHAT_STREAM_IDLE_TIMEOUT_MS)
      }
      let finished = false
      let successful = false

      try {
        responseTimer = setTimeout(
          () => attempt.abort('headers-timeout'),
          effectiveFirstByteTimeout(firstByteTimeouts),
        )
        const response = await workspaceFetch(
          '/agent/chat',
          'POST',
          reattach
            ? {
                id: sessionId,
                teamId: input.teamId,
                messages: [],
                streamId,
                resume: true,
                resumeFrom,
              }
            : body,
          signal,
          headers,
        )

        firstByteTimeouts = 0
        resetIdle()
        if (input.managedOffer && response.status !== 200) refreshPlan(input.teamId)
        if (response.status === 202) {
          const queued = await response.json().catch(() => ({}))

          if (queued.status === 'accepted') return
          if (queued.status === 'preparing') {
            // A read-only stream reattachment has no original prompt to admit.
            // The task shows its persisted preparation and the explicit Resume control.
            if (args.resume === true && !body.messages.length) return
            preparationPending = true
            reattach = false
            reconnectAttempts = 0
            resetContentTimer()
            await abortableSleep(900, controller.signal)
            continue
          }
          emit({ type: 'queued', message: queued.message, waitingFor: queued.waitingFor })

          return
        }
        if (!response.ok) {
          if (isAgentGatewayStatus(response.status)) {
            await response.body?.cancel()
            throw new Error('The server connection dropped.')
          }
          const failure = parseAtlasError(await workspaceError(response))

          if (
            (preparationPending || input.launchIntent === 'code') &&
            reattach &&
            resumeFrom === 0 &&
            (failure.code === 'stream_not_resumable' ||
              (response.status === 404 && failure.code === 'not_found'))
          ) {
            reattach = false
            await abortableSleep(900, controller.signal)
            continue
          }
          // The backend rejects a stale window before admitting the turn.
          if (
            !reattach &&
            !rebased &&
            response.status === 409 &&
            failure.code === 'transcript_out_of_sync'
          ) {
            rebased = true
            body.baseIndex = storedMessageCountFromDetails(failure.details) || undefined
            continue
          }
          emit(
            agentHttpProductEvent(failure) ?? {
              type: 'error',
              error: failure.message,
              errorCode: failure.code,
            },
          )

          return
        }
        if (!response.body) throw new Error('The agent did not open a response stream.')
        preparationPending = false

        for await (const event of workspaceEvents(response.body, resetIdle)) {
          signal.throwIfAborted()
          resumeFrom++
          reconnectAttempts = 0
          idleTimeouts = 0
          resetContentTimer()
          if (event.type === 'atlas-stream-done') return
          if (event.type === 'error') {
            if (successful) continue
            const productEvent = agentHttpProductEvent(event)

            if (productEvent) {
              emit(productEvent)

              return
            }
            finished = true
          }
          if (event.type === 'atlas-turn-complete' || event.type === 'atlas-turn-paused') {
            finished = true
            successful = event.type === 'atlas-turn-complete'
          }
          emit({ type: 'sse', data: event })
        }
        if (finished) return
      } catch (error) {
        if (finished) return
        controller.signal.throwIfAborted()
        if (error instanceof RangeError) throw error
      } finally {
        clearTimeout(responseTimer)
      }
      controller.signal.throwIfAborted()
      reconnectAttempts++
      if (attempt.signal.reason === 'headers-timeout') {
        firstByteTimeouts++
        if (firstByteTimeouts > CHAT_STREAM_FIRST_BYTE_MAX_ATTEMPTS)
          throw new Error(
            'The agent server did not respond. Check the conversation for its latest state.',
          )
      }
      if (attempt.signal.reason === 'idle-timeout') idleTimeouts++
      if (
        reconnectAttempts > CHAT_STREAM_RECONNECT_MAX_ATTEMPTS ||
        idleTimeouts > CHAT_STREAM_IDLE_MAX_ATTEMPTS
      )
        throw new Error(
          'Could not reconnect to this run. Check the conversation for its latest state.',
        )

      // A dropped request can already have admitted work. Subsequent requests only attach,
      // except a plan send: it may wait with no stream, and the server admits its id once.
      reattach = !input.managedOffer || resumeFrom > 0
      await abortableSleep(
        Math.min(
          CHAT_STREAM_RECONNECT_MAX_MS,
          CHAT_STREAM_RECONNECT_BASE_MS * 2 ** (reconnectAttempts - 1),
        ),
        controller.signal,
      )
    }
  } catch (error) {
    if (controller.signal.aborted && controller.signal.reason !== 'content-timeout')
      emit({ type: 'aborted' })
    else {
      const failure = parseAtlasError(error)

      emit({
        type: 'error',
        error: controller.signal.aborted ? 'The agent response timed out.' : failure.message,
        errorCode: failure.code,
      })
    }
  } finally {
    clearTimeout(contentTimer)
    if (streams.get(streamId) === controller) {
      emit({ type: 'end' })
      streams.delete(streamId)
    }
  }
}

export async function abortWorkspaceTurn(streamId: string): Promise<StopResponse> {
  streams.get(streamId)?.abort()
  const path = `/agent/chat/${encodeURIComponent(streamId)}/abort`
  const response = await workspaceFetch(path, 'POST', undefined, AbortSignal.timeout(15_000)).catch(
    () => null,
  )

  if (!response) return { status: 'failed' }
  if (response.status === 404) return { status: 'not_found' }
  if (response.status === 401) return { status: 'unauthenticated' }
  if (!response.ok) return { status: 'failed', detail: (await workspaceError(response)).message }

  return response.json()
}

// Failure beacons are best-effort: they must not stall the conversation or retry the run.
export async function reportWorkspaceTurnFailure(
  streamId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  if (!streamId) return
  try {
    const response = await workspaceFetch(
      `/agent/chat/${encodeURIComponent(streamId)}/report-failure`,
      'POST',
      payload,
      AbortSignal.timeout(10_000),
    )

    await response.body?.cancel()
  } catch {
    // Keep the original failure visible even when diagnostics are unavailable.
  }
}
