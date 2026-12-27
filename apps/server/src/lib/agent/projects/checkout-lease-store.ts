import { checkoutIdentity } from './project-path'
import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'

export type CheckoutLease = ProjectScope & {
  _id: string
  checkout: TaskCheckout
  operationId: string
  purpose: 'run' | 'mutation'
  token: string
  state: 'held' | 'settling' | 'unknown'
  expiresAt: Date
  createdAt: Date
}
export const leases = () => db().collection<CheckoutLease>('agent_project_checkout_leases')
export const admission = () =>
  db().collection<{ _id: string; version: number }>('agent_project_checkout_admission')
export const hostFilter = (checkout: TaskCheckout) => ({
  'checkout.computer.ownerId': checkout.computer.ownerId,
  'checkout.computer.deviceId': checkout.computer.deviceId,
})

export function overlaps(one: TaskCheckout, two: TaskCheckout) {
  const a = checkoutIdentity(one.repositoryRoot ?? one.path)
  const b = checkoutIdentity(two.repositoryRoot ?? two.path)

  return (
    a === b ||
    a.startsWith(b.endsWith('/') ? b : b + '/') ||
    b.startsWith(a.endsWith('/') ? a : a + '/')
  )
}
export async function releaseConfirmedMutationLease(scope: ProjectScope, operationId: string) {
  await leases().deleteMany({ ...scope, operationId, purpose: 'mutation' })
}
export const leaseDuration = 90_000

export const checkoutKey = (checkout: TaskCheckout) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        checkout.computer.ownerId,
        checkout.computer.deviceId,
        checkoutIdentity(checkout.repositoryRoot ?? checkout.path),
      ]),
    )
    .digest('hex')

export async function canRecoverProjectRunLease(
  scope: ProjectScope,
  checkout: TaskCheckout,
  streamId: string,
) {
  const held = await leases().findOne({
    _id: checkoutKey(checkout),
    ...scope,
    purpose: 'run',
    operationId: streamId,
    'checkout.sessionId': checkout.sessionId,
  })

  return !held || held.expiresAt <= new Date()
}
