import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { finiteSpent } from '@/lib/metering/journal'

import { audit } from './audit'
import { adminStore } from './store'

import type { Policy, Service } from './store'
import type { Bucket, Member } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export const GLOBAL = 'global'
export function emptyPolicy(id: string): Policy {
  return { _id: id, revision: 0, stops: {} }
}

// Admissions and control changes update the same policy documents. This fences
// a concurrent stop even if the operator and worker run in separate processes.
export async function policy(tx: Transaction, id: string, lock = false) {
  const { policies } = adminStore()
  const opts = { session: tx.session }

  if (!lock) return (await policies.findOne({ _id: id }, opts)) ?? emptyPolicy(id)
  const current = await policies.findOneAndUpdate(
    { _id: id },
    { $set: { fence: randomUUID() }, $setOnInsert: { revision: 0, stops: {} } },
    { ...opts, upsert: true, returnDocument: 'after' },
  )

  if (!current) throw new AppError(503, 'controls_unavailable', 'Cloud policy unavailable')

  return current
}

export function disabled(p: Policy, key: Service, now: Date) {
  return Boolean(p.stops.all ?? p.stops[key] ?? (p.until && p.until > now))
}

export function blocked(p: Policy, userId: string, now: Date) {
  const until = p.members?.[userId]

  return disabled(p, 'all', now) || Boolean(until && until > now)
}

export async function enforce(tx: Transaction, member: Member, service: Service) {
  const global = await policy(tx, GLOBAL, true)
  const team = await policy(tx, member.teamId, true)

  if (
    config.cloud.stopped ||
    disabled(global, service, tx.now) ||
    disabled(team, service, tx.now) ||
    blocked(team, member.userId, tx.now)
  )
    throw new AppError(403, 'workspace_suspended', 'Cloud work is paused')

  return team
}

export async function admission(tx: Transaction, member: Member, service: Service, action: string) {
  const team = await enforce(tx, member, service)

  // A failed append aborts the reservation or dispatch transaction.
  await audit(tx, { actor: 'system', action, teamId: member.teamId })

  return team
}

export function allowance(b: Bucket, controls: Policy) {
  const used = b.debited - b.reversed
  const funded = b.included - used - b.expired - b.refunded
  const cap = controls.limits?.[b.unit]

  return Math.max(0, Math.min(funded, cap === undefined ? funded : cap - finiteSpent(b)) - b.held)
}

// Only for admission calculations. Projections always return the numeric
// balance and the unlimited flag separately.
export function spendable(b: Bucket, controls: Policy) {
  return b.unlimited ? Infinity : allowance(b, controls)
}

export async function signupEnabled() {
  const p = await adminStore().policies.findOne({ _id: GLOBAL })

  return !p || !disabled(p, 'enrollment', new Date())
}
