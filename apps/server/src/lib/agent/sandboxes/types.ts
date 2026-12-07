import { createHash } from 'node:crypto'

import type { EncryptedEnvelope } from '@/models'
import type { ObjectId } from 'mongodb'

export const USER_SANDBOX_STATUSES = [
  'provisioning',
  'running',
  'paused',
  'stopping',
  'deprovisioned',
] as const

export type UserSandboxStatus = (typeof USER_SANDBOX_STATUSES)[number]

export type UserSandboxQuotas = {
  cpus: number
  memoryMb: number
  pidsLimit: number
  diskMb: number
}

export type UserSandboxVolumeCleanup = {
  status: 'queued' | 'completed'
  reason: 'team_removal' | 'team_leave' | 'manual'
  queuedAt: Date
  retainUntil: Date
  completedAt?: Date
}

export type UserSandboxDoc = {
  _id?: ObjectId
  /** Stable opaque UUID identifying this user sandbox. */
  sandboxId: string
  teamId: string
  userId: string
  /** Deterministic isolated container name: `ngertiin-sandbox-<hash>`. */
  containerName: string
  /** Last Docker container ID created for this sandbox. */
  containerId?: string
  /** Dedicated persistent volume owned exclusively by `(teamId, userId)`. */
  volumeName: string
  image: string
  networkName: string
  internalUrl: string
  healthUrl: string
  /** Envelope-encrypted per-sandbox 32-byte ACP auth key (never shared across users). */
  authKeyEnvelope: EncryptedEnvelope
  status: UserSandboxStatus
  quotas: UserSandboxQuotas
  lastActiveAt: Date
  pausedAt?: Date | null
  deprovisionedAt?: Date | null
  volumeCleanup?: UserSandboxVolumeCleanup
  createdAt: Date
  updatedAt: Date
}

export type UserSandboxView = {
  enabled: boolean
  sandbox: {
    sandboxId: string
    teamId: string
    userId: string
    containerName: string
    status: UserSandboxStatus
    quotas: UserSandboxQuotas
    lastActiveAt: string
    pausedAt?: string
    createdAt: string
    updatedAt: string
  } | null
}

/** Deterministic 16-hex-char identifier per `(teamId, userId)` pair. */
export function userSandboxHash(teamId: string, userId: string): string {
  return createHash('sha256')
    .update(`ngertiin.user-sandbox.v1:${teamId}:${userId}`)
    .digest('hex')
    .slice(0, 16)
}

export function userSandboxContainerName(teamId: string, userId: string): string {
  return `ngertiin-sandbox-${userSandboxHash(teamId, userId)}`
}

export function userSandboxVolumeName(teamId: string, userId: string): string {
  return `ngertiin-sandbox-vol-${userSandboxHash(teamId, userId)}`
}

export function userSandboxInternalUrl(containerName: string): string {
  return `ws://${containerName}:8080/acp`
}

export function userSandboxHealthUrl(containerName: string): string {
  return `http://${containerName}:8080/`
}

export function toUserSandboxView(doc: UserSandboxDoc | null, enabled: boolean): UserSandboxView {
  if (!doc || doc.status === 'deprovisioned') {
    return { enabled, sandbox: null }
  }

  return {
    enabled,
    sandbox: {
      sandboxId: doc.sandboxId,
      teamId: doc.teamId,
      userId: doc.userId,
      containerName: doc.containerName,
      status: doc.status,
      quotas: doc.quotas,
      lastActiveAt: doc.lastActiveAt.toISOString(),
      ...(doc.pausedAt ? { pausedAt: doc.pausedAt.toISOString() } : {}),
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    },
  }
}
