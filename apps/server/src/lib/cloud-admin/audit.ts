import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { adminStore } from './store'

import type { AuditRow } from './store'
import type { Transaction } from '@/lib/billing/storage'

export type Trace = Omit<AuditRow, '_id' | 'at' | 'outcome'>
export function audit(tx: Transaction, row: Trace, emergency = false) {
  const store = adminStore()

  return (emergency ? store.stops : store.audit).insertOne(
    {
      ...row,
      _id: randomUUID(),
      at: tx.now,
      outcome: 'allowed',
    },
    { session: tx.session },
  )
}

// Never copy request data, provider payloads, validation messages or credentials.
export async function denied(
  action: string,
  code: string,
  owner = false,
  context?: Pick<AuditRow, 'teamId' | 'caseRef' | 'reason'>,
) {
  const row: AuditRow = {
    _id: randomUUID(),
    at: new Date(),
    actor: owner ? 'owner' : 'unknown',
    action,
    outcome: 'denied',
    code,
    ...(owner ? context : {}),
  }
  const { audit: history, stops } = adminStore()

  try {
    await history.insertOne(row)
  } catch {
    await stops.insertOne(row)
  }
}

export const closed = () => new AppError(403, 'owner_unavailable', 'Owner access is unavailable')
export const unauthenticated = () =>
  new AppError(401, 'owner_session_required', 'Sign in to Ngertiin Admin')
export const invalid = () => new AppError(400, 'invalid_request', 'Review the request')
export const unverified = () =>
  new AppError(403, 'verification_failed', 'Check your credentials or wait for the next code')
