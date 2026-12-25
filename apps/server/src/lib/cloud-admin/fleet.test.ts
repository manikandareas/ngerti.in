import { describe, expect, test } from 'bun:test'

import { digest } from '@/lib/billing/mutation'

import { projectComputer, summarizeFleet } from './fleet-project'
import { estimateComputerCostNanoUsd } from './fleet-rules'

import type { FleetAllocation } from './fleet-rules'
import type { Incident } from './store'
import type { Event, Hold, Interval, Run } from '@/lib/billing/records'

const NOW = new Date('2026-12-24T12:00:00.000Z')
const minsAgo = (m: number) => new Date(NOW.getTime() - m * 60_000)
const minsAhead = (m: number) => new Date(NOW.getTime() + m * 60_000)
const daysAhead = (d: number) => new Date(NOW.getTime() + d * 86_400_000)

function baseAllocation(overrides: Partial<FleetAllocation> = {}): FleetAllocation {
  return {
    _id: '11111111-1111-4111-8111-111111111111',
    teamId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    userId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
    joinedAt: minsAgo(120),
    generation: 3,
    revision: 5,
    periodId: '22222222-2222-4222-8222-222222222222',
    live: true,
    state: 'running',
    desired: 'running',
    deviceId: 'SECRET_DEVICE_ID',
    template: 'SECRET_TEMPLATE_TEXT',
    modelPayer: 'cloud',
    connection: { id: 'SECRET_CONN_ID', model: 'flash-v1', version: 1 },
    supplierKey: 'SECRET_SUPPLIER_KEY',
    machineId: 'SECRET_RAW_MACHINE_ID_12345',
    diskId: 'SECRET_RAW_DISK_ID_67890',
    workspace: 'SECRET_WORKSPACE_NAME',
    deadline: minsAgo(30),
    hardStop: minsAhead(45),
    lastObservedAt: minsAgo(2),
    lastInventoryAt: minsAgo(3),
    observedState: 'running',
    idleUntil: minsAhead(12),
    retentionUntil: daysAhead(14),
    ...overrides,
  }
}

function sampleRun(m: FleetAllocation): Run {
  return {
    _id: 'run-1',
    teamId: m.teamId,
    userId: m.userId,
    joinedAt: m.joinedAt,
    actorId: m.userId,
    allocationId: m._id,
    generation: 3,
    periodId: m.periodId,
    revision: 5,
    fence: 1,
    worker: 'SECRET_RAW_WORKER_HOST',
    startedAt: minsAgo(8),
    streamId: 'SECRET_STREAM_ID',
    source: 'routine',
    channelId: 'SECRET_CHANNEL_ID',
    sessionId: 'SECRET_SESSION_ID',
    cutoff: minsAhead(30),
    expiresAt: minsAhead(5),
    state: 'stop_requested',
    binding: {
      revision: 1,
      connection: 'SECRET_BINDING_CONN',
      credentialVersion: 1,
      payer: 'cloud',
      model: 'flash-v1',
    },
    spent: 0,
  }
}

function sampleHistory(m: FleetAllocation): { intervals: Interval[]; holds: Hold[] } {
  const scope = { teamId: m.teamId, userId: m.userId, allocationId: m._id }
  const openInterval: Interval = {
    ...scope,
    _id: 'interval-op-current',
    generation: 3,
    holdId: 'hold-current',
    open: true,
    requestedAt: minsAgo(15),
    readyAt: minsAgo(14),
    supplierStart: minsAgo(15),
    cutoff: minsAgo(1),
  }
  const priorInterval: Interval = {
    ...scope,
    _id: 'interval-op-prior',
    generation: 2,
    holdId: 'hold-prior',
    open: false,
    requestedAt: minsAgo(90),
    readyAt: minsAgo(89),
    supplierStart: minsAgo(90),
    cutoff: minsAgo(60),
    stoppedAt: minsAgo(58),
    customerSeconds: 1800,
    supplierSeconds: 1920,
  }
  const base = {
    teamId: m.teamId,
    userId: m.userId,
    bucketId: 'bucket-1',
    periodId: m.periodId,
    unit: 'computer_seconds' as const,
    amount: 3600,
    fence: 1,
  }
  const holds: Hold[] = [
    {
      ...base,
      _id: 'hold-current',
      operationId: openInterval._id,
      at: minsAgo(15),
      state: 'pending',
      deadline: minsAgo(1),
      pendingUntil: minsAgo(1),
      generation: 3,
    },
    {
      ...base,
      _id: 'hold-prior',
      operationId: priorInterval._id,
      at: minsAgo(90),
      state: 'settled',
      deadline: minsAgo(60),
      generation: 2,
      charged: 1800,
    },
  ]

  return { intervals: [openInterval, priorInterval], holds }
}

