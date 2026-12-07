import { db } from '@/lib/db'

import type { UserSandboxDoc, UserSandboxStatus, UserSandboxVolumeCleanup } from './types'
import type { Collection } from 'mongodb'

export const agentUserSandboxes = (): Collection<UserSandboxDoc> =>
  db().collection<UserSandboxDoc>('agent_user_sandboxes')

export async function setupUserSandboxIndexes(): Promise<void> {
  const collection = agentUserSandboxes()

  await collection.createIndex(
    { teamId: 1, userId: 1 },
    { unique: true, name: 'agent_user_sandboxes_team_user_unique' },
  )
  await collection.createIndex(
    { sandboxId: 1 },
    { unique: true, name: 'agent_user_sandboxes_id_unique' },
  )
  await collection.createIndex(
    { status: 1, lastActiveAt: 1 },
    { name: 'agent_user_sandboxes_status_idle' },
  )
  await collection.createIndex(
    { 'volumeCleanup.status': 1, 'volumeCleanup.retainUntil': 1 },
    { name: 'agent_user_sandboxes_volume_cleanup' },
  )
}

export type UserSandboxStore = {
  findByOwner: (teamId: string, userId: string) => Promise<UserSandboxDoc | null>
  upsertSandbox: (doc: UserSandboxDoc) => Promise<UserSandboxDoc>
  updateStatus: (
    teamId: string,
    userId: string,
    patch: {
      status?: UserSandboxStatus
      containerId?: string
      lastActiveAt?: Date
      pausedAt?: Date | null
      deprovisionedAt?: Date | null
      volumeCleanup?: UserSandboxVolumeCleanup | null
    },
  ) => Promise<UserSandboxDoc | null>
  touchActivity: (teamId: string, userId: string, at?: Date) => Promise<void>
  listIdleRunning: (olderThan: Date) => Promise<UserSandboxDoc[]>
  listDueVolumeCleanups: (now: Date) => Promise<UserSandboxDoc[]>
}

export const defaultUserSandboxStore: UserSandboxStore = {
  async findByOwner(teamId, userId) {
    return agentUserSandboxes().findOne({ teamId, userId })
  },

  async upsertSandbox(doc) {
    await agentUserSandboxes().replaceOne({ teamId: doc.teamId, userId: doc.userId }, doc, {
      upsert: true,
    })

    return doc
  },

  async updateStatus(teamId, userId, patch) {
    const $set: Record<string, unknown> = { updatedAt: new Date() }
    const $unset: Record<string, ''> = {}

    if (patch.status !== undefined) $set.status = patch.status
    if (patch.containerId !== undefined) $set.containerId = patch.containerId
    if (patch.lastActiveAt !== undefined) $set.lastActiveAt = patch.lastActiveAt
    if (patch.pausedAt === null) $unset.pausedAt = ''
    else if (patch.pausedAt !== undefined) $set.pausedAt = patch.pausedAt
    if (patch.deprovisionedAt === null) $unset.deprovisionedAt = ''
    else if (patch.deprovisionedAt !== undefined) $set.deprovisionedAt = patch.deprovisionedAt
    if (patch.volumeCleanup === null) $unset.volumeCleanup = ''
    else if (patch.volumeCleanup !== undefined) $set.volumeCleanup = patch.volumeCleanup

    return agentUserSandboxes().findOneAndUpdate(
      { teamId, userId },
      { $set, ...(Object.keys($unset).length ? { $unset } : {}) },
      { returnDocument: 'after' },
    )
  },

  async touchActivity(teamId, userId, at = new Date()) {
    await agentUserSandboxes().updateOne(
      { teamId, userId, status: { $ne: 'deprovisioned' } },
      { $set: { lastActiveAt: at, updatedAt: at } },
    )
  },

  async listIdleRunning(olderThan) {
    return agentUserSandboxes()
      .find({ status: 'running', lastActiveAt: { $lte: olderThan } })
      .toArray()
  },

  async listDueVolumeCleanups(now) {
    return agentUserSandboxes()
      .find({
        'volumeCleanup.status': 'queued',
        'volumeCleanup.retainUntil': { $lte: now },
      })
      .toArray()
  },
}
