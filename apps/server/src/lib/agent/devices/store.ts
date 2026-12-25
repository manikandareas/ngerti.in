import { randomUUID } from 'node:crypto'

import { agentDevices } from './device-record'

import type { AgentDeviceRegistration, AgentDeviceBox, AgentDevice } from './device-record'

export { isActiveTeamMember } from './team-membership'

/**
 * Registers the device, or refreshes what it reports about itself. The label is
 * written only for a new device: a person renames it through `renameAgentDevice`,
 * and the machine's own re-registration (every Desktop launch, every host start)
 * must not undo that.
 */
export async function upsertAgentDevice(
  userId: string,
  { label, ...device }: AgentDeviceRegistration,
): Promise<void> {
  const now = new Date()

  await agentDevices().updateOne(
    { userId, deviceId: device.deviceId },
    {
      $set: { ...device, userId, updatedAt: now },
      $setOnInsert: { computerId: randomUUID(), label, createdAt: now },
    },
    { upsert: true },
  )
}

export async function renameAgentDevice(
  userId: string,
  deviceId: string,
  label: string,
): Promise<boolean> {
  const result = await agentDevices().updateOne(
    { userId, deviceId },
    { $set: { label, updatedAt: new Date() } },
  )

  return result.matchedCount === 1
}

export async function setAgentDeviceMode(
  userId: string,
  deviceId: string,
  mode: 'bridge' | 'full_runtime',
): Promise<boolean> {
  const result = await agentDevices().updateOne(
    { userId, deviceId, box: { $exists: false } },
    { $set: { mode, updatedAt: new Date() } },
  )

  return result.matchedCount === 1
}

/** A joined device is always new, so a join token can never take over an existing one. */
export async function insertJoinedAgentDevice(
  userId: string,
  device: AgentDeviceRegistration,
  credentialHash: string,
): Promise<void> {
  const now = new Date()

  await agentDevices().insertOne({
    ...device,
    computerId: randomUUID(),
    userId,
    credentialHash,
    credentialIssuedAt: now,
    createdAt: now,
    updatedAt: now,
  })
}

/**
 * A Box's device row exists from the moment the machine is ordered, so the UI can show it.
 * Its creator owns it; `shared` is whom the route chose to let use it.
 */
export async function insertBoxAgentDevice(
  userId: string,
  device: AgentDeviceRegistration & { box: AgentDeviceBox },
  shared?: { everyone: boolean; userIds: string[] },
): Promise<AgentDevice> {
  const now = new Date()
  const created: AgentDevice = {
    ...device,
    computerId: randomUUID(),
    userId,
    box: { ...device.box, createdBy: userId },
    ...(shared?.everyone || shared?.userIds.some((id) => id !== userId)
      ? { sharedHome: true as const }
      : {}),
    access: [
      {
        teamId: device.box.teamId,
        everyone: shared?.everyone ?? false,
        userIds: (shared?.userIds ?? []).filter((id) => id !== userId),
        managerIds: [],
      },
    ],
    createdAt: now,
    updatedAt: now,
  }

  await agentDevices().insertOne(created)

  return created
}

/** The device a managed runtime's pod joins as: the team's, usable by all of it. */
export async function insertManagedRuntimeDevice(
  userId: string,
  device: { deviceId: string; label: string; teamId: string },
): Promise<AgentDevice> {
  const now = new Date()
  const created: AgentDevice = {
    computerId: randomUUID(),
    deviceId: device.deviceId,
    label: device.label,
    platform: 'linux',
    allowLocalExec: false,
    userId,
    box: { provider: 'k8s', teamId: device.teamId, createdBy: userId },
    sharedHome: true,
    access: [{ teamId: device.teamId, everyone: true, userIds: [], managerIds: [] }],
    createdAt: now,
    updatedAt: now,
  }

  await agentDevices().insertOne(created)

  return created
}

