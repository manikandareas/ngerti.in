import { createHash } from 'node:crypto'

import { db } from '@/lib/db'

import { proactiveOwners } from './chief-store'

import type { Audience } from './chief-store'
import type { ProactiveChange, ProactivePriority } from './proactive'
import type { ProactiveSignal } from './proactive-signals'

export type SourceReference = {
  triggerId?: string
  goalId?: string
  watchId?: string
  questionId?: string
  questionSessionId?: string
  signals?: Pick<ProactiveSignal, 'ref' | 'accountRef'>[]
}
export type StoredReport = Audience & {
  _id: string
  sourceBotId: string
  streamId: string
  checkId?: string
  kind: 'finding' | 'goal' | 'watch' | 'reminder' | 'legacy'
  topic: string
  change?: ProactiveChange
  priority: ProactivePriority
  manual?: boolean
  forBriefing?: true
  summary?: string
  fingerprint: string
  refs: SourceReference
  createdAt: Date
  eligibleAt: Date
  status: 'pending' | 'claimed' | 'delivered' | 'suppressed' | 'quarantined'
  deliveryId?: string
  deliveredAt?: Date
}
export type DeliveryKind = 'urgent' | 'manual' | 'normal' | 'digest' | 'receipt'
export type Delivery = Audience & {
  _id: string
  messageId: string
  reportIds: string[]
  kind: DeliveryKind
  day: string
  revision: number
  chiefRevision: number
  dmChannelId: string
  chiefBotId: string
  state: 'claimed' | 'persisted' | 'cancelled'
  leaseToken: string
  leaseUntil: Date
  attempts: number
  retryAt: Date
  createdAt: Date
  persistedAt?: Date
  announcedAt?: Date
  announcingUntil?: Date
  announcementAttempts?: number
  pendingDevices?: string[]
  activitySeq?: number
}

export const proactiveReports = () => db().collection<StoredReport>('agent_proactive_reports')
export const proactiveDeliveries = () => db().collection<Delivery>('agent_proactive_deliveries')
export function occurrenceId(...parts: (string | number | undefined)[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

export async function setupProactiveDeliveryIndexes() {
  await proactiveOwners().createIndex({ teamId: 1, ownerId: 1 }, { unique: true })
  await proactiveOwners().createIndex({ ownerId: 1, chiefRevision: 1 })
  const drafts = db().collection('agent_proactive_drafts')

  await drafts.createIndex(
    { target: 1 },
    {
      unique: true,
      partialFilterExpression: { state: { $in: ['executing', 'uncertain'] } },
    },
  )
  await drafts.createIndex({ teamId: 1, ownerId: 1, sessionId: 1, state: 1 })
  const reports = proactiveReports()

  await reports.createIndex({ teamId: 1, ownerId: 1, status: 1, eligibleAt: 1 })
  await reports.createIndex({ status: 1, eligibleAt: 1, priority: 1 })
  await reports.createIndex({ teamId: 1, ownerId: 1, sourceBotId: 1, topic: 1, deliveredAt: -1 })
  await reports.createIndex({ streamId: 1, status: 1 })
  await reports.createIndex({ checkId: 1, sourceBotId: 1 }, { sparse: true })
  const deliveries = proactiveDeliveries()

  await deliveries.createIndex(
    { teamId: 1, ownerId: 1, day: 1 },
    {
      unique: true,
      partialFilterExpression: { kind: 'digest', state: { $in: ['claimed', 'persisted'] } },
    },
  )
  await deliveries.createIndex({ teamId: 1, ownerId: 1, state: 1, persistedAt: -1 })
  await deliveries.createIndex({ state: 1, retryAt: 1, leaseUntil: 1 })
  await deliveries.createIndex({ state: 1, announcedAt: 1, announcingUntil: 1 })
  await deliveries.createIndex(
    { teamId: 1, ownerId: 1, dmChannelId: 1, messageId: 1 },
    { unique: true },
  )
}
