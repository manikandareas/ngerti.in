import { abortableSleep } from '../shared/agent-stream-recovery.ts'
import { parseSseEvent } from '../shared/sse.ts'

import { workspaceFetch } from './workspace-request.ts'

type AgentChange = {
  teamId: string
  sessionId: string | null
  connected?: boolean
  revision?: string
  projectRegistry?: true
  workspaceChanged?: true
  listingChanged?: true
  workOnly?: true
  listingOnly?: true
  boardChanged?: true
  boardId?: string
  cardId?: string
}
const changes = new Set<(change: AgentChange) => void>()

type ReplyPreview = {
  teamId: string
  sessionId: string
  botId: string
  id: string
  text: string
  posted: boolean
}
const replies = new Set<(preview: ReplyPreview) => void>()

// Drafts go only to mounted DMs. A partial sentence must not invalidate caches.
export function onWorkspaceReply(listener: (preview: ReplyPreview) => void) {
  replies.add(listener)

  return () => {
    replies.delete(listener)
  }
}

const followed = new Map<string, { controller: AbortController; readers: number }>()
const connectedTeams = new Set<string>()
const silenceMs = 15_000
const maxFrameChars = 8 * 1024 * 1024

export async function* workspaceEvents(body: ReadableStream<Uint8Array>, onChunk?: () => void) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) break
      onChunk?.()
      buffer += decoder.decode(value, { stream: true })
      for (let end = /\r?\n\r?\n/.exec(buffer); end; end = /\r?\n\r?\n/.exec(buffer)) {
        if (end.index > maxFrameChars)
          throw new RangeError('Workspace event exceeds the size limit')
        const event = parseSseEvent(buffer.slice(0, end.index))

        buffer = buffer.slice(end.index + end[0].length)
        if (event && typeof event === 'object') yield event as Record<string, unknown>
      }
      if (buffer.length > maxFrameChars)
        throw new RangeError('Workspace event exceeds the size limit')
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

export function isWorkspaceAgentChangesConnected(teamId: string): boolean {
  return connectedTeams.has(teamId)
}

export function onWorkspaceAgentChanges(listener: (change: AgentChange) => void) {
  changes.add(listener)

  return () => {
    changes.delete(listener)
  }
}

export function followWorkspaceAgentChanges(teamId: string): () => void {
  if (!teamId) return () => {}
  let entry = followed.get(teamId)

  if (!entry) {
    entry = { controller: new AbortController(), readers: 0 }
    followed.set(teamId, entry)
    void follow(teamId, entry.controller.signal)
  }
  const subscription = entry

  subscription.readers++
  let released = false

  return () => {
    if (released) return
    released = true
    if (--subscription.readers > 0 || followed.get(teamId) !== subscription) return
    followed.delete(teamId)
    connectedTeams.delete(teamId)
    subscription.controller.abort()
    emit({ teamId, sessionId: null, connected: false })
  }
}

export function stopWorkspaceAgentChanges() {
  for (const [teamId, { controller }] of followed) {
    followed.delete(teamId)
    connectedTeams.delete(teamId)
    controller.abort()
    emit({ teamId, sessionId: null, connected: false })
  }
}

function emit(change: AgentChange) {
  for (const listener of changes) listener(change)
}

function emitReply(teamId: string, sessionId: string, value: unknown) {
  if (!value || typeof value !== 'object') return
  const { botId, id, text, posted } = value as Record<string, unknown>

  if (
    typeof botId !== 'string' ||
    typeof id !== 'string' ||
    typeof text !== 'string' ||
    text.length > 2000
  )
    return
  const reply = { teamId, sessionId, botId, id, text, posted: posted === true }

  for (const listener of replies) listener(reply)
}

async function follow(teamId: string, signal: AbortSignal) {
  let retryMs = 500

  while (!signal.aborted) {
    const silent = new AbortController()
    let timer = setTimeout(() => silent.abort(), silenceMs)
    let connected = false
    let openedAt = 0

    try {
      const response = await workspaceFetch(
        `/teams/${encodeURIComponent(teamId)}/agent-changes`,
        'GET',
        undefined,
        AbortSignal.any([signal, silent.signal]),
        { accept: 'text/event-stream' },
      )

      if (signal.aborted || !response.ok || !response.body) {
        await response.body?.cancel()
        if (signal.aborted || [401, 403, 404].includes(response.status)) return
        throw new Error('Workspace change stream unavailable')
      }
      connected = true
      connectedTeams.add(teamId)
      openedAt = Date.now()
      emit({ teamId, sessionId: null, connected: true })
      for await (const event of workspaceEvents(response.body, () => {
        clearTimeout(timer)
        timer = setTimeout(() => silent.abort(), silenceMs)
      })) {
        if (signal.aborted) break
        if (event.projectRegistry === true) {
          retryMs = 500
          emit({ teamId, sessionId: null, projectRegistry: true })
        } else if (event.boardChanged === true && typeof event.boardId === 'string') {
          retryMs = 500
          emit({
            teamId,
            sessionId: null,
            boardChanged: true,
            boardId: event.boardId,
            ...(typeof event.cardId === 'string' ? { cardId: event.cardId } : {}),
          })
        } else if (typeof event.sessionId === 'string' && 'replyPreview' in event) {
          emitReply(teamId, event.sessionId, event.replyPreview)
        } else if (typeof event.sessionId === 'string') {
          retryMs = 500
          emit({
            teamId,
            sessionId: event.sessionId,
            ...(typeof event.revision === 'string' && event.revision
              ? { revision: event.revision }
              : {}),
            ...(event.workspaceChanged === true ? { workspaceChanged: true } : {}),
            ...(event.workOnly === true ? { workOnly: true } : {}),
            ...(event.listingChanged === true ? { listingChanged: true } : {}),
            ...(event.listingOnly === true ? { listingOnly: true } : {}),
          })
        }
      }
    } catch {
      // The upstream views poll while the stream reconnects.
    } finally {
      clearTimeout(timer)
      if (connected && Date.now() - openedAt >= silenceMs) retryMs = 500
      if (connected) {
        connectedTeams.delete(teamId)
        if (!signal.aborted) emit({ teamId, sessionId: null, connected: false })
      }
    }
    await abortableSleep(retryMs, signal).catch(() => undefined)
    retryMs = Math.min(30_000, retryMs * 2)
  }
}
