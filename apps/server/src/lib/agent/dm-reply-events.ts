import { z } from 'zod'

import { tunnelBus } from './devices/local-runtime/bus'

import type { Listener, PrivateReplyChange } from './conversation-change-types'

// The workspace stream and the Bot run may be on different replicas. Use
// the existing ordered, non-durable transport. Never replay stale drafts.
const topic = (teamId: string, ownerId: string) =>
  `ngertiin:private-reply:${JSON.stringify([teamId, ownerId])}`

const frame = z.object({
  at: z.number(),
  sessionId: z.string(),
  replyPreview: z.object({
    botId: z.string(),
    id: z.string(),
    text: z.string().max(2000),
    posted: z.literal(true).optional(),
  }),
})

export function publishPrivateReply({
  teamId,
  ownerId,
  sessionId,
  replyPreview,
}: PrivateReplyChange) {
  const body = JSON.stringify({ at: Date.now(), sessionId, replyPreview })

  // Missing previews are harmless. Delivery of the committed message uses
  // the ordinary conversation stream and its normal recovery rules.
  void tunnelBus()
    .publish(topic(teamId, ownerId), body)
    .catch(() => null)
}

export function onPrivateReplies(teamId: string, ownerId: string, listener: Listener) {
  let closed = false
  const subscription = tunnelBus()
    .subscribe(topic(teamId, ownerId), (body) => {
      if (closed) return
      try {
        const data = frame.parse(JSON.parse(body))

        if (Math.abs(Date.now() - data.at) > 5000) return
        listener({ teamId, ownerId, sessionId: data.sessionId, replyPreview: data.replyPreview })
      } catch {
        // Ignore a malformed frame without ending the workspace stream.
      }
    })
    .catch(() => null)

  return () => {
    closed = true
    void subscription.then((unsubscribe) => {
      unsubscribe?.()
    })
  }
}
