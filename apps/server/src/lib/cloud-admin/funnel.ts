import { cloudStore } from '@/lib/billing/records'
import { trialPrefix, visitors, waitlist } from '@/lib/waitlist-store'

import { reportingStart } from './overview'

import type { WaitlistFunnel } from './contract'
import type { Transaction } from '@/lib/billing/storage'

const countWhen = (...conditions: unknown[]) => ({ $sum: { $cond: [{ $and: conditions }, 1, 0] } })

// Count the same signup cohort through every step, independent of the admin page cursor.
// Each address counts once, even after a resend, revocation or trial expiry.
export async function waitlistFunnel(
  { session, now }: Transaction,
  days: number,
): Promise<WaitlistFunnel> {
  const recent = { $gte: reportingStart(now, days), $lte: now }
  const [traffic] = await visitors()
    .aggregate<{ visitors: number; convertedVisitors: number }>(
      [
        { $match: { lastSeenAt: recent } },
        {
          $group: {
            _id: null,
            visitors: { $sum: 1 },
            convertedVisitors: countWhen({ $gte: ['$lastSignupAt', recent.$gte] }),
          },
        },
      ],
      { session },
    )
    .toArray()

  const [cohort] = await waitlist()
    .aggregate<Omit<WaitlistFunnel, 'visitors' | 'convertedVisitors'>>(
      [
        { $match: { createdAt: recent } },
        {
          $project: {
            _id: 0,
            invited: {
              $or: [
                // A consumed invitation proves admission even if the mail receipt was lost.
                '$invitation.activatedAt',
                '$firstInviteSentAt',
                { $in: ['$invitation.delivery', ['provider_accepted', 'simulated']] },
              ],
            },
            verified: '$invitation.activatedAt',
            team: '$invitation.teamId',
            source: { $concat: [trialPrefix, '$invitation.id'] },
          },
        },
        {
          $lookup: {
            from: cloudStore().periods.collectionName,
            localField: 'team',
            foreignField: 'teamId',
            pipeline: [{ $match: { start: { $lte: now } } }, { $project: { _id: 0, sourceId: 1 } }],
            as: 'periods',
          },
        },
        {
          $group: {
            _id: null,
            joined: { $sum: 1 },
            invited: countWhen('$invited'),
            verified: countWhen('$verified'),
            workspaces: countWhen('$verified', '$team'),
            trials: countWhen('$verified', '$team', {
              $in: ['$source', '$periods.sourceId'],
            }),
          },
        },
      ],
      { session },
    )
    .toArray()

  return {
    visitors: traffic?.visitors ?? 0,
    convertedVisitors: traffic?.convertedVisitors ?? 0,
    joined: cohort?.joined ?? 0,
    invited: cohort?.invited ?? 0,
    verified: cohort?.verified ?? 0,
    workspaces: cohort?.workspaces ?? 0,
    trials: cohort?.trials ?? 0,
  }
}
