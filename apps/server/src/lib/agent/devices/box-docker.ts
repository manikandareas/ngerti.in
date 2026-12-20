// A member's cloud computer: a container on this deployment's own Docker host that runs the
// same agent host as a Mac, joined as the member's device with a one-time token. Its home
// (sign-ins, workspace, the host's saved credential) is one named volume, so the container
// can be stopped when idle, recreated on a new image, and started again by any turn that
// needs it. The box-instabox entry points route a `docker` Box here.

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { config } from '@/config'
import { createDockerProxyClient } from '@/lib/agent/sandboxes/docker-client'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { boxBackendUrl } from './box-instabox-client'
import { createBox } from './box-instabox-create'
import { deleteDeviceJoinTokens, issueDeviceJoinToken } from './join-tokens'
import { waitForPresence } from './presence'
import { agentDevices, insertBoxAgentDevice } from './store'

import type { BoxState } from './box-instabox-state'
import type { AgentDevice } from './store'
import type { DockerProxyClient } from '@/lib/agent/sandboxes/docker-client'

export const CLOUD_COMPUTER_LABEL = 'ngertiin.kind=cloud-computer'
/** A fresh container joins within this; a token left unused expires with it. */
const JOIN_TOKEN_TTL_SEC = 60 * 60
const JOIN_TIMEOUT_MS = 3 * 60_000

type DockerBox = AgentDevice & { box: NonNullable<AgentDevice['box']> & { sandboxId: string } }

function hostOf(url: string | undefined): string | undefined {
  try {
    return url ? new URL(url).hostname : undefined
  } catch {
    return undefined
  }
}

function apiUrl(): string | undefined {
  return config.cloudComputer.apiUrl ?? boxBackendUrl()
}

export function dockerBoxesAvailable(): boolean {
  return Boolean(config.userSandbox.dockerProxyUrl && config.cloudComputer.image && apiUrl())
}

function docker(): DockerProxyClient {
  const url = config.userSandbox.dockerProxyUrl

  if (!url || !config.cloudComputer.image)
    throw new AppError(503, 'box_unavailable', 'Cloud computers are off on this deployment')

  return createDockerProxyClient(url)
}

const volumeOf = (containerName: string) => `${containerName}-home`

function labels(device: DockerBox): Record<string, string> {
  return {
    'ngertiin.managed': 'true',
    'ngertiin.kind': 'cloud-computer',
    'ngertiin.team_id': device.box.teamId,
    'ngertiin.user_id': device.userId,
    'ngertiin.device_id': device.deviceId,
  }
}

/** Free memory as the kernel estimates it; undefined where /proc/meminfo is not Linux's. */
export function availableMemoryMb(meminfo?: string): number | undefined {
  let text = meminfo

  try {
    text ??= readFileSync('/proc/meminfo', 'utf8')
  } catch {
    return undefined
  }
  const kb = /^MemAvailable:\s+(\d+) kB$/mu.exec(text)?.[1]

  return kb ? Number(kb) / 1024 : undefined
}

/**
 * Refuses to start one more cloud computer when the instance already runs its limit, or the
 * host has less free memory than half a computer's limit. `except` is the one being started.
 */
export async function assertDockerCapacity(
  client: DockerProxyClient = docker(),
  except?: string,
  memoryMb = availableMemoryMb(),
): Promise<void> {
  const running = (await client.listContainers(CLOUD_COMPUTER_LABEL)).filter(
    (c) => c.running && c.labels['ngertiin.device_id'] !== except,
  ).length
  const max = config.cloudComputer.maxRunning

  if (running >= max)
    throw new AppError(
      503,
      'cloud_computer_capacity',
      `This server already runs ${String(running)} cloud computers, its limit. Try again once one goes idle, or ask an administrator to raise NGERTIIN_CLOUD_COMPUTER_MAX_RUNNING.`,
    )
  if (memoryMb !== undefined && memoryMb < config.userSandbox.memoryMb / 2)
    throw new AppError(
      503,
      'cloud_computer_capacity',
      `This server is low on memory (${String(Math.round(memoryMb))} MB free). Try again in a few minutes, or ask an administrator to add memory.`,
    )
}

function requireDockerBox(device: AgentDevice | null): DockerBox {
  if (device?.box?.provider !== 'docker' || !device.box.sandboxId)
    throw new AppError(404, 'not_found', 'No such cloud computer')

  return device as DockerBox
}

/**
 * Starts the container, creating it when missing or built from another image than the
 * configured one (the volume, and with it the sign-ins, stays). A new container gets a
 * fresh join token; one that joined before keeps using the credential on its volume.
 */
async function ensureRunning(client: DockerProxyClient, device: DockerBox): Promise<void> {
  const image = config.cloudComputer.image!
  const name = device.box.sandboxId
  let found = await client.inspectContainer(name)

  if (found?.running) return
  await assertDockerCapacity(client, device.deviceId)
  if (found && found.image !== image) {
    await client.removeContainer(found.id, true)
    logEvent('info', 'agent.box.docker_image_upgraded', {
      device_id: device.deviceId,
      from: found.image ?? null,
    })
    found = null
  }
  const id =
    found?.id ??
    (await (async () => {
      const network = config.cloudComputer.network

      await client.ensureNetwork(network, { 'ngertiin.managed': 'true' })
      await client.ensureVolume(volumeOf(name), labels(device))
      const { token } = await issueDeviceJoinToken(device.userId, {
        label: device.label,
        deviceId: device.deviceId,
        expiresInSec: JOIN_TOKEN_TTL_SEC,
      })
      const hosts = [
        hostOf(config.agent.publicBackendUrl ?? config.auth.publicBaseUrl),
        hostOf(config.fileTransfer.s3.publicEndpoint),
      ].filter((host): host is string => Boolean(host) && host !== 'localhost')

      return (
        await client.createCloudComputer({
          containerName: name,
          volumeName: volumeOf(name),
          image,
          networkName: network,
          apiUrl: apiUrl()!,
          joinToken: token,
          hostGatewayNames: [...new Set(hosts)],
          labels: labels(device),
          quotas: {
            cpus: config.userSandbox.cpus,
            memoryMb: config.userSandbox.memoryMb,
            pidsLimit: config.userSandbox.pidsLimit,
          },
        })
      ).id
    })())

  await client.startContainer(id)
}

