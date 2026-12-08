import { AppError } from '@/lib/errors'

import { updateProviderConnection } from './store'

import type { ProviderConnection, ProviderSlotRuntimeState } from './types'

export const DEFAULT_MAX_CONCURRENT_SLOT_TURNS = 4

type RateLimitEntry = {
  resetsAt: Date
  reason?: string
}

const activeTurnsByConnection = new Map<string, Set<string>>()
const rateLimitsByConnection = new Map<string, RateLimitEntry>()

function activeRateLimit(
  connection: Pick<ProviderConnection, 'connectionId' | 'rateLimit'>,
  now = Date.now(),
): RateLimitEntry | null {
  const mem = rateLimitsByConnection.get(connection.connectionId)

  if (mem) {
    if (mem.resetsAt.getTime() > now) return mem
    rateLimitsByConnection.delete(connection.connectionId)
  }
  if (connection.rateLimit && connection.rateLimit.resetsAt.getTime() > now) {
    return {
      resetsAt: connection.rateLimit.resetsAt,
      ...(connection.rateLimit.reason ? { reason: connection.rateLimit.reason } : {}),
    }
  }

  return null
}

/** True while `runId` holds a turn lease on the connection: a proxy token outside its run is dead. */
export function isProviderTurnActive(connectionId: string, runId: string): boolean {
  return activeTurnsByConnection.get(connectionId)?.has(runId) ?? false
}

/** Live concurrency and rate-limit snapshot for a subscription slot. */
export function getProviderSlotRuntimeState(
  connection: Pick<ProviderConnection, 'connectionId' | 'billingMode' | 'rateLimit'>,
  maxConcurrentTurns = DEFAULT_MAX_CONCURRENT_SLOT_TURNS,
  now = Date.now(),
): ProviderSlotRuntimeState {
  const active = activeTurnsByConnection.get(connection.connectionId)?.size ?? 0
  const limited = activeRateLimit(connection, now)

  return {
    activeTurns: active,
    maxConcurrentTurns,
    ...(limited ? { rateLimitedUntil: limited.resetsAt.toISOString() } : {}),
    ...(limited?.reason ? { rateLimitReason: limited.reason } : {}),
  }
}

/**
 * Concurrency and rate-limit guard for a ProviderConnection turn.
 * Never falls back to another connection when rate-limited, disabled, or full.
 */
export function acquireProviderSlotTurn(
  connection: Pick<
    ProviderConnection,
    'connectionId' | 'label' | 'status' | 'billingMode' | 'rateLimit'
  > &
    Partial<Pick<ProviderConnection, 'scope'>>,
  options: { runId: string; maxConcurrentTurns?: number; now?: number },
): { release: () => void; activeTurns: number } {
  const now = options.now ?? Date.now()
  const maxConcurrent = options.maxConcurrentTurns ?? DEFAULT_MAX_CONCURRENT_SLOT_TURNS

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
      `${connection.label} requires sign-in before running turns`,
    )
  }

  const limited = activeRateLimit(connection, now)
  const noFallbackNote =
    connection.scope === 'personal'
      ? 'Ngertiin will not silently fall back to an Org provider.'
      : connection.scope === 'org'
        ? 'Ngertiin will not silently fall back to a Personal provider.'
        : 'Ngertiin will not silently switch to another provider.'

  if (limited) {
    throw new AppError(
      429,
      'provider_rate_limited',
      `${connection.label} is currently rate-limited until ${limited.resetsAt.toISOString()}. ${noFallbackNote}`,
      {
        connectionId: connection.connectionId,
        ...(connection.scope ? { scope: connection.scope } : {}),
        resetsAt: limited.resetsAt.toISOString(),
        ...(limited.reason ? { reason: limited.reason } : {}),
      },
    )
  }
  if (connection.status === 'rate_limited') {
    throw new AppError(
      429,
      'provider_quota_exhausted',
      `${connection.label} quota is exhausted. ${noFallbackNote}`,
      {
        connectionId: connection.connectionId,
        ...(connection.scope ? { scope: connection.scope } : {}),
      },
    )
  }

  let turns = activeTurnsByConnection.get(connection.connectionId)

  if (!turns) {
    turns = new Set()
    activeTurnsByConnection.set(connection.connectionId, turns)
  }
  if (!turns.has(options.runId) && turns.size >= maxConcurrent) {
    throw new AppError(
      429,
      'provider_slot_busy',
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

/** Records a live rate-limit window on a provider connection (in-memory + MongoDB). */
export async function markProviderSlotRateLimited(
  teamId: string,
  connectionId: string,
  resetsAt: Date,
  reason?: string,
  persist: typeof updateProviderConnection = updateProviderConnection,
): Promise<void> {
  rateLimitsByConnection.set(connectionId, { resetsAt, ...(reason ? { reason } : {}) })
  await persist(teamId, connectionId, {
    status: 'rate_limited',
    rateLimit: {
      resetsAt,
      ...(reason ? { reason } : {}),
      recordedAt: new Date(),
    },
  }).catch(() => undefined)
}

/** Clears an active rate-limit window (e.g., after re-authentication or reset). */
export async function clearProviderSlotRateLimit(
  teamId: string,
  connectionId: string,
  persist: typeof updateProviderConnection = updateProviderConnection,
): Promise<void> {
  rateLimitsByConnection.delete(connectionId)
  await persist(teamId, connectionId, {
    status: 'ready',
    rateLimit: null,
  }).catch(() => undefined)
}

/** Test hook to reset in-memory concurrency and rate-limit trackers. */
export function resetProviderSlotStateForTest(): void {
  activeTurnsByConnection.clear()
  rateLimitsByConnection.clear()
}
