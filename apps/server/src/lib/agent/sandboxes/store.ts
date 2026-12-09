import { db } from '@/lib/db'

import type { UserSandboxDoc, UserSandboxVolumeCleanup } from './types'
import type { Collection } from 'mongodb'

export const agentUserSandboxes = (): Collection<UserSandboxDoc> =>
  db().collection<UserSandboxDoc>('agent_user_sandboxes')

export type UserSandboxStore = {
  /** Sandboxes whose container has not been removed yet. */
  listLive: () => Promise<UserSandboxDoc[]>
  markRetired: (sandboxId: string, at: Date, volumeCleanup: UserSandboxVolumeCleanup) => Promise<void>
  listDueVolumeCleanups: (now: Date) => Promise<UserSandboxDoc[]>
  completeVolumeCleanup: (sandboxId: string, at: Date) => Promise<void>
}

export const defaultUserSandboxStore: UserSandboxStore = {
  async listLive() {
    return agentUserSandboxes().find({ status: { $ne: 'deprovisioned' } }).toArray()
  },

  async markRetired(sandboxId, at, volumeCleanup) {
    await agentUserSandboxes().updateOne(
      { sandboxId },
      { $set: { status: 'deprovisioned', deprovisionedAt: at, volumeCleanup, updatedAt: at } },
    )
  },

  async listDueVolumeCleanups(now) {
    return agentUserSandboxes()
      .find({ 'volumeCleanup.status': 'queued', 'volumeCleanup.retainUntil': { $lte: now } })
      .toArray()
  },

  async completeVolumeCleanup(sandboxId, at) {
    await agentUserSandboxes().updateOne(
      { sandboxId },
      {
        $set: {
          'volumeCleanup.status': 'completed',
          'volumeCleanup.completedAt': at,
          updatedAt: at,
        },
      },
    )
  },
}