/**
 * Registers the computer and starts its container in the background: a first start may
 * pull the image, longer than any client waits. The row reads `creating` until the
 * container exists; if it cannot be made or never joins, the row and container go again.
 */
export async function createDockerBox(
  userId: string,
  teamId: string,
  label: string,
  shared?: { everyone: boolean; userIds: string[] },
): Promise<AgentDevice> {
  if (!dockerBoxesAvailable())
    throw new AppError(503, 'box_unavailable', 'Cloud computers are off on this deployment')
  const client = docker()

  await assertDockerCapacity(client)
  const deviceId = randomUUID()
  const created = await insertBoxAgentDevice(
    userId,
    {
      deviceId,
      label,
      platform: 'linux',
      allowLocalExec: true,
      box: {
        provider: 'docker',
        selfServe: true,
        provisioningAt: new Date(),
        teamId,
        createdBy: userId,
        sandboxId: `ngertiin-computer-${deviceId}`,
      },
    },
    shared,
  )

  void (async () => {
    await ensureRunning(client, created as DockerBox)
    if (!(await waitForPresence(userId, deviceId, JOIN_TIMEOUT_MS)))
      throw new Error('The cloud computer did not join within the time allowed')
    logEvent('info', 'agent.box.provisioned', { user_id: userId, device_id: deviceId })
  })().catch(async (error: unknown) => {
    logError('agent.box.provision_failed', error, { user_id: userId, device_id: deviceId })
    await cleanupUnclaimed(created, client).catch((cause: unknown) =>
      logError('agent.box.cleanup_failed', cause, { device_id: deviceId }),
    )
  })

  return created
}

// The atomic claim competes with credential issuance. A slow first heartbeat must never
// destroy a home that a host has already claimed. Keep the slot until cleanup succeeds.
async function cleanupUnclaimed(device: AgentDevice, client: DockerProxyClient) {
  const { userId, deviceId } = device
  const cleanupAt = new Date()
  const claimed = await agentDevices().findOneAndUpdate(
    { userId, deviceId, 'box.provider': 'docker', 'box.provisioningAt': { $exists: true },
      credentialHash: { $exists: false }, lastSeenAt: { $exists: false },
      $or: [{ 'box.cleanupAt': { $exists: false } }, { 'box.cleanupAt': { $lt: new Date(Date.now() - JOIN_TIMEOUT_MS) } }] },
    { $set: { 'box.cleanupAt': cleanupAt } },
  )
  if (!claimed) return
  await removeDocker(client, requireDockerBox(claimed))
  await agentDevices().deleteOne({ userId, deviceId, 'box.cleanupAt': cleanupAt })
}

/** A worker may exit after reservation, during startup or during cleanup. */
export async function reconcileDockerStarts(nowMs: number, client = docker()) {
  const stale = await agentDevices().find({
    'box.provider': 'docker', 'box.provisioningAt': { $lt: new Date(nowMs - 2 * JOIN_TIMEOUT_MS) },
    credentialHash: { $exists: false }, lastSeenAt: { $exists: false },
  }).limit(20).toArray()
  for (const device of stale) {
    try {
      await cleanupUnclaimed(device, client)
    } catch (error) {
      logError('agent.box.cleanup_failed', error, { device_id: device.deviceId })
    }
  }
}

/** A new Box: a member's cloud computer on this host when it can be, unless a team's instabox account is named. */
export const createTeamBox: typeof createBox = (userId, teamId, label, options) =>
  dockerBoxesAvailable() && !options?.accountId
    ? createDockerBox(userId, teamId, label, options?.shared)
    : createBox(userId, teamId, label, options)

async function removeDocker(client: DockerProxyClient, device: DockerBox): Promise<void> {
  await deleteDeviceJoinTokens(device.deviceId)
  await client.removeContainer(device.box.sandboxId, true)
  await client.removeVolume(volumeOf(device.box.sandboxId))
}

export async function resumeDockerBox(device: AgentDevice): Promise<void> {
  if (device.box?.cleanupAt || device.box?.provisioningAt)
    throw new AppError(409, 'cloud_computer_pending', 'Computer setup is still in progress.')
  await ensureRunning(docker(), requireDockerBox(device))
}

export async function pauseDockerBox(device: AgentDevice): Promise<void> {
  await docker().stopContainer(requireDockerBox(device).box.sandboxId, 20)
}

/** Removes the container and its volume: sign-ins and files go with the computer. */
export async function destroyDockerBox(device: AgentDevice): Promise<boolean> {
  try {
    await removeDocker(docker(), requireDockerBox(device))

    return true
  } catch (error) {
    logError('agent.box.docker_remove_failed', error, { device_id: device.deviceId })

    return false
  }
}

export async function dockerBoxState(device: AgentDevice, online: boolean): Promise<BoxState> {
  if (online) return 'running'
  try {
    const found = await docker().inspectContainer(requireDockerBox(device).box.sandboxId)

    // No container yet: being created, or stopped long enough ago to be recreated on start.
    if (!found) return device.lastSeenAt ? 'paused' : 'creating'
    if (!found.running) return 'paused'

    return device.lastSeenAt ? 'running' : 'connecting'
  } catch {
    return 'error'
  }
}
