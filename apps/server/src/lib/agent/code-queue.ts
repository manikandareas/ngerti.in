import { AppError } from '@/lib/errors'
import { agentMessages } from './db/shared'
import {
  collection,
  conflict,
  hash,
  codeQueuesInstalled,
  codeQueue,
  change,
} from './code-queue-store'
import type { Entry, Queue } from './code-queue-store'
import { finishCodeDelivery } from './code-queue-delivery'

export function reviseCodeMessage(
  userId: string,
  sessionId: string,
  actor: string,
  revision: number,
  id: string,
  action: 'up' | 'down' | 'edit',
  text?: string,
) {
  return change(userId, sessionId, (row) => {
    if (row.revision !== revision || row.hold?.uncertain?.includes(id)) throw conflict()
    const index = row.items.findIndex((item) => item.id === id)
    const entry = row.items[index]

    if (!entry?.chat || entry.source !== 'app' || (entry.actorUserId ?? userId) !== actor)
      throw new AppError(403, 'not_sender', 'Only the sender may change a queued message.')
    if (action === 'edit') {
      if (
        !text?.trim() ||
        text.length > 16000 ||
        entry.chat.message.parts.length !== 1 ||
        entry.chat.message.parts[0]?.type !== 'text' ||
        entry.chat.decisionReplyTo ||
        (entry.chat.message.metadata as { mentions?: unknown })?.mentions
      )
        throw new AppError(
          409,
          'queue_edit_unsupported',
          'Only plain text messages can be edited here.',
        )
      entry.renderedText = text
      entry.chat.message.parts = [{ type: 'text', text }]
    } else {
      const destination = index + (action === 'up' ? -1 : 1)
      const neighbor = row.items[destination]

      if (!neighbor?.chat || (neighbor.actorUserId ?? userId) !== actor) throw conflict()
      row.items[index] = neighbor
      row.items[destination] = entry
    }

    return true
  })
}
// Persist a single steering claim before talking to the native session.
// It owns this message until the provider acknowledges it or the owner
// reconciles an unknown outcome. It cannot also start a regular queued turn.
export async function claimCodeSteering(
  userId: string,
  sessionId: string,
  input: {
    actor: string
    queuedId?: string
    id: string
    text: string
    receiptId: string
  },
) {
  const entry = await change(
    userId,
    sessionId,
    (row) => {
      if (
        row.hold ||
        row.delivering.length ||
        row.receipts.some((receipt) => receipt.id === input.id)
      )
        throw conflict()
      const index = row.items.findIndex((item) => item.id === input.id)
      let message: Entry

      if (input.queuedId) {
        const queued = row.items[index]

        if (
          !queued ||
          queued.id !== input.queuedId ||
          !['app', 'mcp'].includes(queued.source) ||
          (queued.actorUserId ?? userId) !== input.actor
        )
          throw conflict()
        if (queued.chat) {
          const text = queued.chat.message.parts
            .filter((part) => part.type === 'text')
            .map((part) => part.text)
            .join('')
            .trim()

          if (input.text !== text) throw conflict()
        }
        message = queued
        row.items.splice(index, 1)
      } else {
        if (index >= 0) throw conflict()
        message = {
          id: input.id,
          source: 'app',
          renderedText: input.text,
          actorUserId: input.actor,
          receivedAt: new Date().toISOString(),
        }
      }
      row.delivering = [message]
      row.deliveryStartedAt = new Date()
      row.steering = { receiptId: input.receiptId, queued: !!input.queuedId }

      return message
    },
    true,
  )

  if (!entry) throw conflict()

  return entry
}

function withholdDelivery(row: Queue) {
  const ids = row.delivering.map((item) => item.id)

  row.hold = {
    reason: 'delivery_unknown',
    at: new Date(),
    streamId: row.hold?.streamId,
    uncertain: ids,
    ...(row.steering ? { steeringReceipt: row.steering.receiptId } : {}),
  }
  row.items = [...row.delivering, ...row.items]
  row.delivering = []
  delete row.deliveryStartedAt
  delete row.steering
}

