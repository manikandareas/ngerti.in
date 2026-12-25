export const STALE_INVENTORY_MS = 10 * 60_000
export const RETENTION_WARN_MS = 3 * 86_400_000
export const COMPUTER_HOURLY_NANO_USD = 17_000_000

export type ObservedState =
  | 'provisioning'
  | 'ready'
  | 'running'
  | 'pausing'
  | 'paused'
  | 'deleting'
  | 'deleted'
  | 'missing'
  | 'unreachable'
  | 'error'
  | 'unknown'

export type AllocationIssue =
  | 'restored_state'
  | 'state_mismatch'
  | 'unexpected_running'
  | 'missing_machine'
  | 'unmatched_machine'
  | 'stop_pending'
  | 'stop_overdue'
  | 'stop_failed'
  | 'cleanup_pending'
  | 'cleanup_overdue'
  | 'cleanup_failed'
  | 'snapshots_retained'
  | 'disk_unsynced'
  | 'inventory_stale'
  | 'lease_expired'
  | 'setup_failed'
  | 'spec_mismatch'
  | 'supplier_unknown'
  | 'retention_expired'
  | 'unknown_issue'

export type StateAlignment = 'aligned' | 'pending' | 'drift' | 'unobserved'
export type Freshness = 'fresh' | 'stale' | 'unobserved'
export type RetentionState = 'none' | 'retained' | 'expiring' | 'cleanup_due' | 'cleanup_pending'
export type CleanupState = 'none' | 'scheduled' | 'pending' | 'overdue' | 'failed'
export type IntervalSettlement = 'open' | 'pending' | 'settled' | 'released' | 'lost' | 'unlinked'
export type PendingKind =
  'provision' | 'resume' | 'pause' | 'stop' | 'delete' | 'settlement' | 'reconciliation'

export type ComputerDeadlines = {
  setupOverdue: boolean
  idleOverdue: boolean
  hardStopOverdue: boolean
  cutoffOverdue: boolean
  cleanupOverdue: boolean
}

export type ComputerLease = {
  generation: number
  state: 'active' | 'stop_requested' | 'interrupted' | 'completed'
  active: boolean
  expired: boolean
  worker: string
  drained: boolean
  source?: 'chat' | 'task' | 'routine'
  startedAt?: string
  completedAt?: string
  expiresAt: string
  cutoff: string
  refusal?: 'run_limit_reached' | 'managed_ai_exhausted'
}

export type ComputerInterval = {
  operation: string
  generation: number
  open: boolean
  requested: string
  ready?: string
  cutoff: string
  stopped?: string
  reservedSeconds?: number
  customerSeconds?: number
  supplierSeconds?: number
  overheadSeconds?: number
  settlement: IntervalSettlement
  estimatedCostNanoUsd: number | null
  costBasis: 'settled_estimate' | 'running_estimate' | 'unreported'
}

export type PendingConfirmation = {
  kind: PendingKind
  state: 'queued' | 'dispatching' | 'pending' | 'overdue'
  since: string
  attempts?: number
  generation?: number
}

export type ComputerCleanup = {
  state: CleanupState
  after?: string
  attempts: number
  confirmed: boolean
}

export type ComputerIncident = {
  ref: string
  kind: string
  state: string
  at: string
  generation?: number
}

export type ComputerActions = {
  canPause: boolean
  canQuarantine: boolean
  canRelease: boolean
  canDrain: boolean
}

export type Computer = {
  teamId: string
  userId: string
  id: string
  generation: number
  revision: number
  state: string
  desired: string
  observedState?: ObservedState
  stateAlignment: StateAlignment
  lastSeen?: string
  lastInventoryAt?: string
  freshness: Freshness
  lastActivity?: string
  lease?: string
  worker?: string
  drained: boolean
  quarantined: boolean
  disk: boolean
  deadline: string
  hardStop: string
  idleUntil?: string
  cutoff?: string
  retention?: string
  cleanupAfter?: string
  retentionState: RetentionState
  payer: string
  requested?: string
  stopped?: string
  supplierSeconds?: number
  customerSeconds?: number
  issue?: AllocationIssue
  deadlines: ComputerDeadlines
  lastLease?: ComputerLease
  pending: PendingConfirmation[]
  intervals: ComputerInterval[]
  supplierUsage?: {
    from: string
    through: string
    runningSeconds: number
    vcpuSeconds: number
    memGiBSeconds: number
    diskGiBSeconds: number
    egressBytes: number
    computeNanoUsd: number
    diskNanoUsd: number
    egressNanoUsd: number
  }
  cleanup: ComputerCleanup
  incidents: ComputerIncident[]
  actions: ComputerActions
}

export type FleetSummary = {
  drifted: number
  staleInventory: number
  cleanupPending: number
  pendingStops: number
  lastInventoryAt?: string
}
