import { cloudStore } from '@/lib/billing/records'

import { adminStore } from './store'

import type { Person } from './contract'
import type { Period } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

// Keep totals independent of the most recent journal page and never read
// conversation fields. A missing token measurement is different from zero.
export async function memberUsage(tx: Transaction, periods: Period[]) {
  const { holds, runs } = cloudStore()
  const opts = { session: tx.session }
  const period = periods.find((p) => p.start <= tx.now && p.end > tx.now)

  if (!period) return
  const scope = { teamId: period.teamId, userId: period.userId, periodId: period._id }
  const activity = await runs
    .aggregate<{ count: number; lastRun: Date }>(
      [
        { $match: { ...scope, startedAt: { $exists: true } } },
        { $group: { _id: null, count: { $sum: 1 }, lastRun: { $max: '$startedAt' } } },
      ],
      opts,
    )
    .next()
  const usage = await holds
    .aggregate<{ tokens: number; missing: number }>(
      [
        { $match: { ...scope, unit: 'ai_nano_usd', state: 'settled' } },
        {
          $group: {
            _id: null,
            tokens: { $sum: '$receipt.tokens' },
            missing: { $sum: { $cond: [{ $isNumber: '$receipt.tokens' }, 0, 1] } },
          },
        },
      ],
      opts,
    )
    .next()

  return {
    periodId: period._id,
    runs: activity?.count ?? 0,
    lastRun: activity?.lastRun.toISOString(),
    tokens: usage?.missing ? null : (usage?.tokens ?? 0),
  }
}

export function mask(email?: string) {
  if (!email) return 'Unavailable'
  const [prefix, domain] = email.split('@')

  return `${prefix?.slice(0, 3) ?? ''}•••@${domain?.slice(0, 1) ?? ''}•••`
}

// Keep the user's allowance changes visible even after more recent dashboard
// reads or reservations have pushed them off the first page of the team audit.
export async function allowanceHistory(tx: Transaction, teamId: string, person?: Person) {
  if (!person) return []
  const rows = await adminStore()
    .audit.find(
      {
        teamId,
        subject: person.id,
        at: { $gte: new Date(person.joined) },
        action: { $in: ['grant', 'activate_trial', 'adjust_allowance'] },
        outcome: 'allowed',
      },
      { session: tx.session },
    )
    .sort({ at: -1, _id: -1 })
    .limit(15)
    .toArray()

  return rows.map(({ _id, at, action, before, after, caseRef }) => ({
    id: _id,
    at: at.toISOString(),
    action,
    before,
    after,
    caseRef,
  }))
}
