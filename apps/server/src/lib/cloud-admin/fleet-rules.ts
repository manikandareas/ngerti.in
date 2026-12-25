import { COMPUTER_HOURLY_NANO_USD, RETENTION_WARN_MS, STALE_INVENTORY_MS } from './fleet-types'

import type {
  AllocationIssue,
  ComputerCleanup,
  ComputerDeadlines,
  Freshness,
  IntervalSettlement,
  ObservedState,
  PendingConfirmation,
  PendingKind,
  RetentionState,
  StateAlignment,
} from './fleet-types'
import type { Allocation, Event, Hold, Interval, Run } from '@/lib/billing/records'

export type FleetAllocation = Allocation & {
  idleUntil?: Date
  lastInventoryAt?: Date
  observedState?: string
  issue?: string
  cleanupAfter?: Date
}

export type OutboxKind = 'provision' | 'resume' | 'pause' | 'delete' | 'stop'
export const OUTBOX_KINDS: OutboxKind[] = ['provision', 'resume', 'pause', 'delete', 'stop']

function aliasMap<T extends string>(groups: readonly (readonly [T, ...(readonly string[])])[]) {
  const out: Record<string, T> = {}

  for (const [canonical, ...aliases] of groups) {
    out[canonical] = canonical
    for (const alias of aliases) out[alias] = canonical
  }

  return out
}

const OBSERVED_ALIASES = aliasMap<ObservedState>([
  ['provisioning', 'creating', 'starting', 'resuming'],
  ['ready'],
  ['running'],
  ['pausing', 'stopping', 'suspending'],
  ['paused', 'stopped', 'suspended'],
  ['deleting', 'cleanup_pending'],
  ['deleted'],
  ['missing', 'not_found', 'absent'],
  ['unreachable', 'offline'],
  ['error', 'failed'],
  ['unknown'],
])

const ISSUE_ALIASES = aliasMap<AllocationIssue>([
  ['restored_state'],
  ['state_mismatch', 'state_drift', 'drift'],
  ['unexpected_running', 'running_without_authority', 'unauthorized_running'],
  ['missing_machine', 'machine_missing', 'unexpected_missing', 'not_found'],
  ['unmatched_machine'],
  ['stop_pending'],
  ['stop_overdue', 'overdue_stop'],
  ['stop_failed', 'pause_failed'],
  ['cleanup_pending', 'deletion_pending'],
  ['cleanup_overdue', 'deletion_overdue'],
  ['cleanup_failed', 'delete_failed', 'deletion_failed'],
  ['snapshots_retained', 'snapshot_cleanup_pending', 'snapshot_pending'],
  ['disk_unsynced', 'disk_mismatch', 'disk_missing', 'storage_unsynced'],
  ['inventory_stale', 'stale_inventory', 'inventory_failed'],
  ['lease_expired', 'expired_lease'],
  ['setup_failed', 'provision_failed', 'join_failed'],
  ['spec_mismatch', 'size_mismatch'],
  ['supplier_unknown', 'supplier_error', 'provider_error'],
  ['retention_expired', 'retention_overdue'],
  ['unknown_issue'],
])

const ALIGN_RULES: Record<string, { aligned: ObservedState[]; pending?: ObservedState[] }> = {
  provisioning: { aligned: ['provisioning'], pending: ['ready', 'running'] },
  ready: { aligned: ['ready', 'running'] },
  running: { aligned: ['ready', 'running'] },
  pausing: { aligned: [], pending: ['pausing', 'running', 'ready', 'paused'] },
  paused: { aligned: ['paused'] },
  cleanup_pending: { aligned: [], pending: ['deleting', 'deleted', 'missing'] },
  deleted: { aligned: ['deleted', 'missing'] },
}

export function normalizeObservedState(raw?: string): ObservedState | undefined {
  const key = raw?.trim().toLowerCase()

  if (!key) return undefined

  return Object.hasOwn(OBSERVED_ALIASES, key) ? OBSERVED_ALIASES[key] : 'unknown'
}

export function normalizeAllocationIssue(raw?: string): AllocationIssue | undefined {
  const key = raw?.trim().toLowerCase()

  if (!key) return undefined

  return Object.hasOwn(ISSUE_ALIASES, key) ? ISSUE_ALIASES[key] : 'unknown_issue'
}

export function alignState(state: string, observed?: ObservedState): StateAlignment {
  if (!observed) return 'unobserved'
  const rule = Object.hasOwn(ALIGN_RULES, state) ? ALIGN_RULES[state] : undefined

  if (!rule) return 'drift'
  if (rule.aligned.includes(observed)) return 'aligned'
  if (rule.pending?.includes(observed)) return 'pending'

  return 'drift'
}

export function inventoryFreshness(now: Date, lastInventoryAt?: Date): Freshness {
  if (!lastInventoryAt || !Number.isFinite(lastInventoryAt.getTime())) return 'unobserved'

  return now.getTime() - lastInventoryAt.getTime() > STALE_INVENTORY_MS ? 'stale' : 'fresh'
}

export function retentionState(
  now: Date,
  input: {
    state: string
    desired: string
    disk: boolean
    retentionUntil?: Date
    cleanupAfter?: Date
  },
): RetentionState {
  if (input.state === 'cleanup_pending' || input.desired === 'deleted') return 'cleanup_pending'
  const cleanupDue = Boolean(input.cleanupAfter && input.cleanupAfter <= now)
  const retentionDue = Boolean(input.retentionUntil && input.retentionUntil <= now)

  if (cleanupDue || retentionDue) return 'cleanup_due'
  if (!input.disk) return 'none'
  if (input.retentionUntil && input.retentionUntil.getTime() - now.getTime() <= RETENTION_WARN_MS)
    return 'expiring'

  return 'retained'
}

