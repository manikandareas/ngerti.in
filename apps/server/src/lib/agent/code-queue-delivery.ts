import { AppError } from '@/lib/errors'
import { TRANSCRIPT_SOURCES, wakeUpKey } from './pending-message-types'
import { conflict, hash, change } from './code-queue-store'
import type { Entry, Control } from './code-queue-store'

export async function parkCodeMessages(
  userId: string,
  sessionId: string,
  items: readonly Entry[],
  front = false,
  resumeRevision?: number,
) {
  return change(
    userId,
    sessionId,
    (row) => {
      if (resumeRevision !== undefined) {
        if (row.revision !== resumeRevision || row.hold?.reason !== 'stop' || row.delivering.length)
          throw conflict()
        row.resumedRun = row.hold.streamId
        delete row.hold
      }
      const next: Entry[] = []

      for (const item of items) {
        const key = wakeUpKey(item)
        const prior = [...row.items, ...row.delivering, ...next].find(
          (entry) => entry.id === item.id,
        )
        const receipt = row.receipts.find((entry) => entry.id === item.id)

        if ((prior && hash(prior) !== hash(item)) || (receipt && receipt.hash !== hash(item)))
          throw conflict()
        if (front) {
          row.delivering = row.delivering.filter((entry) => entry.id !== item.id)
          if (!row.delivering.length) delete row.deliveryStartedAt
        }
        if (
          receipt ||
          [...row.items, ...row.delivering, ...next].some(
            (entry) => entry.id === item.id || (key && wakeUpKey(entry) === key),
          )
        )
          continue
        next.push(item)
      }
      row.items = front ? [...next, ...row.items] : [...row.items, ...next]

      return true
    },
    true,
  )
}
export async function takeCodeMessages(
  userId: string,
  sessionId: string,
  match: (item: Entry) => boolean,
  operation: 'discard' | 'take' | 'promote' = 'take',
) {
  return change(userId, sessionId, (row) => {
    if (operation !== 'discard' && (row.hold || row.delivering.length)) return []
    if (
      operation === 'discard' &&
      row.hold?.uncertain?.some((id) => row.items.some((item) => item.id === id && match(item)))
    )
      throw conflict()
    const selected = row.items.filter(match)

    if (operation === 'promote') {
      const waiting = row.items.filter(
        (item) =>
          (TRANSCRIPT_SOURCES as readonly string[]).includes(item.source) &&
          (item.chat || (item.actorUserId ?? userId) === userId),
      )

      if (selected.some((entry, index) => waiting[index]?.id !== entry.id)) return []
    }
    row.items = row.items.filter((item) => !match(item))
    if (operation === 'promote' && selected.length) {
      row.delivering = selected
      row.deliveryStartedAt = new Date()
    }

    return selected
  })
}
export async function finishCodeDelivery(
  userId: string,
  sessionId: string,
  items: readonly Entry[],
) {
  const ids = new Set(items.map((item) => item.id))

  return change(userId, sessionId, (row) => {
    for (const entry of row.delivering)
      if (ids.has(entry.id)) row.receipts.push({ id: entry.id, hash: hash(entry) })
    row.receipts = row.receipts.slice(-256)
    row.delivering = row.delivering.filter((item) => !ids.has(item.id))
    if (!row.delivering.length) {
      delete row.deliveryStartedAt
      delete row.steering
    }

    return true
  })
}

export function holdCodeQueue(
  userId: string,
  sessionId: string,
  streamId?: string,
  reason: NonNullable<Control['hold']>['reason'] = 'stop',
) {
  return change(
    userId,
    sessionId,
    (row) => {
      if (streamId && row.resumedRun === streamId) return false
      if (row.hold?.reason === 'delivery_unknown') {
        if (reason !== 'stop' || (streamId && row.hold.streamId === streamId)) return false
        row.stopSequence = (row.stopSequence ?? 0) + 1
        if (streamId) row.hold.streamId = streamId

        return true
      }
      if (streamId && row.hold?.streamId && row.hold.streamId !== streamId && reason === 'stop')
        return false
      row.stopSequence = (row.stopSequence ?? 0) + 1
      row.hold = { at: new Date(), streamId, reason }

      return true
    },
    true,
  )
}
export function resumeCodeQueue(userId: string, sessionId: string, revision: number) {
  return change(userId, sessionId, (row) => {
    if (row.revision !== revision || !row.hold) throw conflict()
    if (row.delivering.length || row.hold.reason === 'delivery_unknown')
      throw new AppError(
        409,
        'delivery_unknown',
        'Reconcile the previous delivery before resuming.',
      )
    row.resumedRun = row.hold.streamId
    delete row.hold

    return true
  })
}
