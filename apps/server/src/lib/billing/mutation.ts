import { createHash, randomUUID } from 'node:crypto'

import { recordException } from '@/lib/cloud-admin/incidents'
import { AppError } from '@/lib/errors'

import { cloudStore } from './records'
import { cloudTransaction } from './storage'

import type { Audit, Event, Member } from './records'
import type { Transaction } from './storage'

export type Change = {
  teamId: string
  actorId: string
  key: string
  reason: string
  transaction?: Transaction
}

export function digest(...values: unknown[]) {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex')
}

export async function mutate(
  change: Change,
  action: string,
  input: unknown[],
  apply: (tx: Transaction) => Promise<Audit['result']>,
  check?: (tx: Transaction, previous?: Audit['result']) => Promise<void>,
) {
  const { teamId, actorId, key, reason } = change

  if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(key) || !/^[a-zA-Z0-9._:-]{1,80}$/.test(reason))
    throw new AppError(400, 'invalid_request', 'Provide an idempotency key and a reason code')
  const _id = digest(teamId, actorId, action, key)
  const fingerprint = digest(reason, ...input)

  const run = async (tx: Transaction) => {
    const { audit } = cloudStore()
    const { session, now } = tx
    const old = await audit.findOne({ _id }, { session })

    await check?.(tx, old?.result)
    if (old) {
      if (old.fingerprint !== fingerprint)
        throw new AppError(409, 'idempotency_conflict', 'The request has changed')

      return old.result
    }
    const result = await apply(tx)

    await audit.insertOne(
      { _id, teamId, actorId, action, reason, fingerprint, result, at: now },
      { session },
    )

    return result
  }

  return change.transaction ? run(change.transaction) : cloudTransaction(run)
}

export async function emit(
  tx: Transaction,
  { teamId, userId }: Member,
  kind: Event['kind'],
  target: string,
  generation?: number,
) {
  const _id = randomUUID()

  await cloudStore().events.insertOne(
    {
      _id,
      teamId,
      userId,
      kind,
      target,
      at: tx.now,
      ...(generation === undefined ? {} : { generation }),
      state: 'queued',
      attempt: 0,
      nextAt: tx.now,
    },
    { session: tx.session },
  )

  if (kind === 'incident') await recordException(tx, { teamId, userId }, target)

  return _id
}
