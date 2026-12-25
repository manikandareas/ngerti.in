import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { membershipEpoch } from '@/lib/entitlements/membership'
import { userSessions } from '@/lib/identity/sessions'

import type { Member, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

/** A short-lived permission to download. It holds counts, never private content. */
export type ExportRecord = Seat & {
  _id: string
  /** The sign-in that was verified. Signing out ends the export. */
  sessionId: string
  workspace?: { computerId: string; generation: number; manifest: string }
  conversations: number
  files: number
  bytes: number
  omitted: { conversations: number; files: number }
  createdAt: Date
  expiresAt: Date
}

export const EXPORT_MS = 10 * 60_000
export const privateExports = () => db().collection<ExportRecord>('cloud_private_exports')

export async function prepareExitStorage() {
  await Promise.all([
    privateExports().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    privateExports().createIndex({ teamId: 1, userId: 1 }),
  ])
}

export function revokeExports({ session }: Transaction, { teamId, userId }: Member) {
  return privateExports().deleteMany({ teamId, userId }, { session })
}

/** Read again throughout a download, so a revoked export stops part way. */
export async function exportIsLive(record: ExportRecord) {
  const { _id, teamId, userId, joinedAt, sessionId } = record
  const live = { $gt: new Date() }
  const [current, signedIn, epoch] = await Promise.all([
    privateExports().findOne({ _id, sessionId, expiresAt: live }, { projection: { _id: 1 } }),
    userSessions().findOne(
      { _id: new ObjectId(sessionId), userId, expiresAt: live },
      { projection: { _id: 1 } },
    ),
    membershipEpoch(teamId, userId),
  ])

  return Boolean(current && signedIn && epoch === joinedAt.getTime())
}
