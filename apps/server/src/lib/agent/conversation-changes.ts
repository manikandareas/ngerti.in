// Team members receive changes for conversations they can still read.
// Reconnecting clients revalidate the conversations they display.
import { isParticipant } from './db/access'

import { MEMBERSHIP_RECHECK_MS, seesChange, changeQueueBytes } from './conversation-change-types'
import type {
  Listener,
  ConversationChange,
  ChangedAgentResource,
} from './conversation-change-types'

type StreamDeps = {
  teamId: string
  viewerId: string
  subscribe: (teamId: string, listener: Listener, unavailable: () => void) => () => void
  isMember: () => Promise<boolean>
  heartbeatMs: number
  verifyEveryChange?: boolean
  now?: () => number
}

function visibleChange(
  resource: ChangedAgentResource,
  teamId: string,
  viewerId: string,
): ConversationChange | undefined {
  if (resource.teamId !== teamId) return
  if ('replyPreview' in resource) {
    if (resource.ownerId !== viewerId) return

    return { sessionId: resource.sessionId, replyPreview: resource.replyPreview }
  }
  if ('projectRegistry' in resource) {
    if (resource.ownerId !== viewerId) return

    return { projectRegistry: true }
  }
  if ('boardChanged' in resource) {
    if (resource.ownerId && resource.ownerId !== viewerId) return

    return {
      boardChanged: true,
      boardId: resource.boardId,
      ...(resource.cardId ? { cardId: resource.cardId } : {}),
    }
  }
  if (!seesChange(resource, teamId, viewerId)) return
  const listed =
    resource.listingChanged && (resource.userId === viewerId || isParticipant(resource, viewerId))

  return {
    sessionId: resource.sessionId,
    revision: resource.transcriptUpdatedAt?.toISOString() ?? '',
    ...(resource.workOnly ? { workOnly: true } : {}),
    ...(listed
      ? { listingChanged: true, ...(resource.listingOnly ? { listingOnly: true } : {}) }
      : {}),
    ...(resource.workspaceChanged && resource.userId === viewerId
      ? { workspaceChanged: true }
      : {}),
  }
}

// Each preview replaces the previous one. While membership is being checked,
// retain the latest per DM and let committed changes evict drafts first.
function pendingChanges() {
  const updates: Uint8Array[] = []
  const drafts = new Map<string, Uint8Array>()
  let bytes = 0
  let draftBytes = 0

  function clear() {
    updates.length = 0
    drafts.clear()
    bytes = 0
    draftBytes = 0
  }

  return {
    clear,
    add(change: ConversationChange, frame: Uint8Array) {
      if ('sessionId' in change) {
        draftBytes -= drafts.get(change.sessionId)?.byteLength ?? 0
        drafts.delete(change.sessionId)
      }
      if ('replyPreview' in change) {
        if (bytes + draftBytes + frame.byteLength <= changeQueueBytes) {
          drafts.set(change.sessionId, frame)
          draftBytes += frame.byteLength
        }

        return true
      }

      if (bytes + frame.byteLength > changeQueueBytes) return false
      updates.push(frame)
      bytes += frame.byteLength
      if (bytes + draftBytes > changeQueueBytes) {
        drafts.clear()
        draftBytes = 0
      }

      return true
    },
    flush(send: (frame: Uint8Array, draft?: boolean) => void) {
      for (const frame of updates) send(frame)
      for (const frame of drafts.values()) send(frame, true)
      clear()
    },
  }
}

/**
 * The SSE body for one member: a `data:` line per change they may read, a comment as a
 * heartbeat. It ends once they are no longer a member, checked at least every 30 s.
 */
export function conversationChangesBody({
  teamId,
  viewerId,
  subscribe,
  isMember,
  heartbeatMs,
  verifyEveryChange = false,
  now = Date.now,
}: StreamDeps): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  let unsubscribe: (() => void) | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let closed = false
  let checkedAt = now()
  let checkingMembership = false
  const pending = pendingChanges()

  const stop = () => {
    if (closed) return
    closed = true
    pending.clear()
    unsubscribe?.()
    clearInterval(timer)
  }

  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        const end = () => {
          if (closed) return
          stop()
          controller.close()
        }
        const send = (frame: Uint8Array, draft = false) => {
          if (closed) return
          // Progress is optional. Reserve room for real posts on a slow link.
          if (draft && (controller.desiredSize ?? 0) < frame.byteLength + changeQueueBytes / 4)
            return
          // Reconnection makes the client revalidate after dropped notifications.
          if ((controller.desiredSize ?? 0) < frame.byteLength) {
            end()

            return
          }
          try {
            controller.enqueue(frame)
          } catch {
            stop()
          }
        }
        const checkDue = () => now() - checkedAt >= MEMBERSHIP_RECHECK_MS
        const recheckMembership = (force = false) => {
          if (closed || (!force && !checkDue()) || (force && checkingMembership)) return
          if (checkingMembership) {
            end()

            return
          }
          checkingMembership = true
          checkedAt = now()
          void Promise.resolve()
            .then(isMember)
            .then((member) => {
              if (closed) return
              if (!member || checkDue()) {
                end()

                return
              }
              checkingMembership = false
              pending.flush(send)
            }, end)
        }

        send(encoder.encode(': ready\n\n'))
        const heartbeat = encoder.encode(': heartbeat\n\n')

        timer = setInterval(() => {
          recheckMembership()
          send(heartbeat)
        }, heartbeatMs)
        unsubscribe = subscribe(
          teamId,
          (resource) => {
            if (closed) return
            const change = visibleChange(resource, teamId, viewerId)

            if (!change) return
            const frame = encoder.encode(`data: ${JSON.stringify(change)}\n\n`)

            if (!verifyEveryChange && !checkingMembership && !checkDue()) {
              send(frame, 'replyPreview' in change)

              return
            }
            if (!pending.add(change, frame)) {
              end()

              return
            }
            recheckMembership(verifyEveryChange)
          },
          end,
        )
        if (closed) unsubscribe()
      },
      cancel: stop,
    },
    new ByteLengthQueuingStrategy({ highWaterMark: changeQueueBytes }),
  )
}

export { MEMBERSHIP_RECHECK_MS, seesChange } from './conversation-change-types'
export type {
  ChangedConversation,
  ChangedProjectRegistry,
  ChangedBoardResource,
  ConversationChange,
} from './conversation-change-types'
export { publishBoardChange, onConversationChange } from './conversation-watch'
