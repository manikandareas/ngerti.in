import { describe, expect, test } from 'bun:test'

import {
  alignmentLabel,
  cleanupLabel,
  freshnessLabel,
  hasFleetAlert,
  issueLabel,
  leaseStateLabel,
  matchesComputerFilter,
  observedStateLabel,
  pendingKindLabel,
  retentionLabel,
  settlementLabel,
} from '../../../../admin/src/fleet-labels'

import type { AllocationIssue, Computer, ObservedState } from './fleet-types'

function sampleComputer(overrides: Partial<Computer> = {}): Computer {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    teamId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    userId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
    generation: 2,
    revision: 3,
    state: 'running',
    desired: 'running',
    observedState: 'running',
    stateAlignment: 'aligned',
    freshness: 'fresh',
    drained: false,
    quarantined: false,
    disk: true,
    deadline: '2026-12-24T11:30:00.000Z',
    hardStop: '2026-12-24T13:00:00.000Z',
    retentionState: 'retained',
    payer: 'cloud',
    deadlines: {
      setupOverdue: false,
      idleOverdue: false,
      hardStopOverdue: false,
      cutoffOverdue: false,
      cleanupOverdue: false,
    },
    pending: [],
    intervals: [],
    cleanup: { state: 'none', attempts: 0, confirmed: false },
    incidents: [],
    actions: { canPause: true, canQuarantine: true, canRelease: false, canDrain: false },
    ...overrides,
  }
}

describe('fleet-labels closed tag rendering and filters', () => {
  test('never displays arbitrary text through label helpers', () => {
    expect(observedStateLabel('running')).toBe('Running')
    expect(observedStateLabel()).toBe('Not observed')
    expect(observedStateLabel('raw-secret-vm-id' as ObservedState)).toBe('Unknown')

    expect(issueLabel('unexpected_running')).toBe('Running without active authority')
    expect(issueLabel('arbitrary error payload' as AllocationIssue)).toBe(
      'Unclassified fleet issue',
    )

    expect(alignmentLabel('drift')).toBe('State drift')
    expect(freshnessLabel('stale')).toBe('Stale')
    expect(retentionLabel('cleanup_due')).toBe('Cleanup due')
    expect(cleanupLabel('failed')).toBe('Cleanup failed')
    expect(pendingKindLabel('delete')).toBe('Deletion confirmation')
    expect(settlementLabel('lost')).toBe('Platform loss')
    expect(leaseStateLabel('stop_requested')).toBe('Stop requested')
  })

  test('flags alerts for drift, issues, overdue deadlines and cleanup failures', () => {
    expect(hasFleetAlert(sampleComputer())).toBe(false)
    expect(hasFleetAlert(sampleComputer({ stateAlignment: 'drift' }))).toBe(true)
    expect(hasFleetAlert(sampleComputer({ issue: 'stop_overdue' }))).toBe(true)
    expect(
      hasFleetAlert(
        sampleComputer({ cleanup: { state: 'failed', attempts: 2, confirmed: false } }),
      ),
    ).toBe(true)
    expect(
      hasFleetAlert(
        sampleComputer({
          deadlines: {
            setupOverdue: false,
            idleOverdue: true,
            hardStopOverdue: false,
            cutoffOverdue: false,
            cleanupOverdue: false,
          },
        }),
      ),
    ).toBe(true)
  })

  test('filters computers across all fleet views', () => {
    const running = sampleComputer({ state: 'running' })
    const paused = sampleComputer({ state: 'paused', desired: 'paused', observedState: 'paused' })
    const pending = sampleComputer({
      state: 'pausing',
      pending: [{ kind: 'pause', state: 'pending', since: '2026-12-24T11:55:00.000Z' }],
    })
    const drifted = sampleComputer({ stateAlignment: 'drift', issue: 'state_mismatch' })
    const cleanup = sampleComputer({
      state: 'cleanup_pending',
      retentionState: 'cleanup_pending',
      cleanup: { state: 'pending', attempts: 1, confirmed: false },
    })
    const quarantined = sampleComputer({ quarantined: true })

    expect(matchesComputerFilter(running, 'running')).toBe(true)
    expect(matchesComputerFilter(paused, 'running')).toBe(false)
    expect(matchesComputerFilter(paused, 'paused')).toBe(true)
    expect(matchesComputerFilter(pending, 'pending')).toBe(true)
    expect(matchesComputerFilter(drifted, 'drift')).toBe(true)
    expect(matchesComputerFilter(cleanup, 'cleanup')).toBe(true)
    expect(matchesComputerFilter(quarantined, 'quarantined')).toBe(true)
    expect(matchesComputerFilter(running, 'quarantined')).toBe(false)
  })
})
