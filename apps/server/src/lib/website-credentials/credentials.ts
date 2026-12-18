import { randomUUID } from 'node:crypto'

import { db, withTransaction } from '@/lib/db'

import { invalidate } from './cancel'
import {
  credentials,
  devices,
  deviceLabel,
  event,
  hash,
  item,
  onlineSince,
  reportUrl,
  sanitizeLoginUrl,
  unavailable,
} from './store'

import type { Credential, Item, Owner } from './store'
import type { ClientSession, Filter } from 'mongodb'

export async function listCredentials(owner: Owner, query: string) {
  const [rows, hosts] = await Promise.all([
    credentials()
      .find({
        ...owner,
        $or: [
          { status: { $in: ['enabled', 'disabled'] } },
          { status: 'deleted', 'cleanup.0': { $exists: true } },
        ],
      })
      .sort({ updatedAt: -1 })
      .toArray(),
    devices()
      .find({ ...owner, lastSeen: { $gte: onlineSince() } })
      .toArray(),
  ])
  const current = new Map(hosts.map((device) => [device._id, device]))
  const portal = reportUrl()
  const needle = query.trim().toLowerCase()

  return rows
    .filter((row) =>
      [row.name, row.origin, row.maskedUsername].some((value) =>
        value.toLowerCase().includes(needle),
      ),
    )
    .map((row) => ({
      id: row._id,
      name: row.name,
      origin: row.origin,
      loginUrl: row.loginUrl,
      maskedUsername: row.maskedUsername,
      deviceId: row.deviceId,
      device: deviceLabel(row.deviceId),
      status: row.status,
      protected: row.loginUrl === portal && current.get(row.deviceId)?.portal?.loginUrl === portal,
      availability: row.missing ? 'missing' : (current.get(row.deviceId)?.state ?? 'offline'),
      revision: row.revision,
      version: row.version,
      lastUsedAt: row.lastUsedAt ?? null,
      cleanupPending: Boolean(row.cleanup.length),
    }))
}

async function checkOwner(owner: Owner, session?: ClientSession) {
  if (
    await db()
      .collection<{ _id: string }>('account_deletion_requests')
      .findOne({ _id: owner.userId }, { session })
  )
    unavailable()
}

export async function stageCredential(
  owner: Owner,
  input: {
    proof: string
    name: string
    loginUrl: string
    maskedUsername: string
    id?: string
    revision?: number
  },
): Promise<Item> {
  const deviceId = hash(input.proof)
  const loginUrl = sanitizeLoginUrl(input.loginUrl)
  const origin = new URL(loginUrl).origin
  const now = new Date()
  const slot = randomUUID()
  const pending = {
    slot,
    name: input.name,
    loginUrl,
    maskedUsername: input.maskedUsername,
    expiresAt: new Date(Date.now() + 120_000),
  }
  const id = input.id ?? randomUUID()
  let version = 1

  await withTransaction(async (session) => {
    await checkOwner(owner, session)
    if (
      !(await devices().findOne(
        { ...owner, _id: deviceId, state: 'ready', lastSeen: { $gte: onlineSince() } },
        { session },
      ))
    )
      unavailable()
    if (input.id) {
      const row = await credentials().findOneAndUpdate(
        {
          ...owner,
          deviceId,
          _id: id,
          revision: input.revision,
          pending: { $exists: false },
          status: { $in: ['enabled', 'disabled'] },
        },
        { $set: { pending } },
        { session },
      )

      if (!row) unavailable()
      version = row.version + 1
      await invalidate(session, { ...owner, deviceId, origin: row.origin }, 'cancelled', true)
    } else {
      await credentials().insertOne(
        {
          ...owner,
          _id: id,
          deviceId,
          name: input.name,
          origin,
          loginUrl,
          maskedUsername: input.maskedUsername,
          status: 'staged',
          version: 0,
          revision: 0,
          slot: '',
          pending,
          createdAt: now,
          updatedAt: now,
          cleanup: [],
        },
        { session },
      )
    }
  })

  return { id, slot, version }
}

