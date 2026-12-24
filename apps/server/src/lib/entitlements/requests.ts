import { randomUUID } from 'node:crypto'

import { accountForUpdate, saveAccount } from '@/lib/billing/grants'
import { emit, mutate } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { enforce } from '@/lib/cloud-admin/policy'

import { assignable, currentMember, isContact, sameSeat, stale, unavailable } from './scope'

import type { Member } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

function change(member: Member, key: string) {
  return { teamId: member.teamId, actorId: member.userId, key, reason: 'member_request' }
}

async function reviewer(tx: Transaction, member: Member) {
  const { seat, role, legacy } = await currentMember(tx, member)
  const account = await cloudStore().accounts.findOne(
    { _id: member.teamId },
    { session: tx.session },
  )

  if (legacy || account?.authority !== 'cloud' || !isContact(account, seat, role))
    throw unavailable()

  return account
}

export function pendingRequests(member: Member) {
  return cloudTransaction(async (tx) => {
    const account = await reviewer(tx, member)
    const { session } = tx
    const rows = await cloudStore()
      .requests.find(
        { teamId: member.teamId, revision: account.revision, state: 'pending' },
        { session },
      )
      .sort({ at: 1 })
      .limit(100)
      .toArray()

    return {
      requests: rows.map((r) => ({
        id: r._id,
        candidate: r.userId,
        revision: r.revision,
        at: r.at.toISOString(),
      })),
    }
  })
}

export function requestSeat(member: Member, key: string, revision: number) {
  return mutate(
    change(member, key),
    'request',
    [revision],
    async (tx) => {
      const { session } = tx

      await enforce(tx, member, 'enrollment')
      const { seat, legacy } = await currentMember(tx, member, true)
      const account = await accountForUpdate(tx, member.teamId, revision)

      if (legacy || !(await assignable(tx, account))) throw unavailable()
      const { requests } = cloudStore()
      const old = await requests.findOne({ ...member, state: 'pending' }, { session })

      if (old && sameSeat(old, seat) && old.revision === revision) return { id: old._id, revision }
      if (old) await requests.updateOne({ _id: old._id }, { $set: { state: 'stale' } }, { session })
      const id = randomUUID()

      await requests.insertOne(
        { ...seat, _id: id, at: tx.now, revision, state: 'pending' },
        { session },
      )
      await emit(tx, { teamId: member.teamId, userId: account.contactId }, 'access', id)

      return { id, revision }
    },
    async (tx) => {
      await currentMember(tx, member)
    },
  )
}

export function decideSeat(
  member: Member,
  key: string,
  id: string,
  revision: number,
  accept: boolean,
) {
  return mutate(
    change(member, key),
    'decision',
    [id, revision, accept],
    async (tx) => {
      const { teamId } = member
      const { session } = tx
      const { requests } = cloudStore()
      const request = await requests.findOne({ teamId, _id: id, state: 'pending' }, { session })

      if (!request) throw unavailable()
      const account = await accountForUpdate(tx, teamId, revision)

      await enforce(tx, request, 'enrollment')
      const { seat } = await currentMember(tx, request, true)

      if (
        !sameSeat(request, seat) ||
        request.revision !== revision ||
        !(await assignable(tx, account))
      )
        throw stale()
      await requests.updateOne(
        { _id: id },
        { $set: { state: accept ? 'accepted' : 'declined' } },
        { session },
      )
      if (accept) {
        account.seat = seat
        await saveAccount(tx, account)
        await requests.updateMany(
          { teamId, state: 'pending' },
          { $set: { state: 'stale' } },
          { session },
        )
      }
      await emit(tx, seat, 'access', id)

      return { id, revision: account.revision }
    },
    async (tx) => {
      await reviewer(tx, member)
    },
  )
}
