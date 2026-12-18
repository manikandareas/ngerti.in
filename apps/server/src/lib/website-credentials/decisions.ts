import { randomUUID } from 'node:crypto'

import { withTransaction } from '@/lib/db'

import { matches } from './access'
import {
  credentials,
  devices,
  event,
  hash,
  item,
  portalMatches,
  requests,
  unavailable,
} from './store'
import { currentWork } from './work'

import type { Access, Item, Owner } from './store'

type Decision =
  | {
      revision: number
      action: 'approve'
      credentialId: string
      version: number
      credentialRevision: number
    }
  | { revision: number; action: 'deny' | 'manual' | 'cancel' }

export async function decide(owner: Owner, id: string, decision: Decision) {
  await withTransaction(async (session) => {
    const now = new Date()
    const row = await requests().findOne(
      { ...owner, _id: id, revision: decision.revision },
      { session },
    )

    if (!row || !(await currentWork(row))) unavailable()
    if (decision.action === 'cancel' && row.status === 'executing' && !row.stopRequestedAt) {
      await requests().updateOne(
        { _id: id },
        { $set: { stopRequestedAt: now }, $inc: { revision: 1 } },
        { session },
      )
      await event(session, owner, 'stop_requested', row.selected?.id, row)

      return
    }
    if (
      row.expiresAt <= now ||
      (row.status !== 'pending' && !(decision.action === 'cancel' && row.status === 'approved'))
    )
      unavailable()
    const status =
      decision.action === 'approve'
        ? 'approved'
        : decision.action === 'deny'
          ? 'denied'
          : decision.action === 'manual'
            ? 'manual'
            : 'cancelled'
    let grant: Pick<Access, 'operationId' | 'selected'> = {}

    if (decision.action === 'approve') {
      const host = await devices().findOne({ ...owner, _id: row.deviceId }, { session })
      const selected = await credentials().findOne(
        {
          ...matches(row),
          _id: decision.credentialId,
          version: decision.version,
          revision: decision.credentialRevision,
        },
        { session },
      )

      if (!selected || !portalMatches(host, row)) unavailable()
      grant = {
        selected: { ...item(selected), revision: selected.revision },
        operationId: randomUUID(),
      }
    }
    const accepted = await requests().findOneAndUpdate(
      {
        ...owner,
        _id: id,
        status: row.status,
        revision: decision.revision,
        expiresAt: { $gt: new Date() },
      },
      {
        $set: {
          status,
          decidedAt: now,
          decidedBy: owner.userId,
          ...grant,
          ...(status === 'approved'
            ? { expiresAt: new Date(now.getTime() + 60_000) }
            : { finishedAt: now, wakeAfter: now }),
        },
        $inc: { revision: 1 },
        ...(status === 'approved' ? {} : { $unset: { overlapKey: '' as const } }),
      },
      { session, returnDocument: 'after' },
    )

    if (!accepted) unavailable()
    await event(session, owner, status, accepted.selected?.id, accepted)
  })
}

export async function claim(
  owner: Owner,
  loginSession: string,
  id: string,
  { proof, contextId, document }: { proof: string; contextId: string; document: string },
) {
  let result: { operationId: string; item: Item; expiresAt: Date } | undefined

  await withTransaction(async (session) => {
    const deviceId = hash(proof)
    const filter = {
      ...owner,
      _id: id,
      deviceId,
      deviceSession: hash(loginSession),
      contextId,
      document,
      status: 'approved' as const,
      decidedBy: owner.userId,
      stopRequestedAt: { $exists: false },
    }
    const row = await requests().findOne(filter, { session })
    const host = await devices().findOne({ ...owner, _id: deviceId }, { session })

    if (
      !row?.selected ||
      !row.operationId ||
      !portalMatches(host, row) ||
      !(await currentWork(row))
    )
      unavailable()
    const { id: credentialId, slot, version, revision } = row.selected
    const credential = await credentials().findOne(
      { ...matches(row), _id: credentialId, slot, version, revision },
      { session },
    )

    if (!credential) unavailable()
    const now = new Date()
    const claimed = await requests().findOneAndUpdate(
      { ...filter, revision: row.revision, expiresAt: { $gt: now } },
      {
        $set: { status: 'executing', startedAt: now },
        $inc: { revision: 1 },
      },
      { session, returnDocument: 'after' },
    )

    if (!claimed) unavailable()
    await event(session, owner, 'started', credentialId, row)
    result = { operationId: row.operationId, item: item(credential), expiresAt: row.expiresAt }
  })

  return result ?? unavailable()
}
