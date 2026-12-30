import { users } from '@/lib/identity/shared'
import { waitlist } from '@/lib/waitlist-store'

import type { Query } from './contract'
import type { Transaction } from '@/lib/billing/storage'
import type { WaitlistEntry } from '@/lib/waitlist-store'
import type { Collection, Document, ObjectId } from 'mongodb'

type ListQuery = NonNullable<Query['waitlist'] | Query['directory']>
type Facet<Row, Stage> = { rows: Row[]; totals: { _id: Stage; count: number }[] }

// Count and slice the same filtered snapshot. If a decision removes the last
// entry on the last page, return the preceding page in this transaction.
export async function listPage<Row, Stage extends string>(
  tx: Transaction,
  source: Pick<Collection, 'aggregate'>,
  pipeline: Document[],
  query: ListQuery,
  initial: Record<Stage | 'all', number>,
): Promise<{ rows: Row[]; page: number; pageSize: number; counts: Record<Stage | 'all', number> }> {
  const pageSize = 20
  let page = query.page ?? 1
  const opts = { session: tx.session }
  const selection = query.stage ? [{ $match: { stage: query.stage } }] : []
  const slice = () => [...selection, { $skip: (page - 1) * pageSize }, { $limit: pageSize }]
  const result = await source
    .aggregate<Facet<Row, Stage>>(
      [
        ...pipeline,
        {
          $facet: {
            totals: [{ $group: { _id: '$stage', count: { $sum: 1 } } }],
            rows: slice(),
          },
        },
      ],
      opts,
    )
    .next()
  const counts = { ...initial }

  for (const { _id, count } of result?.totals ?? []) {
    counts[_id] = count
    counts.all += count
  }
  const total = counts[(query.stage ?? 'all') as Stage | 'all']
  const last = Math.max(1, Math.ceil(total / pageSize))
  let rows = result?.rows ?? []

  if (page > last) {
    page = last
    rows = await source.aggregate<Row & Document>([...pipeline, ...slice()], opts).toArray()
  }

  return { rows, page, pageSize, counts }
}

const findAccount = () => ({
  $lookup: {
    from: users().collectionName,
    localField: '_id',
    foreignField: 'email',
    pipeline: [{ $project: { _id: 1, deletedAt: 1 } }, { $limit: 1 }],
    as: 'accounts',
  },
})

export async function pendingApplications({ session }: Transaction) {
  const row = await waitlist()
    .aggregate<{ count: number }>(
      [
        { $match: { invitation: { $exists: false } } },
        findAccount(),
        { $match: { 'accounts.0': { $exists: false } } },
        { $count: 'count' },
      ],
      { session },
    )
    .next()

  return row?.count ?? 0
}

export function applications(tx: Transaction, q: NonNullable<Query['waitlist']>) {
  const sort = q.order === 'oldest' ? 1 : -1
  const stages = { all: 0, pending: 0, invited: 0, joined: 0, closed: 0 }

  type Row = WaitlistEntry & { accounts: { _id: ObjectId; deletedAt?: Date }[] }

  return listPage<Row, Exclude<keyof typeof stages, 'all'>>(
    tx,
    waitlist(),
    [
      ...(q.after ? [{ $match: { _id: { $gt: q.after } } }] : []),
      ...(q.search
        ? [
            {
              $match: {
                $expr: { $gte: [{ $indexOfCP: ['$_id', { $literal: q.search }] }, 0] },
              },
            },
          ]
        : []),
      { $sort: q.order ? { createdAt: sort, _id: sort } : { _id: 1 } },
      { $project: { createdAt: 1, useCase: 1, invitation: 1, firstInviteSentAt: 1 } },
      findAccount(),
      {
        $set: {
          stage: {
            $cond: [
              { $or: ['$invitation.activatedAt', { $gt: [{ $size: '$accounts' }, 0] }] },
              'joined',
              { $cond: ['$invitation', invitationStage(tx.now), 'pending'] },
            ],
          },
        },
      },
    ],
    q,
    stages,
  )
}

function invitationStage(now: Date) {
  return {
    $cond: [
      { $or: ['$invitation.revokedAt', { $lte: ['$invitation.expiresAt', now] }] },
      'closed',
      'invited',
    ],
  }
}
