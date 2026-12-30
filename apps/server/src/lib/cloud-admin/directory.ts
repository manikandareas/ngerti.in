import { ObjectId } from 'mongodb'

import { cloudStore } from '@/lib/billing/records'
import { teams, users } from '@/lib/identity/shared'

import { fundingRestrictions } from './funding'
import { listPage } from './lists'
import { mask } from './member-usage'
import { allowance, blocked, emptyPolicy } from './policy'
import { adminStore } from './store'

import type { DirectoryRow, Query } from './contract'
import type { Transaction } from '@/lib/billing/storage'

type Directory = NonNullable<Query['directory']>
type MemberRow = {
  _id: ObjectId
  email: string
  createdAt: Date
  team?: { id: string; joined: Date }
  period?: { _id: string; end: Date; frozen?: string }
}

function membershipPage(tx: Transaction, q: Directory) {
  const order = q.order === 'oldest' ? 1 : -1
  const id = q.search && ObjectId.isValid(q.search) ? new ObjectId(q.search) : undefined
  const stages = { all: 0, funded: 0, unfunded: 0, no_team: 0 }

  return listPage<MemberRow, Exclude<keyof typeof stages, 'all'>>(
    tx,
    users(),
    [
      {
        $match: {
          deletedAt: { $exists: false },
          ...(q.search && !id ? { email: q.search } : {}),
        },
      },
      { $project: { email: 1, createdAt: 1 } },
      {
        $lookup: {
          from: teams().collectionName,
          localField: '_id',
          foreignField: 'members.userId',
          let: { user: '$_id' },
          pipeline: [
            { $match: { deletedAt: { $exists: false } } },
            { $unwind: '$members' },
            {
              $match: {
                'members.deletedAt': { $exists: false },
                $expr: { $eq: ['$members.userId', '$$user'] },
              },
            },
            {
              $project: {
                _id: 0,
                id: { $toString: '$_id' },
                joined: '$members.joinedAt',
              },
            },
          ],
          as: 'team',
        },
      },
      { $unwind: { path: '$team', preserveNullAndEmptyArrays: true } },
      ...(id ? [{ $match: { $or: [{ _id: id }, { 'team.id': q.search }] } }] : []),
      { $sort: { createdAt: order, _id: order, 'team.id': 1 } },
      {
        $lookup: {
          from: cloudStore().periods.collectionName,
          localField: 'team.id',
          foreignField: 'teamId',
          let: { user: { $toString: '$_id' }, joined: '$team.joined' },
          pipeline: [
            {
              $match: {
                start: { $lte: tx.now },
                end: { $gt: tx.now },
                $expr: {
                  $and: [{ $eq: ['$userId', '$$user'] }, { $eq: ['$joinedAt', '$$joined'] }],
                },
              },
            },
            { $project: { end: 1, frozen: 1 } },
            { $limit: 1 },
          ],
          as: 'period',
        },
      },
      { $unwind: { path: '$period', preserveNullAndEmptyArrays: true } },
      {
        $set: {
          stage: { $cond: ['$team', { $cond: ['$period', 'funded', 'unfunded'] }, 'no_team'] },
        },
      },
    ],
    q,
    stages,
  )
}

// One row per current membership. Never combine two organizations' balances
// or carry a previous membership's activity across a rejoin.
export async function directory(tx: Transaction, q: Directory, owner: string) {
  const { rows: page, ...pagination } = await membershipPage(tx, q)
  const opts = { session: tx.session }
  const teamIds = page.flatMap((m) => (m.team ? [m.team.id] : []))
  const organizations = await teams()
    .find(
      { _id: { $in: teamIds.map((teamId) => new ObjectId(teamId)) } },
      { ...opts, projection: { ownerID: 1, members: 1, billing: 1, boxVcpuLimit: 1 } },
    )
    .toArray()
  const periodIds = page.flatMap((m) => (m.period ? [m.period._id] : []))
  const { buckets, accounts, holds } = cloudStore()
  const balances = await buckets.find({ periodId: { $in: periodIds } }, opts).toArray()
  const payers = await accounts.find({ _id: { $in: teamIds } }, opts).toArray()
  const policies = await adminStore()
    .policies.find({ _id: { $in: teamIds } }, opts)
    .toArray()
  const latest = await holds
    .aggregate<{ _id: string; at: Date }>(
      [
        { $match: { bucketId: { $in: balances.map((b) => b._id) }, state: 'settled' } },
        { $group: { _id: '$periodId', at: { $max: '$at' } } },
      ],
      opts,
    )
    .toArray()

  const rows = page.map(({ _id, email, createdAt, team, period }): DirectoryRow => {
    const id = _id.toHexString()
    const identity = { id, email: mask(email), created: createdAt.toISOString() }

    if (!team) return { ...identity, balances: [], restricted: true, suspended: false }
    const org = organizations.find((o) => o._id.equals(team.id))
    const account = payers.find((a) => a._id === team.id)
    const controls = policies.find((p) => p._id === team.id) ?? emptyPolicy(team.id)
    const { own, legacy } = org
      ? fundingRestrictions(org, account, owner)
      : { own: true, legacy: false }

    return {
      ...identity,
      teamId: team.id,
      seat: account?.seat?.userId,
      restricted: own || legacy,
      suspended:
        Boolean(account?.suspended) || Boolean(period?.frozen) || blocked(controls, id, tx.now),
      periodEnd: period?.end.toISOString(),
      lastUsed: latest.find((r) => r._id === period?._id)?.at.toISOString(),
      balances: balances
        .filter((b) => b.periodId === period?._id && b.teamId === team.id && b.userId === id)
        .map((b) => ({
          unit: b.unit,
          unlimited: b.unlimited,
          available: allowance(b, controls),
          held: b.held,
        })),
    }
  })

  return { ...pagination, rows }
}