export async function commitCredential(owner: Owner, proof: string, ref: Item) {
  await withTransaction(async (session) => {
    await checkOwner(owner, session)
    const row = await credentials().findOne(
      { ...owner, _id: ref.id, deviceId: hash(proof) },
      { session },
    )

    if (!row || row.status === 'deleted') unavailable()
    if (row.slot === ref.slot && row.version === ref.version) return
    const pending = row.pending

    if (
      !pending ||
      pending.slot !== ref.slot ||
      pending.expiresAt <= new Date() ||
      ref.version !== row.version + 1
    )
      unavailable()
    await credentials().updateOne(
      { _id: row._id, 'pending.slot': ref.slot },
      {
        $set: {
          name: pending.name,
          origin: new URL(pending.loginUrl).origin,
          loginUrl: pending.loginUrl,
          maskedUsername: pending.maskedUsername,
          slot: ref.slot,
          version: ref.version,
          updatedAt: new Date(),
          status: row.status === 'disabled' ? 'disabled' : 'enabled',
        },
        $unset: { pending: '', missing: '' },
        $inc: { revision: 1 },
        ...(row.version ? { $push: { cleanup: item(row) } } : {}),
      },
      { session },
    )
    await event(session, owner, row.version ? 'updated' : 'created', row._id)
  })
}

function orphan(row: Credential): Item[] {
  return row.pending ? [{ id: row._id, version: row.version + 1, slot: row.pending.slot }] : []
}

async function revoke(session: ClientSession, row: Credential) {
  if (row.status === 'deleted') return
  const now = new Date()
  const cleanup = [...row.cleanup, ...orphan(row)]

  if (row.version) cleanup.push(item(row))
  await credentials().updateOne(
    { _id: row._id },
    {
      $set: { status: 'deleted', cleanup, updatedAt: now, deletedAt: now, slot: '' },
      $unset: { pending: '' },
      $inc: { revision: 1 },
    },
    { session },
  )
  await event(session, row, 'deleted', row._id)
}

export async function changeCredential(
  owner: Owner,
  id: string,
  revision: number,
  action: 'disable' | 'enable' | 'delete',
) {
  await withTransaction(async (session) => {
    const row = await credentials().findOne({ ...owner, _id: id }, { session })

    if (!row) unavailable()
    if (row.status === 'deleted' && action === 'delete') return
    if (row.revision !== revision || row.status === 'deleted' || row.status === 'staged')
      unavailable()
    await invalidate(
      session,
      { ...owner, deviceId: row.deviceId, origin: row.origin },
      'cancelled',
      true,
    )
    if (action === 'delete') return revoke(session, row)
    const status = action === 'enable' ? 'enabled' : 'disabled'

    if (row.status === status || row.pending) unavailable()
    await credentials().updateOne(
      { _id: id },
      { $set: { status, updatedAt: new Date() }, $inc: { revision: 1 } },
      { session },
    )
    await event(session, owner, status, id)
  })
}

export async function removeOwnerCredentials(userId: string) {
  await withTransaction(async (session) => {
    await invalidate(session, { userId })
    for (const row of await credentials()
      .find({ userId, status: { $ne: 'deleted' } }, { session })
      .toArray()) {
      await revoke(session, row)
    }
    await devices().updateMany(
      { userId },
      { $set: { state: 'unavailable' }, $unset: { portal: '' } },
      { session },
    )
  })
}

export async function recoverWrites(filter: Filter<Credential>) {
  const stale = await credentials()
    .find({ ...filter, 'pending.expiresAt': { $lte: new Date() } })
    .limit(100)
    .toArray()

  for (const row of stale) {
    await credentials().updateOne(
      { _id: row._id, 'pending.slot': row.pending!.slot },
      {
        $unset: { pending: '' },
        $push: { cleanup: { $each: orphan(row) } },
        ...(row.version ? {} : { $set: { status: 'deleted', deletedAt: new Date() } }),
      },
    )
  }
}
