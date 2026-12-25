import { cloudTransaction } from '@/lib/billing/storage'
import { currentMember } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { isCloud } from '@/lib/instance/cloud'

import { cancel } from './operations'
import { operations, parked, waiting } from './store'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

type Conversation = { teamId?: string; userId: string; sessionId: string }

export async function waitingMessages(conversation: Conversation, actorId: string) {
  const { teamId, userId, sessionId: targetId } = conversation

  if (!isCloud() || !teamId || actorId !== userId) return []

  return cloudTransaction(async (tx) => {
    const { seat } = await currentMember(tx, { teamId, userId })
    const opts = { session: tx.session }
    const rows = await operations()
      .find({ ...seat, targetId, source: 'task', state: { $in: waiting } }, opts)
      .sort({ createdAt: 1, _id: 1 })
      .toArray()

    if (!rows.length) return []
    const items = await parked()
      .find({ ...seat, targetId, _id: { $in: rows.map((o) => o._id) } }, opts)
      .toArray()

    return rows.flatMap((row) =>
      items.filter((item) => item._id === row._id).map((item) => item.message),
    )
  })
}

export async function takeWaiting(
  conversation: Conversation,
  actorId: string,
  messageId: string,
): Promise<PendingUserMessage | undefined> {
  const { teamId, userId, sessionId: targetId } = conversation

  if (!isCloud() || !teamId || actorId !== userId) return

  return cloudTransaction(async (tx) => {
    const { seat } = await currentMember(tx, { teamId, userId }, true)
    const opts = { session: tx.session }
    const op = await operations().findOne(
      { ...seat, targetId, messageId, source: 'task', state: { $in: waiting } },
      opts,
    )

    if (!op) return
    if (op.dispatching)
      throw new AppError(409, 'queue_conflict', 'The request is already starting.')
    const row = await parked().findOne({ ...seat, _id: op._id, targetId }, opts)

    if (!row?.message.chat || row.message.actorUserId !== userId) return
    await cancel(tx, op)

    return row.message
  })
}
