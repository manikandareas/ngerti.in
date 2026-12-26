import { agentHttpProductEvent } from '../../../web/shared/agent-product-events.ts'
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
} from '../../../web/shared/agent-stream-recovery.ts'

import { ApiError } from './client'
import { sseEvents } from './sse'

import type { Api } from './client'

const PREPARING_MS = 900

/** The body web sends too. `resumeFrom` counts the events already received. */
export type ChatBody = {
  id: string
  teamId: string
  streamId: string
  /** The new message only, because `baseIndex` says how many the chat had before it. */
  messages: unknown[]
  baseIndex?: number
  permissionMode?: 'auto' | 'bypass'
  launchIntent?: 'flow' | 'code'
  runtimeId?: string
  agentRuntime?: string
  initialSessionConfig?: { model: string }
  workspace?: {
    kind: 'folder'
    path: string
    projectId: string
    projectRevision: number
    selection: { mode: 'root' | 'worktree' }
  }
  /** The open question that this message answers. */
  decisionReplyTo?: string
  resumeFrom?: number
}
export type TurnEvent = { type: string } & Record<string, unknown>
/** `paused`: nothing more comes on this call, but the server did not finish the reply. */
export type TurnEnd = 'complete' | 'paused' | 'stopped' | 'failed' | 'out_of_sync'

type Options = {
  api: Api
  body: ChatBody
  /** Only follow a reply that already runs, from event `body.resumeFrom` on. */
  resume?: boolean
  /** An `error` without an `errorCode` means the server could not be reached. */
  onEvent: (event: TurnEvent) => void
  signal: AbortSignal
}

function refusal({ code, message, status }: ApiError): TurnEvent {
  return (
    agentHttpProductEvent({ code, message }) ?? {
      type: 'error',
      ...(status === 401 ? { status } : {}),
      errorText: message,
      errorCode: code,
    }
  )
}

const endOf = (event: TurnEvent): TurnEnd => (event.type === 'queued' ? 'paused' : 'failed')

function endAfter(type: string, end: TurnEnd | null): TurnEnd | null {
  if (type === 'atlas-turn-complete') return 'complete'
  if (type === 'error') return 'failed'

  return type === 'atlas-turn-paused' ? (end ?? 'paused') : end
}

