import { AppError } from '@/lib/errors'

import type { ProviderConnection } from './types'

export const DEFAULT_MAX_CONCURRENT_TURNS = 4

const activeTurnsByConnection = new Map<string, Set<string>>()

/** True while `runId` holds a turn lease on the connection: a proxy token outside its run is dead. */
export function isProviderTurnActive(connectionId: string, runId: string): boolean {
  return activeTurnsByConnection.get(connectionId)?.has(runId) ?? false
}

/**
 * Admits a turn on an API-key connection and holds its lease until `release`.
 * Never falls back to another connection when disabled, missing its key, or full.
 */
export function acquireProviderTurnLease(
  connection: Pick<ProviderConnection, 'connectionId' | 'label' | 'status'>,
  options: { runId: string; maxConcurrentTurns?: number },
): { release: () => void; activeTurns: number } {
  const maxConcurrent = options.maxConcurrentTurns ?? DEFAULT_MAX_CONCURRENT_TURNS

  requireReadyConnection(connection)

  let turns = activeTurnsByConnection.get(connection.connectionId)

  if (!turns) {
    turns = new Set()
    activeTurnsByConnection.set(connection.connectionId, turns)
  }
  if (!turns.has(options.runId) && turns.size >= maxConcurrent) {
    throw new AppError(
      429,
      'provider_busy',
      `${connection.label} is running at its concurrency limit (${maxConcurrent} active turns). Try again shortly.`,
      {
        connectionId: connection.connectionId,
        activeTurns: turns.size,
        maxConcurrentTurns: maxConcurrent,
      },
    )
  }

  turns.add(options.runId)

  let released = false

  return {
    activeTurns: turns.size,
    release: () => {
      if (released) return
      released = true
      const current = activeTurnsByConnection.get(connection.connectionId)

      if (!current) return
      current.delete(options.runId)
      if (current.size === 0) activeTurnsByConnection.delete(connection.connectionId)
    },
  }
}

/** Test hook to reset in-memory turn leases. */
export function resetProviderTurnLeasesForTest(): void {
  activeTurnsByConnection.clear()
}

export function requireReadyConnection(connection: Pick<ProviderConnection, 'label' | 'status'>) {
  if (connection.status === 'revoked') {
    throw new AppError(403, 'provider_access_revoked', 'This provider connection has been revoked')
  }
  if (connection.status === 'disabled') {
    throw new AppError(409, 'provider_disabled', `${connection.label} is currently disabled`)
  }
  if (connection.status === 'sign_in_required') {
    throw new AppError(
      409,
      'provider_sign_in_required',
      `${connection.label} needs an API key before running turns`,
    )
  }
}
