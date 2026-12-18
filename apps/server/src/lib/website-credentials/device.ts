import { db, withTransaction } from '@/lib/db'

import { invalidate } from './cancel'
import { recoverWrites } from './credentials'
import { credentials, devices, event, hash, item, reportUrl, unavailable } from './store'

import type { Device, Item, Owner } from './store'

export async function syncDevice(
  owner: Owner,
  loginSession: string,
  data: Pick<Device, 'state' | 'portal'> & {
    proof: string
    removed?: Item[]
    inspected?: (Item & { present: boolean })[]
  },
) {
  const deviceId = hash(data.proof)
  const filter = { ...owner, deviceId }
  const sessionTag = hash(loginSession)
  const deleting = Boolean(
    await db()
      .collection<{ _id: string }>('account_deletion_requests')
      .findOne({ _id: owner.userId }),
  )
  const state = deleting ? 'unavailable' : data.state
  const portal =
    state === 'ready' && data.portal && data.portal.loginUrl === reportUrl()
      ? data.portal
      : undefined
  const existing = await devices().findOne({ _id: deviceId })

  if (existing && (existing.userId !== owner.userId || existing.teamId !== owner.teamId))
    unavailable()
  await devices().updateOne(
    { ...owner, _id: deviceId },
    {
      $set: { lastSeen: new Date(), sessionTag, state, ...(portal ? { portal } : {}) },
      ...(!portal ? { $unset: { portal: '' as const } } : {}),
    },
    { upsert: true },
  )
  await recoverWrites(filter)
  if (
    existing &&
    (existing.sessionTag !== sessionTag ||
      (existing.portal &&
        (portal?.loginUrl !== existing.portal.loginUrl ||
          portal.document !== existing.portal.document)))
  ) {
    await withTransaction((session) =>
      invalidate(
        session,
        { ...filter, deviceSession: existing.sessionTag },
        'cancelled',
        existing.sessionTag === sessionTag && !deleting,
      ),
    )
  }
  for (const ref of data.removed ?? []) {
    await withTransaction(async (session) => {
      const result = await credentials().findOneAndUpdate(
        { ...filter, _id: ref.id, cleanup: { $elemMatch: ref } },
        { $pull: { cleanup: ref } },
        { session, returnDocument: 'after' },
      )

      if (result?.status === 'deleted' && !result.cleanup.length) {
        await event(session, owner, 'removed', ref.id)
        await credentials().deleteOne({ _id: ref.id, status: 'deleted' }, { session })
      }
    })
  }
  for (const ref of data.inspected ?? []) {
    const match = {
      ...filter,
      _id: ref.id,
      version: ref.version,
      slot: ref.slot,
      status: { $ne: 'deleted' as const },
    }

    if (ref.present)
      await credentials().updateOne({ ...match, missing: true }, { $unset: { missing: '' } })
    else
      await withTransaction(async (session) => {
        const row = await credentials().findOneAndUpdate(
          { ...match, missing: { $ne: true } },
          { $set: { missing: true }, $inc: { revision: 1 } },
          { session },
        )

        if (row) await invalidate(session, { ...filter, origin: row.origin }, 'cancelled', true)
      })
  }
  const rows = await credentials().find(filter).sort({ _id: 1 }).toArray()
  // Rotate small batches to stay within the bounded native response.
  const slots = rows.filter((row) => row.version && row.status !== 'deleted').map(item)
  const offset = slots.length > 24 ? (Math.floor(Date.now() / 15_000) * 24) % slots.length : 0

  return {
    deviceId,
    protected: Boolean(portal),
    cleanup: rows.flatMap((row) => row.cleanup).slice(0, 16),
    inspect: slots.slice(offset, offset + 24),
  }
}
