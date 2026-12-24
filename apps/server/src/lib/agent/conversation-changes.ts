// Team members receive changes for conversations they can still read.
// Reconnecting clients revalidate the conversations they display.
import { isParticipant } from './db/access'

import { MEMBERSHIP_RECHECK_MS, seesChange, changeQueueBytes } from './conversation-change-types'
import type { Listener, ConversationChange } from './conversation-change-types'

type StreamDeps = {
  teamId: string
  viewerId: string
  subscribe: (teamId: string, listener: Listener, unavailable: () => void) => () => void
  isMember: () => Promise<boolean>
  heartbeatMs: number
  verifyEveryChange?: boolean
  now?: () => number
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
  const pending: Uint8Array[] = []
  let pendingBytes = 0

  const stop = () => {
    if (closed) return
    closed = true
    pending.length = 0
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
        const send = (frame: Uint8Array) => {
          if (closed) return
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
              for (const frame of pending) send(frame)
              pending.length = 0
              pendingBytes = 0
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
            let change: ConversationChange

            if ('projectRegistry' in resource) {
              if (resource.teamId !== teamId || resource.ownerId !== viewerId) return
              change = { projectRegistry: true }
            } else if ('boardChanged' in resource) {
              if (resource.teamId !== teamId) return
              if (resource.ownerId && resource.ownerId !== viewerId) return
              change = {
                boardChanged: true,
                boardId: resource.boardId,
                ...(resource.cardId ? { cardId: resource.cardId } : {}),
              }
            } else {
              if (!seesChange(resource, teamId, viewerId)) return
              change = {
                sessionId: resource.sessionId,
                revision: resource.transcriptUpdatedAt?.toISOString() ?? '',
                ...(resource.listingChanged &&
                (resource.userId === viewerId || isParticipant(resource, viewerId))
                  ? { listingChanged: true }
                  : {}),
                ...(resource.workspaceChanged && resource.userId === viewerId
                  ? { workspaceChanged: true }
                  : {}),
              }
            }
            const frame = encoder.encode(`data: ${JSON.stringify(change)}\n\n`)

            if (!verifyEveryChange && !checkingMembership && !checkDue()) {
              send(frame)

              return
            }
            if (pendingBytes + frame.byteLength > changeQueueBytes) {
              end()

              return
            }
            pending.push(frame)
            pendingBytes += frame.byteLength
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
