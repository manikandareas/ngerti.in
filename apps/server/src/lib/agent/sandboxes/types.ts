import type { ObjectId } from 'mongodb'

/**
 * A per-user VPS sandbox from the retired subscription path. Members now get a cloud
 * computer instead; these records only drive the removal of the old containers and
 * volumes (see `retire.ts`).
 */
export type UserSandboxVolumeCleanup = {
  status: 'queued' | 'completed'
  reason: 'team_removal' | 'team_leave' | 'manual' | 'retired'
  queuedAt: Date
  retainUntil: Date
  completedAt?: Date
}

export type UserSandboxDoc = {
  _id?: ObjectId
  sandboxId: string
  teamId: string
  userId: string
  containerName: string
  containerId?: string
  volumeName: string
  status: 'provisioning' | 'running' | 'paused' | 'stopping' | 'deprovisioned'
  deprovisionedAt?: Date | null
  volumeCleanup?: UserSandboxVolumeCleanup
  updatedAt: Date
}
