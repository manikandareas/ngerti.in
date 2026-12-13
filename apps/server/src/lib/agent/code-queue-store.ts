import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { agentConversations } from './db/shared'
import type { PendingUserMessage } from './pending-message-types'

export type Entry = PendingUserMessage
export type Control = {
  revision: number
  stopSequence?: number
  hold?: {
    streamId?: string
    at: Date
    reason: 'stop' | 'delivery_unknown'
    uncertain?: string[]
    steeringReceipt?: string
  }
  resumedRun?: string
  items: Entry[]
  delivering: Entry[]
  deliveryStartedAt?: Date
  steering?: { receiptId: string; queued: boolean }
  receipts: { id: string; hash: string; reviewedAt?: Date }[]
}
export type Queue = Control & {
  _id: string
  userId: string
  sessionId: string
  workspaceId?: string
}
export const collection = () => db().collection<Queue>('agent_code_queues')
const identity = (userId: string, sessionId: string) => JSON.stringify([userId, sessionId])

export const conflict = () =>
  new AppError(409, 'queue_conflict', 'The queue changed. Refresh before trying again.')
export const hash = (item: Entry) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        item.source,
        item.actorUserId,
        item.chat?.message.parts ?? item.renderedText,
        item.chat?.decisionReplyTo,
      ]),
    )
    .digest('hex')

// Installed together with the queue starter. Redis still owns cross-replica run reservations.
let installed = false

export const codeQueuesInstalled = () => installed

export async function installCodeQueues() {
  await collection().createIndex({ 'items.0.id': 1 }, { sparse: true })
  await collection().createIndex({ deliveryStartedAt: 1 }, { sparse: true })
  installed = true
}
export async function codeQueue(userId: string, sessionId: string) {
  if (!installed) return null

  return collection().findOne({ _id: identity(userId, sessionId) })
}

export async function codeQueueBlocked(userId: string, sessionId: string) {
  if (!installed) return false

  return Boolean(
    await collection().findOne(
      {
        _id: identity(userId, sessionId),
        $or: [{ hold: { $exists: true } }, { 'delivering.0': { $exists: true } }],
      },
      { projection: { _id: 1 } },
    ),
  )
}

export async function codeQueueHeld(userId: string, sessionId: string) {
  if (!installed) return false

  return !!(await collection().findOne(
    { _id: identity(userId, sessionId), hold: { $exists: true } },
    { projection: { _id: 1 } },
  ))
}
// All queue mutations, including Stop and promotion, linearize on this revision.
// A missing store row is not permission to downgrade a Project send to process memory.
export async function change<T>(
  userId: string,
  sessionId: string,
  mutate: (queue: Queue) => T,
  create = false,
): Promise<T | undefined> {
  if (!installed) return undefined
  const _id = identity(userId, sessionId)

  for (let retry = 0; retry < 16; retry++) {
    let row = await collection().findOne({ _id })

    if (!row && !create) return undefined
    if (create) {
      const task = await agentConversations().findOne(
        { userId, sessionId, 'workspace.projectId': { $exists: true } },
        { projection: { workspace: 1, archivedAt: 1, projectRecoveryId: 1 } },
      )

      if (!task?.workspace?.projectId) {
        if (row)
          throw new AppError(
            409,
            'project_binding_conflict',
            'This queue no longer belongs to the current checkout.',
          )

        return undefined
      }
      if (task.projectRecoveryId)
        throw new AppError(
          409,
          'project_history_recovery',
          'Resolve the unfinished rewind before sending.',
        )
      if (task.archivedAt)
        throw new AppError(409, 'task_archived', 'Restore this task before sending.')
      if (row?.workspaceId && row.workspaceId !== task.workspace.workspaceId)
        throw new AppError(
          409,
          'project_binding_conflict',
          'Check the current checkout before sending.',
        )
      row ??= { _id, userId, sessionId, revision: 0, items: [], delivering: [], receipts: [] }
      row.workspaceId = task.workspace.workspaceId
    }
    if (!row) return undefined
    const revision = row.revision
    const result = mutate(row)

    if (result === false || (Array.isArray(result) && !result.length)) return result
    // Leave room for Stop, recovery and delivery receipts even at capacity.
    if (
      row.items.length + row.delivering.length > 512 ||
      Buffer.byteLength(JSON.stringify([...row.items, ...row.delivering]), 'utf8') > 14_000_000
    )
      throw new AppError(
        413,
        'code_queue_full',
        'The task queue is full. Wait for delivery or remove a message.',
      )
    row.revision++
    if (!row.items.length && !row.delivering.length && !row.hold) delete row.workspaceId
    try {
      const saved = await collection().replaceOne({ _id, revision }, row, {
        upsert: revision === 0,
      })

      if (saved.matchedCount || saved.upsertedCount) return result
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error
    }
  }
  throw conflict()
}
