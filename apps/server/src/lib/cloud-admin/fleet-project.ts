import { digest } from '@/lib/billing/mutation'

import {
  alignState,
  estimateComputerCostNanoUsd,
  inventoryFreshness,
  normalizeAllocationIssue,
  normalizeObservedState,
  projectCleanup,
  projectDeadlines,
  projectPending,
  retentionState,
  settlementOf,
} from './fleet-rules'

import type { FleetAllocation } from './fleet-rules'
import type {
  Computer,
  ComputerActions,
  ComputerIncident,
  ComputerInterval,
  ComputerLease,
  FleetSummary,
  PendingConfirmation,
} from './fleet-types'
import type { Incident } from './store'
import type { Event, Hold, Interval, Run } from '@/lib/billing/records'

const shortOperation = (id: string) => digest(id).slice(0, 12).toUpperCase()

function projectInterval(now: Date, interval: Interval, hold?: Hold): ComputerInterval {
  const { customerSeconds, supplierSeconds } = interval
  const overheadSeconds =
    supplierSeconds !== undefined && customerSeconds !== undefined
      ? Math.max(0, supplierSeconds - customerSeconds)
      : undefined
  let estimatedCostNanoUsd: number | null = null
  let costBasis: ComputerInterval['costBasis'] = 'unreported'

  if (supplierSeconds !== undefined) {
    estimatedCostNanoUsd = estimateComputerCostNanoUsd(supplierSeconds)
    costBasis = 'settled_estimate'
  } else if (interval.open && interval.supplierStart) {
    const elapsed = Math.max(
      0,
      Math.ceil((now.getTime() - interval.supplierStart.getTime()) / 1000),
    )

    estimatedCostNanoUsd = estimateComputerCostNanoUsd(elapsed)
    costBasis = 'running_estimate'
  }

  return {
    operation: shortOperation(interval._id),
    generation: interval.generation,
    open: interval.open,
    requested: interval.requestedAt.toISOString(),
    ready: interval.readyAt?.toISOString(),
    cutoff: interval.cutoff.toISOString(),
    stopped: interval.stoppedAt?.toISOString(),
    reservedSeconds: hold?.amount,
    customerSeconds,
    supplierSeconds,
    overheadSeconds,
    settlement: settlementOf(interval, hold),
    estimatedCostNanoUsd,
    costBasis,
  }
}

function projectLease(now: Date, run: Run, drained: boolean): ComputerLease {
  const active = run.state === 'active' || run.state === 'stop_requested'

  return {
    generation: run.generation,
    state: run.state,
    active,
    expired: active && run.expiresAt <= now,
    worker: digest(run.worker),
    drained,
    source: run.source,
    startedAt: run.startedAt?.toISOString(),
    completedAt: run.completedAt?.toISOString(),
    expiresAt: run.expiresAt.toISOString(),
    cutoff: run.cutoff.toISOString(),
    refusal: run.refusal,
  }
}

function projectActions(input: {
  now: Date
  allocation: FleetAllocation
  activeRun?: Run | null
  activeDrained: boolean
  hasOpenCurrent: boolean
  pending: PendingConfirmation[]
}): ComputerActions {
  const { now, allocation: m, activeRun, activeDrained, hasOpenCurrent, pending } = input
  const canRelease =
    Boolean(m.quarantinedAt) &&
    m.state === 'paused' &&
    Boolean(m.diskId) &&
    Boolean(m.lastObservedAt) &&
    !hasOpenCurrent &&
    pending.length === 0
  const canDrain = activeRun?.state === 'active' && activeRun.expiresAt > now && !activeDrained

  return {
    canPause: m.desired === 'running',
    canQuarantine: !m.quarantinedAt,
    canRelease,
    canDrain,
  }
}

function projectIncidents(rows: Incident[]): ComputerIncident[] {
  return rows.map((item) => ({
    ref: item.ref,
    kind: item.kind,
    state: item.state,
    at: item.at.toISOString(),
    generation: item.generation,
  }))
}

function projectLeaseFields(
  now: Date,
  activeRun: Run | null | undefined,
  latestRun: Run | null | undefined,
  drainedWorkers: ReadonlySet<string>,
) {
  const worker = activeRun ? digest(activeRun.worker) : undefined
  const drained = Boolean(worker && drainedWorkers.has(worker))
  const leaseRun = activeRun ?? latestRun ?? undefined
  const lastLease = leaseRun
    ? projectLease(now, leaseRun, drainedWorkers.has(digest(leaseRun.worker)))
    : undefined

  return {
    worker,
    drained,
    lease: activeRun?.expiresAt.toISOString(),
    lastActivity: (leaseRun?.completedAt ?? leaseRun?.startedAt)?.toISOString(),
    lastLease,
  }
}

function projectCurrentFields(current?: Interval) {
  return {
    cutoff: current?.cutoff.toISOString(),
    requested: current?.requestedAt.toISOString(),
    stopped: current?.stoppedAt?.toISOString(),
    customerSeconds: current?.customerSeconds,
    supplierSeconds: current?.supplierSeconds,
  }
}