/** Sends a message and follows the reply. Aborting stops listening, not the Bot. */
export async function runTurn({ api, body, resume, onEvent, signal }: Options): Promise<TurnEnd> {
  const silent = new AbortController()
  const turn = AbortSignal.any([signal, silent.signal])
  const { id, teamId, streamId, messages, launchIntent } = body
  let resumeFrom = body.resumeFrom ?? 0
  let reattach = resume === true || resumeFrom > 0
  let preparing = false
  let reconnects = 0
  let unanswered = 0
  let idles = 0
  let contentTimer: ReturnType<typeof setTimeout> | undefined

  const heard = () => {
    reconnects = 0
    clearTimeout(contentTimer)
    contentTimer = setTimeout(() => silent.abort(), CHAT_STREAM_NO_CONTENT_TIMEOUT_MS)
  }

  async function post(attempt: AbortSignal): Promise<Response | ApiError> {
    const input = reattach
      ? { id, teamId, streamId, messages: [], resume: true, resumeFrom }
      : { ...body, clientCapabilities: { serverQueue: true, secretCard: true } }

    try {
      return await api.raw('/agent/chat', {
        method: 'POST',
        headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: attempt,
      })
    } catch (error) {
      if (error instanceof ApiError) return error
      throw error
    }
  }

  function refused(error: ApiError): TurnEnd | 'prepare' | null {
    const { status, code } = error

    if (isAgentGatewayStatus(status)) return null
    if (code === 'transcript_out_of_sync') return 'out_of_sync'

    const unknown = code === 'stream_not_resumable' || (status === 404 && code === 'not_found')

    if ((preparing || launchIntent === 'code') && reattach && resumeFrom === 0 && unknown)
      return 'prepare'

    const event = refusal(error)

    onEvent(event)

    return endOf(event)
  }

  async function waiting(response: Response): Promise<TurnEnd | 'prepare'> {
    const { status, message, waitingFor } = (await response.json().catch(() => ({}))) as {
      status?: string
      message?: string
      waitingFor?: string
    }

    if (status === 'accepted') return 'paused'
    if (status === 'preparing') {
      // Someone who only follows has no message to send again.
      if (resume && !messages.length) return 'paused'
      preparing = true
      heard()

      return 'prepare'
    }
    onEvent({ type: 'queued', message, waitingFor })

    return 'paused'
  }

  async function read(
    stream: ReadableStream<Uint8Array>,
    attempt: AbortSignal,
    onBytes: () => void,
  ): Promise<TurnEnd | null> {
    let end: TurnEnd | null = null

    try {
      for await (const value of sseEvents(stream, onBytes)) {
        const event = value as TurnEvent

        attempt.throwIfAborted()
        resumeFrom++
        idles = 0
        heard()
        if (event.type === 'atlas-stream-done') return end ?? 'paused'
        if (event.type === 'error' && end === 'complete') continue

        const product = event.type === 'error' ? agentHttpProductEvent(event) : null

        onEvent(product ?? event)
        if (product) return endOf(product)
        end = endAfter(event.type, end)
      }
    } catch (error) {
      if (!end) throw error
    }

    return end
  }

  /** One request. `prepare`: the server needs the message again. `null`: the connection broke. */
  async function request(): Promise<TurnEnd | 'prepare' | null> {
    const attempt = new AbortController()
    let timer = setTimeout(() => attempt.abort('unanswered'), effectiveFirstByteTimeout(unanswered))
    const onBytes = () => {
      clearTimeout(timer)
      timer = setTimeout(() => attempt.abort('idle'), CHAT_STREAM_IDLE_TIMEOUT_MS)
    }

    try {
      const response = await post(AbortSignal.any([turn, attempt.signal]))

      turn.throwIfAborted()
      unanswered = 0
      onBytes()
      if (response instanceof ApiError) return refused(response)
      if (response.status === 202) return await waiting(response)
      if (!response.body) return null
      preparing = false

      return await read(response.body, attempt.signal, onBytes)
    } catch {
      turn.throwIfAborted()
      if (attempt.signal.reason === 'unanswered') unanswered++
      if (attempt.signal.reason === 'idle') idles++

      return null
    } finally {
      clearTimeout(timer)
    }
  }

  heard()
  try {
    for (;;) {
      turn.throwIfAborted()
      const end = await request()

      if (end === 'prepare') {
        reattach = false
        await abortableSleep(PREPARING_MS, turn)
        continue
      }
      if (end) return end

      reconnects++
      if (
        reconnects > CHAT_STREAM_RECONNECT_MAX_ATTEMPTS ||
        unanswered > CHAT_STREAM_FIRST_BYTE_MAX_ATTEMPTS ||
        idles > CHAT_STREAM_IDLE_MAX_ATTEMPTS
      )
        throw new Error('Could not reconnect to this reply.')

      // The server may already have taken a request that dropped, so only attach from here.
      reattach = true
      await abortableSleep(
        Math.min(
          CHAT_STREAM_RECONNECT_MAX_MS,
          CHAT_STREAM_RECONNECT_BASE_MS * 2 ** (reconnects - 1),
        ),
        turn,
      )
    }
  } catch (error) {
    if (signal.aborted) return 'stopped'
    onEvent({
      type: 'error',
      errorText: silent.signal.aborted ? 'The reply timed out.' : (error as Error).message,
    })

    return 'failed'
  } finally {
    clearTimeout(contentTimer)
  }
}

/** Ends the Bot's reply. It has stopped only once this resolves. */
export async function stop(api: Api, streamId: string): Promise<void> {
  await api.send('POST', `/agent/chat/${encodeURIComponent(streamId)}/abort`)
}