export function declineCodeSteering(
  userId: string,
  sessionId: string,
  receiptId: string,
  knownRefusal: boolean,
) {
  return change(userId, sessionId, (row) => {
    if (row.steering?.receiptId !== receiptId) return false
    if (knownRefusal) {
      if (row.steering.queued) row.items = [...row.delivering, ...row.items]
      row.delivering = []
      delete row.deliveryStartedAt
      delete row.steering
    } else withholdDelivery(row)

    return true
  })
}

// Explicit owner review may set the uncertain batch aside, never replay it.
// Leave the queue paused for a separate Resume, including after a later Stop.
export async function reviewCodeDelivery(userId: string, sessionId: string, revision: number) {
  const row = await codeQueue(userId, sessionId)

  if (
    !row?.hold ||
    row.revision !== revision ||
    row.hold.reason !== 'delivery_unknown' ||
    row.delivering.length
  )
    throw conflict()
  const { uncertain, steeringReceipt } = row.hold

  if (!uncertain?.length) throw conflict()
  const entries = row.items.filter((entry) => uncertain.includes(entry.id))

  if (entries.length !== uncertain.length) throw conflict()
  const seen = steeringReceipt
    ? (await agentMessages().findOne(
        {
          userId,
          sessionId,
          parts: { $elemMatch: { type: 'data-steering', 'data.id': steeringReceipt } },
        },
        { projection: { _id: 1 } },
      ))
      ? uncertain
      : []
    : (
        await agentMessages()
          .find(
            { userId, sessionId, messageId: { $in: uncertain } },
            { projection: { messageId: 1 } },
          )
          .toArray()
      ).map((message) => message.messageId)

  await change(userId, sessionId, (current) => {
    if (current.revision !== revision || current.hold?.reason !== 'delivery_unknown')
      throw conflict()
    current.items = current.items.filter((entry) => !uncertain.includes(entry.id))
    current.receipts = [
      ...current.receipts,
      ...entries.map((item) => ({ id: item.id, hash: hash(item), reviewedAt: new Date() })),
    ].slice(-256)
    current.hold = { reason: 'stop', at: new Date(), streamId: current.hold.streamId }

    return true
  })

  return entries.filter((entry) => !seen.includes(entry.id))
}

export async function codeQueueSweep() {
  if (!codeQueuesInstalled()) return []
  const stalled = await collection()
    .find({
      deliveryStartedAt: { $lt: new Date(Date.now() - 120000) },
      'delivering.0': { $exists: true },
    })
    .limit(32)
    .toArray()

  for (const row of stalled) {
    const { userId, sessionId } = row
    const { hasActiveAgentRunForSession } = await import('./run-activity')

    if (await hasActiveAgentRunForSession(userId, sessionId)) continue
    const evidence = await agentMessages()
      .find(
        { userId, sessionId, messageId: { $in: row.delivering.map((item) => item.id) } },
        { projection: { index: 1, messageId: 1 } },
      )
      .toArray()
    const lastIndex = Math.max(...evidence.map((message) => message.index))
    const confirmed = row.steering
      ? await agentMessages().findOne(
          {
            userId,
            sessionId,
            parts: { $elemMatch: { type: 'data-steering', 'data.id': row.steering.receiptId } },
          },
          { projection: { _id: 1 } },
        )
      : evidence.length === row.delivering.length &&
        (await agentMessages().findOne(
          { userId, sessionId, index: { $gt: lastIndex }, role: 'assistant' },
          { projection: { _id: 1 } },
        ))

    if (confirmed) await finishCodeDelivery(userId, sessionId, row.delivering)
    else
      await change(userId, sessionId, (current) => {
        if (row.revision !== current.revision) return false
        withholdDelivery(current)

        return true
      })
  }

  return collection()
    .find(
      {
        'items.0.id': { $type: 'string' },
        hold: { $exists: false },
        'delivering.0': { $exists: false },
      },
      { projection: { sessionId: 1, userId: 1 } },
    )
    .limit(500)
    .toArray()
}

export { installCodeQueues, codeQueue, codeQueueBlocked, codeQueueHeld } from './code-queue-store'

export {
  parkCodeMessages,
  takeCodeMessages,
  finishCodeDelivery,
  holdCodeQueue,
  resumeCodeQueue,
} from './code-queue-delivery'
