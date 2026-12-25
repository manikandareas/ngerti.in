import { db } from '@/lib/db'

import type { DeviceAgentRecords } from './agent-registry'
import type { RequestOrigin } from '@/lib/request-origin'
import type { Collection } from 'mongodb'

/**
 * A machine Ngertiin created for this device; absent for a person's own computer. Its state is
 * never stored: instabox and presence know it. A `k8s` Box is the pod of a managed runtime,
 * which the team reaches through that runtime, so it is never listed as one of the team's Boxes.
 */
export type AgentDeviceBox = {
  /** `docker`: a member's cloud computer, a container on this deployment's own host (box-docker). */
  provider: 'instabox' | 'k8s' | 'docker'
  /** Set once the machine is ordered; a row without one is still being created. For `docker`, the container name. */
  sandboxId?: string
  /** Managed machines are addressable only through the Cloud outbox. */
  managed?: { allocationId: string; generation: number }
  /** A unique self-service slot, held until the computer is deleted. */
  selfServe?: true
  /** Unclaimed Docker computers are reconciled after a crash or failed start. */
  provisioningAt?: Date
  cleanupAt?: Date
  /** The vCPUs it was ordered with; they count against the team's limit until the machine is listed. */
  vcpus?: number
  /** Asset scope; independent of the host's transport owner. */
  teamId: string
  /** The team's instabox account binding it lives on; absent is the deployment's account. */
  accountId?: string
  /** Its owner; the transport `userId` stays whoever's credential the machine holds. */
  createdBy?: string
  /** When an update last restarted its host; see box-updating. */
  updateStartedAt?: Date
  /** Its owner lets those who only use it open a terminal too; see manage-access. */
  useTerminal?: boolean
}

/** In one team: who may use a computer and who may also manage it. */
export type DeviceGrant = {
  teamId: string
  everyone: boolean
  userIds: string[]
  managerIds: string[]
}

export type AgentDevice = DeviceAgentRecords & {
  /** Stable opaque UUID identifying this computer independently of legacy composite IDs. */
  computerId?: string
  userId: string
  deviceId: string
  label: string
  /** Its switch for updating itself when idle, as it last reported it; the computer keeps it. */
  autoInstall?: boolean
  platform: string
  /** The machine's model as the OS names it, e.g. "MacBook Pro"; absent for a Box. */
  model?: string
  /** Last advertised tunnel mode: `bridge` is strictly private to its owner and hosts no harnesses. */
  mode?: 'bridge' | 'full_runtime'
  allowLocalExec: boolean
  box?: AgentDeviceBox
  /** Who besides its owner may use or manage it, one grant per team; see box-access. */
  access?: DeviceGrant[]
  /** Revoking a grant cannot make a previously shared home a clean personal login. */
  sharedHome?: true
  /** sha256 of the credential a join token issued; absent for devices signed in as their owner. */
  credentialHash?: string
  credentialIssuedAt?: Date
  /**
   * When its host reported in: set on its first report of each connection and when its agent
   * list changes. Absent means it has never joined; a Box is still starting until then.
   */
  lastSeenAt?: Date
  /** Where the host connected from when it last reported in. */
  lastSeen?: RequestOrigin
  createdAt: Date
  updatedAt: Date
}

export type AgentDeviceRegistration = Pick<
  AgentDevice,
  'deviceId' | 'label' | 'platform' | 'model' | 'mode' | 'allowLocalExec'
>

export const agentDevices = (): Collection<AgentDevice> =>
  db().collection<AgentDevice>('agent_devices')

export async function setupAgentDeviceIndexes(): Promise<void> {
  const collection = agentDevices()

  await collection.createIndex(
    { userId: 1, deviceId: 1 },
    { unique: true, name: 'agent_device_user_device_unique' },
  )
  // Legacy computers are checked before insertion. Do not fail the upgrade if a
  // previous release already created duplicates or transferred a computer.
  await collection.createIndex(
    { 'box.teamId': 1, 'box.createdBy': 1 },
    {
      unique: true,
      partialFilterExpression: { 'box.selfServe': true },
      name: 'docker_member_slot',
    },
  )
  await collection.createIndex(
    { credentialHash: 1 },
    {
      unique: true,
      partialFilterExpression: { credentialHash: { $exists: true } },
      name: 'agent_device_credential_unique',
    },
  )
  await collection.createIndex(
    { 'box.teamId': 1, deviceId: 1 },
    {
      partialFilterExpression: { 'box.teamId': { $exists: true } },
      name: 'agent_device_box_team',
    },
  )
}
