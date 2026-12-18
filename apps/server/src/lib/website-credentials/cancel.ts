import { removePendingUserMessage } from '@/lib/agent/pending-messages'
import { withTransaction } from '@/lib/db'

import { event, requests } from './store'
import { continuationId } from './work'

import type { Access } from './store'
import type { ClientSession, Filter } from 'mongodb'

export async function invalidate(
  session: ClientSession,
  filter: Filter<Access>,
  reason: 'cancelled' | 'expired' = 'cancelled',
  resume = false,
) {
  const rows = await requests()
    .find(
      {
        $and: [
          filter,
          {
            status: { $in: ['pending', 'approved', 'executing'] },
            stopRequestedAt: { $exists: false },
          },
        ],
      },
      { session },
    )
    .toArray()

  for (const row of rows) {
    const at = new Date()
    const executing = row.status === 'executing'

    await requests().updateOne(
      { _id: row._id, revision: row.revision },
      {
        $set: executing
          ? { stopRequestedAt: at }
          : { status: reason, finishedAt: at, ...(resume ? { wakeAfter: at } : {}) },
        $inc: { revision: 1 },
        ...(!executing ? { $unset: { overlapKey: '' as const } } : {}),
      },
      { session },
    )
    await event(session, row, executing ? 'stop_requested' : reason, row.selected?.id, row)
  }
}

export async function stopWebsiteAccess(filter: Filter<Access>) {
  if (!(await requests().findOne(filter, { projection: { _id: 1 } }))) return
  let stopped: Access[] = []

  await withTransaction(async (session) => {
    await invalidate(session, filter)
    stopped = await requests()
      .find({ ...filter, wakeAfter: { $exists: true } }, { session })
      .toArray()
    await requests().updateMany(
      { ...filter, wakeAfter: { $exists: true } },
      {
        $set: { stopRequestedAt: new Date() },
        $unset: { wakeAfter: '' },
      },
      { session },
    )
  })
  for (const row of stopped) {
    await removePendingUserMessage(row.userId, row.sessionId, continuationId(row))
  }
}