describe('projectComputer and redaction guarantees', () => {
  test('projects fleet visibility fields and strips raw identifiers and arbitrary text', () => {
    const allocation = baseAllocation({
      state: 'paused',
      desired: 'paused',
      observedState: 'running',
      issue: 'raw-untrusted-error-with-secret',
      lastInventoryAt: minsAgo(20),
      quarantinedAt: minsAgo(10),
      cleanupAfter: minsAgo(2),
      deleteReceipt: 'SECRET_DELETE_RECEIPT',
    })
    const activeRun = sampleRun(allocation)
    const { intervals, holds } = sampleHistory(allocation)
    const outbox: Event[] = [
      {
        _id: 'evt-pause',
        teamId: allocation.teamId,
        userId: allocation.userId,
        kind: 'pause',
        target: allocation._id,
        generation: 3,
        at: minsAgo(5),
        state: 'pending',
        attempt: 2,
        nextAt: minsAhead(1),
      },
    ]
    const incidents: Incident[] = [
      {
        _id: 'inc-1',
        teamId: allocation.teamId,
        userId: allocation.userId,
        ref: 'NG-ABCDEF0123456789',
        kind: 'unmatched_machine',
        at: minsAgo(4),
        state: 'open',
        revision: 1,
        allocationId: allocation._id,
        generation: 3,
      },
    ]
    const projected = projectComputer({
      now: NOW,
      allocation,
      activeRun,
      latestRun: activeRun,
      drainedWorkers: new Set([digest(activeRun.worker)]),
      recentIntervals: intervals,
      holdsById: new Map(holds.map((h) => [h._id, h])),
      pendingHolds: [holds[0]!],
      outbox,
      incidents,
    })

    expect(projected.observedState).toBe('running')
    expect(projected.stateAlignment).toBe('drift')
    expect(projected.issue).toBe('unknown_issue')
    expect(projected.freshness).toBe('stale')
    expect(projected.retentionState).toBe('cleanup_due')
    expect(projected.cleanup).toEqual({
      state: 'overdue',
      after: minsAgo(2).toISOString(),
      attempts: 0,
      confirmed: true,
    })
    expect(projected.deadlines.cutoffOverdue).toBe(true)
    expect(projected.deadlines.cleanupOverdue).toBe(true)
    expect(projected.lastLease?.state).toBe('stop_requested')
    expect(projected.lastLease?.source).toBe('routine')
    expect(projected.lastLease?.drained).toBe(true)
    expect(projected.pending.map((p) => p.kind)).toEqual(['pause', 'stop', 'settlement'])
    expect(projected.intervals[0]?.settlement).toBe('pending')
    expect(projected.intervals[0]?.costBasis).toBe('running_estimate')
    expect(projected.intervals[1]?.overheadSeconds).toBe(120)
    expect(projected.intervals[1]?.estimatedCostNanoUsd).toBe(estimateComputerCostNanoUsd(1920))
    expect(projected.incidents[0]?.ref).toBe('NG-ABCDEF0123456789')
    expect(projected.actions).toEqual({
      canPause: false,
      canQuarantine: false,
      canRelease: false,
      canDrain: false,
    })
    const serialized = JSON.stringify(projected)

    for (const secret of [
      'SECRET_DEVICE_ID',
      'SECRET_TEMPLATE_TEXT',
      'SECRET_CONN_ID',
      'SECRET_SUPPLIER_KEY',
      'SECRET_RAW_MACHINE_ID_12345',
      'SECRET_RAW_DISK_ID_67890',
      'SECRET_WORKSPACE_NAME',
      'SECRET_DELETE_RECEIPT',
      'SECRET_RAW_WORKER_HOST',
      'SECRET_STREAM_ID',
      'SECRET_CHANNEL_ID',
      'SECRET_SESSION_ID',
      'SECRET_BINDING_CONN',
      'raw-untrusted-error-with-secret',
    ])
      expect(serialized).not.toContain(secret)
  })

  test('enables safe release only when reconciled and deduplicates fleet summary', () => {
    const clean = baseAllocation({
      state: 'paused',
      desired: 'paused',
      observedState: 'paused',
      quarantinedAt: minsAgo(5),
    })
    const projected = projectComputer({
      now: NOW,
      allocation: clean,
      activeRun: null,
      latestRun: null,
      drainedWorkers: new Set(),
      recentIntervals: [],
      holdsById: new Map(),
      pendingHolds: [],
      outbox: [],
      incidents: [],
    })

    expect(projected.actions).toEqual({
      canPause: false,
      canQuarantine: false,
      canRelease: true,
      canDrain: false,
    })
    const pausing = baseAllocation({
      _id: 'alloc-a',
      state: 'pausing',
      desired: 'paused',
      lastInventoryAt: minsAgo(2),
    })
    const drifted = baseAllocation({
      _id: 'alloc-b',
      state: 'paused',
      desired: 'paused',
      observedState: 'running',
      issue: 'unexpected_running',
      lastInventoryAt: minsAgo(25),
      cleanupAfter: minsAgo(1),
    })

    expect(summarizeFleet(NOW, [pausing, drifted], ['alloc-a', 'run-extra'])).toEqual({
      drifted: 1,
      staleInventory: 1,
      cleanupPending: 1,
      pendingStops: 2,
      lastInventoryAt: minsAgo(2).toISOString(),
    })
  })
})