export type ProjectComputerInput = {
  now: Date
  allocation: FleetAllocation
  activeRun?: Run | null
  latestRun?: Run | null
  drainedWorkers: ReadonlySet<string>
  recentIntervals: Interval[]
  holdsById: ReadonlyMap<string, Hold>
  pendingHolds: Hold[]
  outbox: Event[]
  incidents: Incident[]
}

export function projectUsage(row: FleetAllocation['supplierUsage']): Computer['supplierUsage'] {
  if (!row) return

  return {
    from: row.from.toISOString(),
    through: row.through.toISOString(),
    runningSeconds: row.runningSeconds,
    vcpuSeconds: row.vcpuSeconds,
    memGiBSeconds: row.memGiBSeconds,
    diskGiBSeconds: row.diskGiBSeconds,
    egressBytes: row.egressBytes,
    computeNanoUsd: Math.round(row.computeUSD * 1e9),
    diskNanoUsd: Math.round(row.diskUSD * 1e9),
    egressNanoUsd: Math.round(row.egressUSD * 1e9),
  }
}

export function projectComputer(input: ProjectComputerInput): Computer {
  const { now, allocation: m, activeRun, latestRun, drainedWorkers } = input
  const observedState = normalizeObservedState(m.observedState)
  const issue = normalizeAllocationIssue(m.issue)
  const current = input.recentIntervals.find((i) => i.generation === m.generation)
  const deadlines = projectDeadlines(now, m, current)
  const leaseFields = projectLeaseFields(now, activeRun, latestRun, drainedWorkers)
  const pending = projectPending({
    now,
    allocation: m,
    deadlines,
    current,
    activeRun,
    outbox: input.outbox,
    pendingHolds: input.pendingHolds,
  })
  const deleteEvent = input.outbox.find((evt) => evt.kind === 'delete')
  const intervals = input.recentIntervals.map((row) =>
    projectInterval(now, row, input.holdsById.get(row.holdId)),
  )
  const actions = projectActions({
    now,
    allocation: m,
    activeRun,
    activeDrained: leaseFields.drained,
    hasOpenCurrent: Boolean(current?.open),
    pending,
  })

  return {
    id: m._id,
    teamId: m.teamId,
    userId: m.userId,
    generation: m.generation,
    revision: m.revision,
    state: m.state,
    desired: m.desired,
    observedState,
    stateAlignment: alignState(m.state, observedState),
    lastSeen: m.lastObservedAt?.toISOString(),
    lastInventoryAt: m.lastInventoryAt?.toISOString(),
    freshness: inventoryFreshness(now, m.lastInventoryAt),
    ...leaseFields,
    quarantined: Boolean(m.quarantinedAt),
    disk: Boolean(m.diskId),
    deadline: m.deadline.toISOString(),
    hardStop: m.hardStop.toISOString(),
    idleUntil: m.idleUntil?.toISOString(),
    retention: m.retentionUntil?.toISOString(),
    cleanupAfter: m.cleanupAfter?.toISOString(),
    retentionState: retentionState(now, {
      state: m.state,
      desired: m.desired,
      disk: Boolean(m.diskId),
      retentionUntil: m.retentionUntil,
      cleanupAfter: m.cleanupAfter,
    }),
    payer: m.modelPayer,
    supplierUsage: projectUsage(m.supplierUsage),
    ...projectCurrentFields(current),
    issue,
    deadlines,
    pending,
    intervals,
    cleanup: projectCleanup(now, m, issue, deleteEvent),
    incidents: projectIncidents(input.incidents),
    actions,
  }
}

function needsCleanup(now: Date, m: FleetAllocation): boolean {
  return (
    m.state === 'cleanup_pending' ||
    m.desired === 'deleted' ||
    Boolean(m.cleanupAfter && m.cleanupAfter <= now)
  )
}

export function summarizeFleet(
  now: Date,
  machines: readonly FleetAllocation[],
  pendingStopTargets: readonly string[] = [],
): FleetSummary {
  let drifted = 0
  let staleInventory = 0
  let cleanupPending = 0
  const pendingStopIds = new Set(pendingStopTargets)
  let latestScan: Date | undefined

  for (const m of machines) {
    const alignment = alignState(m.state, normalizeObservedState(m.observedState))
    const hasIssue = Boolean(normalizeAllocationIssue(m.issue))

    if (alignment === 'drift' || hasIssue) drifted += 1
    if (inventoryFreshness(now, m.lastInventoryAt) === 'stale') staleInventory += 1
    if (needsCleanup(now, m)) cleanupPending += 1
    if (m.state === 'pausing' || m.state === 'unknown') pendingStopIds.add(m._id)
    if (m.lastInventoryAt && (!latestScan || m.lastInventoryAt > latestScan))
      latestScan = m.lastInventoryAt
  }

  return {
    drifted,
    staleInventory,
    cleanupPending,
    pendingStops: pendingStopIds.size,
    lastInventoryAt: latestScan?.toISOString(),
  }
}