/**
 * The join token made for a Box claims that Box's row, and nothing else: the row
 * must still have no credential, so a token can never take over a device in use.
 */
export async function claimBoxAgentDevice(
  userId: string,
  deviceId: string,
  platform: string,
  credentialHash: string,
): Promise<boolean> {
  const now = new Date()
  const result = await agentDevices().updateOne(
    {
      userId,
      deviceId,
      box: { $exists: true },
      credentialHash: { $exists: false },
      'box.managed': { $exists: false },
      'box.cleanupAt': { $exists: false },
    },
    {
      $set: { platform, credentialHash, credentialIssuedAt: now, updatedAt: now },
      $unset: { 'box.provisioningAt': '' },
    },
  )

  return result.matchedCount > 0
}

export async function findAgentDeviceByCredentialHash(
  credentialHash: string,
): Promise<AgentDevice | null> {
  const device = await agentDevices().findOne({ credentialHash })

  if (!device?.box?.managed) return device
  const { allowHost } = await import('@/lib/cloud-compute/device-access')

  return (await allowHost(device, true)) ? device : null
}

export async function revokeAgentDeviceCredential(
  userId: string,
  deviceId: string,
): Promise<boolean> {
  const result = await agentDevices().updateOne(
    { userId, deviceId, credentialHash: { $exists: true } },
    { $unset: { credentialHash: '' }, $set: { updatedAt: new Date() } },
  )

  return result.modifiedCount > 0
}

export async function getAgentDevice(
  userId: string,
  deviceId: string,
): Promise<AgentDevice | null> {
  return agentDevices().findOne({ userId, deviceId })
}

export async function listAgentDevicesForUser(userId: string): Promise<AgentDevice[]> {
  return agentDevices().find({ userId }).toArray()
}

export async function setAgentDeviceBoxSandbox(
  userId: string,
  deviceId: string,
  sandboxId: string,
): Promise<boolean> {
  const result = await agentDevices().updateOne(
    { userId, deviceId, box: { $exists: true } },
    { $set: { 'box.sandboxId': sandboxId, updatedAt: new Date() } },
  )

  return result.matchedCount > 0
}

/** vCPUs of the team's Boxes still being ordered: rows without their machine yet. */
export async function teamOrderingVcpus(teamId: string): Promise<number> {
  const rows = await agentDevices()
    .find(
      {
        'box.teamId': teamId,
        'box.provider': { $ne: 'k8s' },
        'box.sandboxId': { $exists: false },
      },
      { projection: { 'box.vcpus': 1 } },
    )
    .toArray()

  return rows.reduce((sum, row) => sum + (row.box?.vcpus ?? 0), 0)
}

export async function deleteAgentDevice(userId: string, deviceId: string): Promise<boolean> {
  const result = await agentDevices().deleteOne({ userId, deviceId })

  return result.deletedCount > 0
}

/** Never infer a legacy Box's team from its owner. */
export async function listTeamBoxes(teamId: string): Promise<AgentDevice[]> {
  return agentDevices()
    .find({ 'box.teamId': teamId, 'box.provider': { $ne: 'k8s' } })
    .toArray()
}

/** People's computers with a grant in this team; a Box is listed with the team's Boxes. */
export async function listDevicesGrantedInTeam(teamId: string): Promise<AgentDevice[]> {
  return agentDevices()
    .find({ 'access.teamId': teamId, box: { $exists: false } })
    .toArray()
}

/** A person's computer granted in this team by its id; ids are unique only per owner. */
export async function findGrantedDevices(teamId: string, deviceId: string): Promise<AgentDevice[]> {
  return agentDevices()
    .find({ deviceId, 'access.teamId': teamId, box: { $exists: false } })
    .toArray()
}

export { agentDevices, setupAgentDeviceIndexes } from './device-record'
export type {
  AgentDeviceBox,
  DeviceGrant,
  AgentDevice,
  AgentDeviceRegistration,
} from './device-record'
