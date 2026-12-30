import { db } from '@/lib/db'

export type Member = { teamId: string; userId: string }
export type Seat = Member & { joinedAt: Date }
export type Unit = 'ai_nano_usd' | 'computer_seconds'
export type Period = Seat & {
  _id: string
  start: Date
  end: Date
  source: 'manual' | 'pilot'
  sourceId: string
  plan: 'personal-v1'
  tariff: 'flash-v1'
  frozen?: 'refund' | 'dispute'
  refundId?: string
}

export type Account = {
  _id: string // Team ID, independent of its current owner.
  authority: 'cloud' | 'legacy'
  revision: number
  admissionFence?: string
  contactId: string
  contactJoinedAt: Date
  seat?: Seat
  suspended: boolean
  generation: number
  fence: number
}

export type Balance = {
  included: number
  unlimitedSpent?: number
  held: number
  debited: number
  expired: number
  reversed: number
  refunded: number
}

export type Bucket = Member &
  Balance & {
    _id: string
    periodId: string
    unit: Unit
    unlimited?: true
    thresholds?: { percent: number; at: Date }[]
    end: Date
    revision: number
  }

export type Entry = Member & {
  _id: string
  at: Date
  bucketId: string
  periodId: string
  unit: Unit
  operationId: string
  kind: 'grant' | 'hold' | 'debit' | 'release' | 'expire' | 'reverse' | 'refund' | 'loss'
  amount: number
  sponsored?: true
  sourceId?: string
}

export type Hold = Member & {
  _id: string
  operationId: string
  bucketId: string
  periodId: string
  unit: Unit
  amount: number
  sponsored?: true
  at: Date
  state: 'reserved' | 'dispatching' | 'pending' | 'settled' | 'released' | 'lost'
  deadline: Date
  pendingUntil?: Date
  generation: number
  fence: number
  runId?: string
  requestHash?: string
  outputLimit?: number
  dispatchedAt?: Date
  supportRef?: string
  receipt?: {
    reference: string
    actual: number
    supplierNanoUsd?: number
    exceededLimit?: true
    model?: string
    usage?: { cached: number; uncached: number; output: number }
    tariff?: 'flash-v1'
    tokens?: number
    at: Date
  }
  charged?: number
}

export type Allocation = Seat & {
  _id: string
  generation: number
  revision: number
  periodId: string
  live: boolean
  state:
    | 'provisioning'
    | 'ready'
    | 'running'
    | 'pausing'
    | 'paused'
    | 'unknown'
    | 'cleanup_pending'
    | 'deleted'
  desired: 'running' | 'paused' | 'deleted'
  deviceId: string
  template: string
  modelPayer: 'customer' | 'cloud' | 'none'
  connection?: { id: string; model: string; version: number }
  supplierKey: string
  machineId?: string
  diskId?: string
  restoredDisk?: {
    generation: number
    snapshotId: string
    snapshotSeq: number
    operationId: string
    confirmedAt: Date
  }
  workspace: string
  deadline: Date
  hardStop: Date
  lastObservedAt?: Date
  deleteReceipt?: string
  quarantinedAt?: Date
  retentionUntil?: Date
  idleUntil?: Date
  interactiveUntil?: Date
  lastInventoryAt?: Date
  observedState?: string
  issue?: string
  cleanupAfter?: Date
  supplierOperationId?: string
  joinedAtProvider?: Date
  noticeRevision?: number
  version?: string
  leaseUntil?: Date
  leaseRequest?: { id: string; expires: Date }
  supplierUsage?: {
    from: Date
    through: Date
    ratedUntil?: Date
    runningSeconds: number
    vcpuSeconds: number
    memGiBSeconds: number
    diskGiBSeconds: number
    egressBytes: number
    computeUSD: number
    diskUSD: number
    egressUSD: number
  }
}

export type Interval = Member & {
  _id: string
  allocationId: string
  generation: number
  holdId: string
  open: boolean
  requestedAt: Date
  readyAt?: Date
  cutoff: Date
  stoppedAt?: Date
  supplierStart?: Date
  supplierStartUnknown?: boolean
  supplierSeconds?: number
  customerSeconds?: number
}

export type Run = Seat & {
  _id: string
  actorId: string
  allocationId: string
  generation: number
  periodId: string
  revision: number
  fence: number
  worker: string
  startedAt?: Date
  streamId?: string
  source?: 'chat' | 'task' | 'routine'
  trigger?: { id: string; revision: number }
  channelId?: string
  completedAt?: Date
  refusal?: 'run_limit_reached' | 'managed_ai_exhausted'
  noticeRevision?: number
  sessionId: string
  cutoff: Date
  admissionFence?: string
  expiresAt: Date
  state: 'active' | 'stop_requested' | 'interrupted' | 'completed'
  binding: {
    revision: number
    connection: string
    credentialVersion: number
    payer: 'customer' | 'cloud'
    model: string
    consentVersion?: string
    processor?: string
    parent?: { sessionId: string; revision: number; chiefRevision?: number }
    chiefRevision?: number
  }
  spent: number
}

export type Event = Member & {
  _id: string
  kind:
    | 'grant'
    | 'access'
    | 'revoked'
    | 'provision'
    | 'resume'
    | 'pause'
    | 'delete'
    | 'stop'
    | 'usage'
    | 'incident'
    | 'refund'
  target: string
  generation?: number
  at: Date
  state: 'queued' | 'dispatching' | 'pending' | 'done'
  attempt: number
  nextAt: Date
  worker?: string
  leaseUntil?: Date
  receipt?: string
  observer?: { id: string; until: Date }
  providerOperationId?: string
  startedAt?: Date
  providerStep?: 'prepared' | 'ordered' | 'joining'
  providerAction?: 'suspend' | 'stop' | 'delete' | 'resume' | 'start' | 'create'
  providerAttempt?: number
  effectRevision?: number
  snapshotIds?: string[]
  maxMinutes?: number
}

export type AccessRequest = Seat & {
  _id: string
  at: Date
  revision: number
  state: 'pending' | 'accepted' | 'declined' | 'stale'
}

export type Audit = {
  _id: string
  teamId: string
  actorId: string
  action: string
  at: Date
  reason: string
  fingerprint: string
  result: { id: string; revision: number }
}

export function cloudStore() {
  const database = db()

  return {
    notices: database.collection<
      Seat & {
        _id: string
        version: string
        accepted: boolean
        revision: number
        decisionId: string
        updatedAt: Date
      }
    >('cloud_ai_notices'),
    accounts: database.collection<Account>('cloud_accounts'),
    periods: database.collection<Period>('cloud_periods'),
    buckets: database.collection<Bucket>('cloud_buckets'),
    journal: database.collection<Entry>('cloud_journal'),
    holds: database.collection<Hold>('cloud_holds'),
    allocations: database.collection<Allocation>('cloud_allocations'),
    intervals: database.collection<Interval>('cloud_intervals'),
    runs: database.collection<Run>('cloud_runs'),
    events: database.collection<Event>('cloud_outbox'),
    audit: database.collection<Audit>('cloud_audit'),
    requests: database.collection<AccessRequest>('cloud_access_requests'),
    activity:
      database.collection<Pick<Event, '_id' | 'kind' | 'teamId' | 'userId' | 'at' | 'target'>>(
        'cloud_activity',
      ),
    receipts: database.collection<{ _id: string; eventId: string; consumer: string; at: Date }>(
      'cloud_receipts',
    ),
    fleet: database.collection<{ _id: string; claimed: number }>('cloud_fleet'),
  }
}
