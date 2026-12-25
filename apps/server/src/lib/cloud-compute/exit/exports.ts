import { randomUUID } from 'node:crypto'

import { mutate } from '@/lib/billing/mutation'
import { cloudTransaction } from '@/lib/billing/storage'
import { currentMember, sameSeat, stale, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'

import { openExport } from './archive'
import { planExport } from './scope'
import { EXPORT_MS, privateExports, revokeExports } from './store'
import { exportHost, planWorkspace } from './workspace'

import type { ExportInput } from '@/lib/api/cloud-exit'
import type { Member } from '@/lib/billing/records'

/**
 * An application export requires membership. A workspace export additionally
 * requires the same authorized, already running generation throughout.
 */
export async function createPrivateExport(
  member: Member,
  sessionId: string,
  key: string,
  input: ExportInput = { scope: 'private_conversations' },
) {
  const { teamId, userId } = member
  const { seat } = await cloudTransaction((tx) => currentMember(tx, member))
  const plan =
    input.scope === 'private_workspace' ? await planWorkspace(seat, input) : await planExport(seat)
  const { id } = await mutate(
    { teamId, actorId: userId, key, reason: 'user_request' },
    'private_export',
    [sessionId, input],
    async (tx) => {
      const current = await currentMember(tx, member, true)

      if (!sameSeat(seat, current.seat)) throw stale()
      if ('workspace' in plan) await exportHost(tx, seat, plan.workspace)
      const _id = randomUUID()

      await revokeExports(tx, member)
      await privateExports().insertOne(
        {
          ...seat,
          _id,
          sessionId,
          conversations: 'scope' in plan ? plan.scope.conversations.length : 0,
          ...('workspace' in plan ? { workspace: plan.workspace } : {}),
          files: plan.files.length,
          bytes: plan.bytes,
          omitted: plan.omitted,
          createdAt: tx.now,
          expiresAt: new Date(tx.now.getTime() + EXPORT_MS),
        },
        { session: tx.session },
      )

      return { id: _id, revision: 1 }
    },
    async (tx) => {
      await currentMember(tx, member)
    },
  )
  const record = await privateExports().findOne({ _id: id, expiresAt: { $gt: new Date() } })

  if (!record || !sameSeat(seat, record))
    throw new AppError(410, 'export_expired', 'Prepare a new export')
  const { conversations, files, bytes, omitted, expiresAt } = record

  return { id, conversations, files, bytes, omitted, expiresAt: expiresAt.toISOString() }
}

export async function downloadPrivateExport(
  member: Member,
  sessionId: string,
  id: string,
  signal: AbortSignal,
) {
  const { teamId, userId } = member
  const record = await privateExports().findOne({ _id: id, teamId, userId, sessionId })

  if (!record) throw unavailable()

  return openExport(record, signal)
}
