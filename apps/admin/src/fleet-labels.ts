import type {
  AllocationIssue,
  CleanupState,
  Computer,
  ComputerLease,
  Freshness,
  IntervalSettlement,
  ObservedState,
  PendingKind,
  RetentionState,
  StateAlignment,
} from './api'

export type ComputerFilter =
  'all' | 'running' | 'paused' | 'pending' | 'drift' | 'cleanup' | 'quarantined'

export const COMPUTER_FILTERS: { value: ComputerFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'running', label: 'Running' },
  { value: 'paused', label: 'Paused' },
  { value: 'pending', label: 'Pending confirmation' },
  { value: 'drift', label: 'Drift and issues' },
  { value: 'cleanup', label: 'Cleanup and retention' },
  { value: 'quarantined', label: 'Quarantined' },
]

const OBSERVED_LABELS: Record<ObservedState, string> = {
  provisioning: 'Provisioning',
  ready: 'Ready',
  running: 'Running',
  pausing: 'Pausing',
  paused: 'Paused',
  deleting: 'Deleting',
  deleted: 'Deleted',
  missing: 'Missing',
  unreachable: 'Unreachable',
  error: 'Error',
  unknown: 'Unknown',
}

const ISSUE_LABELS: Record<AllocationIssue, string> = {
  restored_state: 'Restored from backup · verify before release',
  state_mismatch: 'Allocation and observed state differ',
  unexpected_running: 'Running without active authority',
  missing_machine: 'Machine missing from supplier inventory',
  unmatched_machine: 'Unmatched supplier machine',
  stop_pending: 'Stop awaiting supplier confirmation',
  stop_overdue: 'Stop deadline exceeded',
  stop_failed: 'Stop request failed',
  cleanup_pending: 'Deletion awaiting confirmation',
  cleanup_overdue: 'Cleanup deadline exceeded',
  cleanup_failed: 'Cleanup failed',
  snapshots_retained: 'Snapshots still retained',
  disk_unsynced: 'Disk state unverified',
  inventory_stale: 'Inventory scan stale',
  lease_expired: 'Active lease expired',
  setup_failed: 'Setup failed',
  spec_mismatch: 'Observed machine size differs',
  supplier_unknown: 'Supplier state uncertain',
  retention_expired: 'Retention window ended',
  unknown_issue: 'Unclassified fleet issue',
}

const ALIGNMENT_LABELS: Record<StateAlignment, string> = {
  aligned: 'Aligned',
  pending: 'Pending confirmation',
  drift: 'State drift',
  unobserved: 'Not observed',
}

const FRESHNESS_LABELS: Record<Freshness, string> = {
  fresh: 'Fresh',
  stale: 'Stale',
  unobserved: 'Not scanned',
}

const RETENTION_LABELS: Record<RetentionState, string> = {
  none: 'No disk',
  retained: 'Retained',
  expiring: 'Expiring soon',
  cleanup_due: 'Cleanup due',
  cleanup_pending: 'Deletion pending',
}

const CLEANUP_LABELS: Record<CleanupState, string> = {
  none: 'Not scheduled',
  scheduled: 'Scheduled',
  pending: 'Deletion pending',
  overdue: 'Cleanup overdue',
  failed: 'Cleanup failed',
}

const PENDING_KIND_LABELS: Record<PendingKind, string> = {
  provision: 'Provision confirmation',
  resume: 'Resume confirmation',
  pause: 'Pause confirmation',
  stop: 'Run stop confirmation',
  delete: 'Deletion confirmation',
  settlement: 'Usage settlement',
  reconciliation: 'State reconciliation',
}

const SETTLEMENT_LABELS: Record<IntervalSettlement, string> = {
  open: 'Open',
  pending: 'Pending',
  settled: 'Settled',
  released: 'Released',
  lost: 'Platform loss',
  unlinked: 'Unlinked',
}

const LEASE_STATE_LABELS: Record<ComputerLease['state'], string> = {
  active: 'Active lease',
  stop_requested: 'Stop requested',
  interrupted: 'Interrupted',
  completed: 'Completed',
}

const LEASE_SOURCE_LABELS: Record<NonNullable<ComputerLease['source']>, string> = {
  chat: 'Chat',
  task: 'Task',
  routine: 'Routine',
}

const REFUSAL_LABELS: Record<NonNullable<ComputerLease['refusal']>, string> = {
  run_limit_reached: 'Run limit reached',
  managed_ai_exhausted: 'AI credits used up',
}

function pick<T extends string>(map: Record<T, string>, key: string | undefined, fallback: string) {
  return key && Object.hasOwn(map, key) ? map[key as T] : fallback
}

export const observedStateLabel = (state?: ObservedState) =>
  state ? pick(OBSERVED_LABELS, state, 'Unknown') : 'Not observed'

export const issueLabel = (issue: AllocationIssue) =>
  pick(ISSUE_LABELS, issue, 'Unclassified fleet issue')

export const alignmentLabel = (alignment: StateAlignment) =>
  pick(ALIGNMENT_LABELS, alignment, 'Not observed')

export const freshnessLabel = (freshness: Freshness) =>
  pick(FRESHNESS_LABELS, freshness, 'Not scanned')

export const retentionLabel = (state: RetentionState) => pick(RETENTION_LABELS, state, 'No disk')

export const cleanupLabel = (state: CleanupState) => pick(CLEANUP_LABELS, state, 'Not scheduled')

export const pendingKindLabel = (kind: PendingKind) =>
  pick(PENDING_KIND_LABELS, kind, 'Pending confirmation')

export const settlementLabel = (state: IntervalSettlement) =>
  pick(SETTLEMENT_LABELS, state, 'Pending')

export const leaseStateLabel = (state: ComputerLease['state']) =>
  pick(LEASE_STATE_LABELS, state, 'Unknown')

export const leaseSourceLabel = (source?: ComputerLease['source']) =>
  source ? pick(LEASE_SOURCE_LABELS, source, '') : ''

export const refusalLabel = (refusal?: ComputerLease['refusal']) =>
  refusal ? pick(REFUSAL_LABELS, refusal, '') : ''

export function hasFleetAlert(m: Computer): boolean {
  const { deadlines, cleanup } = m
  return (
    m.stateAlignment === 'drift' ||
    Boolean(m.issue) ||
    cleanup.state === 'failed' ||
    cleanup.state === 'overdue' ||
    deadlines.setupOverdue ||
    deadlines.idleOverdue ||
    deadlines.hardStopOverdue ||
    deadlines.cutoffOverdue ||
    deadlines.cleanupOverdue
  )
}

export function matchesComputerFilter(m: Computer, filter: ComputerFilter): boolean {
  switch (filter) {
    case 'all':
      return true
    case 'running':
      return m.state === 'running' || m.state === 'ready'
    case 'paused':
      return m.state === 'paused'
    case 'pending':
      return (
        m.pending.length > 0 ||
        ['provisioning', 'pausing', 'unknown', 'cleanup_pending'].includes(m.state)
      )
    case 'drift':
      return m.stateAlignment === 'drift' || Boolean(m.issue) || m.incidents.length > 0
    case 'cleanup':
      return (
        ['pending', 'overdue', 'failed'].includes(m.cleanup.state) ||
        ['cleanup_due', 'cleanup_pending', 'expiring'].includes(m.retentionState)
      )
    case 'quarantined':
      return m.quarantined
  }
}
