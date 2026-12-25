import { describe, expect, test } from 'bun:test'

import {
  alignState,
  estimateComputerCostNanoUsd,
  inventoryFreshness,
  normalizeAllocationIssue,
  normalizeObservedState,
  retentionState,
} from './fleet-rules'

const NOW = new Date('2026-12-24T12:00:00.000Z')
const minsAgo = (m: number) => new Date(NOW.getTime() - m * 60_000)
const daysAhead = (d: number) => new Date(NOW.getTime() + d * 86_400_000)

describe('fleet closed-tag sanitizers and rules', () => {
  test('normalizes observed states and issue tags while blocking arbitrary text', () => {
    expect(normalizeObservedState('RUNNING')).toBe('running')
    expect(normalizeObservedState('stopped')).toBe('paused')
    expect(normalizeObservedState('not_found')).toBe('missing')
    expect(normalizeObservedState('creating')).toBe('provisioning')
    expect(normalizeObservedState('vm-raw-id failed: OOM at /etc/secret')).toBe('unknown')
    expect(normalizeObservedState('constructor')).toBe('unknown')
    expect(normalizeObservedState('   ')).toBeUndefined()
    expect(normalizeObservedState()).toBeUndefined()

    expect(normalizeAllocationIssue('state_drift')).toBe('state_mismatch')
    expect(normalizeAllocationIssue('running_without_authority')).toBe('unexpected_running')
    expect(normalizeAllocationIssue('deletion_failed')).toBe('cleanup_failed')
    expect(normalizeAllocationIssue('raw error: host 10.0.0.5 refused')).toBe('unknown_issue')
    expect(normalizeAllocationIssue('toString')).toBe('unknown_issue')
    expect(normalizeAllocationIssue('')).toBeUndefined()
    expect(normalizeAllocationIssue()).toBeUndefined()
  })

  test('computes alignment, freshness, retention and planning cost', () => {
    expect(alignState('ready', 'running')).toBe('aligned')
    expect(alignState('paused', 'paused')).toBe('aligned')
    expect(alignState('pausing', 'running')).toBe('pending')
    expect(alignState('cleanup_pending', 'deleting')).toBe('pending')
    expect(alignState('paused', 'running')).toBe('drift')
    expect(alignState('running', 'missing')).toBe('drift')
    expect(alignState('unknown', 'running')).toBe('drift')
    expect(alignState('running')).toBe('unobserved')

    expect(inventoryFreshness(NOW)).toBe('unobserved')
    expect(inventoryFreshness(NOW, minsAgo(5))).toBe('fresh')
    expect(inventoryFreshness(NOW, minsAgo(11))).toBe('stale')

    expect(
      retentionState(NOW, {
        state: 'paused',
        desired: 'paused',
        disk: true,
        retentionUntil: daysAhead(10),
      }),
    ).toBe('retained')
    expect(
      retentionState(NOW, {
        state: 'paused',
        desired: 'paused',
        disk: true,
        retentionUntil: daysAhead(2),
      }),
    ).toBe('expiring')
    expect(
      retentionState(NOW, {
        state: 'paused',
        desired: 'paused',
        disk: true,
        cleanupAfter: minsAgo(1),
      }),
    ).toBe('cleanup_due')
    expect(retentionState(NOW, { state: 'cleanup_pending', desired: 'deleted', disk: true })).toBe(
      'cleanup_pending',
    )

    expect(estimateComputerCostNanoUsd(3600)).toBe(17_000_000)
    expect(estimateComputerCostNanoUsd(1800)).toBe(8_500_000)
    expect(estimateComputerCostNanoUsd(0)).toBe(0)
  })
})
