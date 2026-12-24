import { agentDevices } from '@/lib/agent/devices/device-record'
import { teams } from '@/lib/identity/shared'

import { cloudStore } from './records'

// Deployment-only counters. Never copy customer IDs, financial payloads or
// external subscription status into a Cloud entitlement.
export async function billingInventory() {
  const { accounts, allocations, periods } = cloudStore()
  const legacy = {
    $or: [{ boxVcpuLimit: { $exists: true } }, { billing: { $exists: true, $nin: [null, {}] } }],
  }
  const overlap = await teams()
    .aggregate<{ count: number }>([
      { $match: legacy },
      { $project: { teamId: { $toString: '$_id' } } },
      {
        $lookup: {
          from: accounts.collectionName,
          localField: 'teamId',
          foreignField: '_id',
          as: 'account',
        },
      },
      { $match: { 'account.authority': 'cloud' } },
      { $count: 'count' },
    ])
    .next()
  const conflicts = await agentDevices()
    .aggregate<{ count: number }>([
      { $match: { 'box.teamId': { $exists: true } } },
      {
        $group: {
          _id: { teamId: '$box.teamId', userId: { $ifNull: ['$box.createdBy', '$userId'] } },
          n: { $sum: 1 },
        },
      },
      { $match: { n: { $gt: 1 } } },
      { $count: 'count' },
    ])
    .next()

  return {
    legacyTeams: await teams().countDocuments(legacy),
    conflictingAuthorities: overlap?.count ?? 0,
    conflictingLegacyClaims: conflicts?.count ?? 0,
    cloudAccounts: await accounts.countDocuments({ authority: 'cloud' }),
    manualGrants: await periods.countDocuments({ source: 'manual' }),
    liveClaims: await allocations.countDocuments({ live: true }),
    externalInvoices: 'not_observed',
  }
}