export function estimateComputerCostNanoUsd(seconds: number): number {
  return Math.ceil((Math.max(0, seconds) * COMPUTER_HOURLY_NANO_USD) / 3600)
}

export function settlementOf(interval: Interval, hold?: Hold): IntervalSettlement {
  if (!hold) return interval.open ? 'open' : 'unlinked'
  if (hold.state === 'settled') return 'settled'
  if (hold.state === 'released') return 'released'
  if (hold.state === 'lost') return 'lost'
  if (hold.state === 'pending') return 'pending'

  return interval.open ? 'open' : 'pending'
}

export function projectDeadlines(
  now: Date,
  m: FleetAllocation,
  current?: Interval,
): ComputerDeadlines {
  const runningLike = m.state === 'ready' || m.state === 'running'
  const activeMachine = m.state !== 'paused' && m.state !== 'deleted'

  return {
    setupOverdue: m.state === 'provisioning' && m.deadline <= now,
    idleOverdue: Boolean(runningLike && m.idleUntil && m.idleUntil <= now),
    hardStopOverdue: activeMachine && m.hardStop <= now,
    cutoffOverdue: Boolean(current?.open && current.cutoff <= now),
    cleanupOverdue: Boolean(m.cleanupAfter && m.cleanupAfter <= now && m.state !== 'deleted'),
  }
}

function deriveCleanupState(input: {
  failed: boolean
  overdue: boolean
  pending: boolean
  hasSchedule: boolean
}): ComputerCleanup['state'] {
  if (input.failed) return 'failed'
  if (input.overdue) return 'overdue'
  if (input.pending) return 'pending'

  return input.hasSchedule ? 'scheduled' : 'none'
}

export function projectCleanup(
  now: Date,
  m: FleetAllocation,
  issue: AllocationIssue | undefined,
  deleteEvent?: Event,
): ComputerCleanup {
  const after = (m.cleanupAfter ?? m.retentionUntil)?.toISOString()
  const attempts = deleteEvent?.attempt ?? 0
  const failed = issue === 'cleanup_failed' || (deleteEvent?.state === 'pending' && attempts > 1)
  const overdue = Boolean(m.cleanupAfter && m.cleanupAfter <= now && m.state !== 'deleted')
  const pending = m.state === 'cleanup_pending' || m.desired === 'deleted' || Boolean(deleteEvent)

  return {
    state: deriveCleanupState({ failed, overdue, pending, hasSchedule: Boolean(after) }),
    after,
    attempts,
    confirmed: Boolean(m.deleteReceipt),
  }
}

function outboxPendingState(now: Date, evt: Event): PendingConfirmation['state'] {
  if (evt.state === 'pending' || Boolean(evt.leaseUntil && evt.leaseUntil <= now)) return 'overdue'

  return evt.state === 'dispatching' ? 'dispatching' : 'queued'
}

function stateFallback(
  now: Date,
  m: FleetAllocation,
  deadlines: ComputerDeadlines,
  current?: Interval,
): PendingConfirmation | undefined {
  const { generation } = m

  if (m.state === 'pausing') {
    const since = (current?.cutoff ?? m.lastObservedAt ?? now).toISOString()

    return {
      kind: 'pause',
      state: deadlines.cutoffOverdue ? 'overdue' : 'pending',
      since,
      generation,
    }
  }
  if (m.state === 'cleanup_pending') {
    const since = (m.cleanupAfter ?? m.retentionUntil ?? m.lastObservedAt ?? now).toISOString()

    return {
      kind: 'delete',
      state: deadlines.cleanupOverdue ? 'overdue' : 'pending',
      since,
      generation,
    }
  }
  if (m.state === 'unknown') {
    const since = (m.lastInventoryAt ?? m.lastObservedAt ?? now).toISOString()

    return { kind: 'reconciliation', state: 'pending', since, generation }
  }

  return undefined
}

export function projectPending(input: {
  now: Date
  allocation: FleetAllocation
  deadlines: ComputerDeadlines
  current?: Interval
  activeRun?: Run | null
  outbox: Event[]
  pendingHolds: Hold[]
}): PendingConfirmation[] {
  const { now, allocation: m, deadlines, current, activeRun, outbox, pendingHolds } = input
  const items: PendingConfirmation[] = []
  const seen = new Set<PendingKind>()

  for (const evt of outbox) {
    if (!OUTBOX_KINDS.includes(evt.kind as OutboxKind)) continue
    const kind = evt.kind as OutboxKind

    seen.add(kind)
    items.push({
      kind,
      state: outboxPendingState(now, evt),
      since: evt.at.toISOString(),
      attempts: evt.attempt,
      generation: evt.generation,
    })
  }
  if (activeRun?.state === 'stop_requested' && !seen.has('stop')) {
    items.push({
      kind: 'stop',
      state: activeRun.expiresAt <= now ? 'overdue' : 'pending',
      since: (activeRun.startedAt ?? now).toISOString(),
      generation: activeRun.generation,
    })
  }
  const fallback = stateFallback(now, m, deadlines, current)

  if (fallback && !seen.has(fallback.kind)) items.push(fallback)
  for (const hold of pendingHolds) {
    const overdue =
      Boolean(hold.pendingUntil && hold.pendingUntil <= now) ||
      (hold.state === 'dispatching' && hold.deadline <= now)

    items.push({
      kind: 'settlement',
      state: overdue ? 'overdue' : 'pending',
      since: hold.at.toISOString(),
      generation: hold.generation,
    })
  }

  return items
}
