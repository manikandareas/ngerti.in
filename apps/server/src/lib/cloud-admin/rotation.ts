import { stale } from '@/lib/entitlements/scope'

import { pending } from './containment'
import { openIncident } from './incidents'
import { GLOBAL } from './policy'
import { adminStore } from './store'

import type { Credential } from './contract'
import type { Rotation } from './store'
import type { Transaction } from '@/lib/billing/storage'

// Only the manager may report completion. The private API can enqueue a
// request and read its status, but cannot write an acknowledgement or a key.
export async function requestRotation(tx: Transaction, id: string, model: Rotation['model']) {
  const { incidents, rotations } = adminStore()
  const opts = { session: tx.session }

  if (
    await incidents.findOne(
      { teamId: GLOBAL, kind: 'rotation_requested', state: { $ne: 'resolved' } },
      opts,
    )
  )
    throw stale()
  const item = await openIncident(tx, { teamId: GLOBAL, userId: GLOBAL }, id, {
    kind: 'rotation_requested',
  })

  await rotations.insertOne(
    {
      _id: id,
      ref: item.ref,
      destination: 'secret_manager',
      model,
      owner: 'platform',
      requestedAt: tx.now,
      state: 'queued',
    },
    opts,
  )

  return { subject: model, before: 'no request', after: item.ref }
}

const confirmed = (tx: Transaction, job: Rotation) =>
  job.state === 'confirmed' &&
  job.confirmedAt instanceof Date &&
  job.confirmedAt >= job.requestedAt &&
  job.confirmedAt <= tx.now

export async function verifyRotation(tx: Transaction, ref: string) {
  const job = await adminStore().rotations.findOne(
    { ref, model: 'flash-v1', destination: 'secret_manager', owner: 'platform' },
    { session: tx.session },
  )

  if (!job || !confirmed(tx, job)) throw pending()
}

export async function credential(tx: Transaction): Promise<Credential> {
  const { rotations, incidents } = adminStore()
  const opts = { session: tx.session }
  const job = await rotations.findOne(
    { model: 'flash-v1', destination: 'secret_manager', owner: 'platform' },
    {
      ...opts,
      sort: { requestedAt: -1, _id: -1 },
      projection: { ref: 1, state: 1, requestedAt: 1, confirmedAt: 1, expires: 1, lastUsed: 1 },
    },
  )

  if (!job) return { state: 'unconfigured' }
  const open = await incidents.findOne(
    { teamId: GLOBAL, kind: 'rotation_requested', ref: job.ref, state: { $ne: 'resolved' } },
    opts,
  )
  const active = open ? { ref: open.ref } : {}

  if (!confirmed(tx, job)) return { ...active, state: job.state === 'failed' ? 'failed' : 'queued' }

  return {
    ...active,
    state: 'confirmed',
    confirmedAt: job.confirmedAt?.toISOString(),
    expires: job.expires?.toISOString(),
    lastUsed: job.lastUsed?.toISOString(),
  }
}
