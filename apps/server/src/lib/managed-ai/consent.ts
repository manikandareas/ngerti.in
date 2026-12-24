import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { mutate } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { activePeriod, currentMember, sameSeat, stale, unavailable } from '@/lib/entitlements/scope'

import { managedCatalog, noticeId } from './catalog'

import type { Member } from '@/lib/billing/records'

export type NoticeDecision = {
  version: string
  revision: number
  decisionRevision: number
  accepted: boolean
}

// Never infer this decision from a generic AI header or another workspace.
export function decideManagedNotice(member: Member, key: string, decision: NoticeDecision) {
  const { revision, version, decisionRevision, accepted } = decision

  return mutate(
    {
      teamId: member.teamId,
      actorId: member.userId,
      key,
      reason: accepted ? 'accepted' : 'revoked',
    },
    'managed_ai_notice',
    [revision, version, decisionRevision, accepted],
    async (tx) => {
      const { seat, legacy, noticeRevision } = await currentMember(tx, member, true)
      const offer = managedCatalog(seat)
      const { accounts, notices } = cloudStore()
      const opts = { session: tx.session }
      const account = await accounts.findOne({ _id: seat.teamId }, opts)

      if (legacy || !offer || account?.authority !== 'cloud' || !sameSeat(account.seat, seat))
        throw unavailable()
      if (
        version !== offer.version ||
        account.revision !== revision ||
        noticeRevision !== decisionRevision
      )
        throw stale()
      if (accepted && (!config.cloud.managedAI || !(await activePeriod(tx, seat))))
        throw unavailable()

      const id = randomUUID()

      await notices.updateOne(
        { _id: noticeId(seat) },
        {
          $set: {
            ...seat,
            version,
            accepted,
            revision: decisionRevision + 1,
            updatedAt: tx.now,
            decisionId: id,
          },
        },
        { ...opts, upsert: true },
      )

      return { id, revision: decisionRevision + 1 }
    },
    async (tx) => {
      await currentMember(tx, member)
    },
  )
}
