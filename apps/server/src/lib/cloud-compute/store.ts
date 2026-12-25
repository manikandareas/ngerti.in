import { db } from '@/lib/db'

import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { Seat } from '@/lib/billing/records'

export const stages = [
  'accepted',
  'preparing',
  'connecting',
  'queued',
  'running',
  'completed',
  'cancel_requested',
  'canceled',
  'failed',
  'reconciling',
] as const
export type Stage = (typeof stages)[number]
export const waiting: Stage[] = ['accepted', 'preparing', 'connecting', 'queued']
export const ended: Stage[] = ['failed', 'canceled', 'completed']
export type Operation = Seat & {
  _id: string
  source: 'manual' | 'chat' | 'task' | 'routine'
  ref: string
  state: Stage
  notify: boolean
  reason?: string
  createdAt: Date
  deadline: Date
  changedAt: Date
  allocationId: string
  generation: number
  revision: number
  version: string
  noticeRevision: number
  connectionId: string
  targetId?: string
  channelId?: string
  selectionId?: string
  chiefRevision?: number
  bindingRevision?: string
  placement?: string
  trigger?: { id: string; revision: number }
  messageId?: string
  streamId?: string
  dispatching?: boolean
  dispatchedAt?: Date
  runId?: string
  notifiedAt?: Date
}

export type ChannelPost = { id: string; text: string; metadata: MessageMetadata; files?: object[] }

// Park the queue payload separately from accounting and support projections.
// Only the ordinary private conversation delivery code consumes this record.
export type Parked = Seat & {
  _id: string
  targetId: string
  message: PendingUserMessage
  post?: ChannelPost
  posted?: boolean
}

export const operations = () => db().collection<Operation>('cloud_operations')
export const parked = () => db().collection<Parked>('agent_cloud_pending')

export async function prepareComputerStorage() {
  const queue = operations()

  await Promise.all([
    queue.createIndex({ teamId: 1, userId: 1, joinedAt: 1, createdAt: -1 }),
    queue.createIndex({ ref: 1 }, { unique: true }),
    queue.createIndex({ state: 1, deadline: 1 }),
    queue.createIndex({ allocationId: 1, generation: 1, createdAt: 1 }),
    queue.createIndex({ teamId: 1, userId: 1, channelId: 1, state: 1, createdAt: 1 }),
    queue.createIndex(
      { allocationId: 1 },
      { unique: true, partialFilterExpression: { dispatching: true } },
    ),
    queue.createIndex(
      { teamId: 1, userId: 1, targetId: 1, messageId: 1 },
      {
        unique: true,
        partialFilterExpression: { messageId: { $exists: true } },
      },
    ),
    queue.createIndex({ runId: 1 }, { unique: true, sparse: true }),
    parked().createIndex({ userId: 1, targetId: 1 }),
  ])
}
