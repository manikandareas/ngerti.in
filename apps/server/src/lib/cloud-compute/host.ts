import { randomUUID } from 'node:crypto'

import { revokeBoxStreams } from '@/lib/agent/devices/box-access'
import { agentDevices } from '@/lib/agent/devices/device-record'
import { deleteDeviceJoinTokens, issueDeviceJoinToken } from '@/lib/agent/devices/join-tokens'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { stale } from '@/lib/entitlements/scope'

import { hasDemand } from './handoff'
import { generationOf } from './progress'

import type { InstaBox } from './instabox'
import type { LocalRuntimePresence } from '@/lib/agent/devices/local-runtime/presence'
import type { Allocation } from '@/lib/billing/records'

export type Host = {
  start: (machine: Allocation, id: string) => Promise<void>
  ready: (machine: Allocation) => Promise<boolean>
  revoke: (machine: Allocation, remove?: boolean) => Promise<void>
}

async function register(machine: Allocation) {
  return cloudTransaction(async (tx) => {
    const { session, now } = tx
    const { userId, teamId, deviceId, generation } = machine
    const current = await cloudStore().allocations.findOneAndUpdate(
      {
        _id: machine._id,
        generation,
        state: 'provisioning',
        desired: 'running',
        deadline: { $gt: now },
        live: true,
      },
      { $set: { lastObservedAt: now } },
      { session },
    )

    if (!current || !(await hasDemand(tx, current))) throw stale()
    const devices = agentDevices()
    const previous = await devices.findOne({ userId, deviceId }, { session })
    const managed = generationOf(machine)

    if (previous) {
      if (
        previous.box?.managed?.allocationId !== machine._id ||
        previous.box.teamId !== teamId ||
        previous.box.createdBy !== userId ||
        previous.box.managed.generation >= generation ||
        previous.sharedHome
      )
        throw stale()
      await devices.updateOne(
        { userId, deviceId },
        {
          $set: { 'box.managed': managed, updatedAt: now },
          $unset: { credentialHash: '', credentialIssuedAt: '', lastSeenAt: '', agents: '' },
        },
        { session },
      )
    } else {
      await devices.insertOne(
        {
          userId,
          deviceId,
          computerId: randomUUID(),
          label: 'Private Computer',
          allowLocalExec: false,
          platform: 'linux',
          autoInstall: false,
          box: { managed, teamId, createdBy: userId, provider: 'instabox' },
          createdAt: now,
          updatedAt: now,
        },
        { session },
      )
    }
  })
}

function supportsWork(presence: LocalRuntimePresence) {
  const capabilities = presence.status?.capabilities ?? presence.capabilities ?? []

  return capabilities.includes('harness') && capabilities.includes('files')
}

export function piReady(presence: LocalRuntimePresence | null, version: string) {
  const status = presence?.status
  const pi = status?.agents.pi

  if (!status || !pi || status.mode === 'bridge' || status.harnessHost === false) return false

  return (
    status.cliVersion === version &&
    pi.cli.installed &&
    pi.version === 'pi 1.8.0' &&
    !pi.cli.apiKey &&
    !pi.cli.customProvider &&
    pi.cli.loggedIn !== true &&
    supportsWork(presence) &&
    status.autoInstall === false
  )
}

// The immutable image supplies this launcher. It joins via process environment
// and replaces the previous host on resume, without installing anything.
const LAUNCH = 'exec /opt/ngertiin/bin/activate-computer'

export function machineHost(
  api: Pick<InstaBox, 'exec'>,
  backend: string,
  runtimeVersion: string,
): Host {
  return {
    async start(machine, id) {
      const { userId, deviceId, generation } = machine

      await register(machine)
      await deleteDeviceJoinTokens(deviceId)
      const expiresInSec = Math.min(
        600,
        Math.floor((machine.deadline.getTime() - Date.now()) / 1000),
      )

      if (expiresInSec < 1) throw stale()
      const { token } = await issueDeviceJoinToken(userId, { deviceId, generation, expiresInSec })
      const result = await api.exec(id, digest(machine.supplierKey, 'join'), LAUNCH, {
        NGERTIIN_JOIN_TOKEN: token,
        NGERTIIN_API_URL: backend,
        NGERTIIN_RUNTIME_VERSION: runtimeVersion,
      })

      if (result.exitCode !== 0 || result.timedOut) throw stale()
    },
    async ready(machine) {
      const { userId, deviceId, generation, joinedAtProvider } = machine

      if (!joinedAtProvider) return false
      const current = await agentDevices().findOne({
        userId,
        deviceId,
        'box.managed.generation': generation,
        'box.managed.allocationId': machine._id,
        credentialHash: { $exists: true },
        credentialIssuedAt: joinedAtProvider,
      })

      if (!current) return false
      const presence = await runtimePresenceStore().get(userId, deviceId)

      return Boolean(
        presence &&
        presence.seenAt >= joinedAtProvider.getTime() &&
        piReady(presence, runtimeVersion),
      )
    },
    async revoke(machine, remove = false) {
      const { userId, deviceId } = machine
      const scope = {
        userId,
        deviceId,
        'box.managed.allocationId': machine._id,
        'box.managed.generation': { $lte: machine.generation },
      }
      const devices = agentDevices()
      const device = await devices.findOneAndUpdate(scope, {
        $unset: { credentialHash: '', credentialIssuedAt: '' },
      })

      if (!device) return
      await deleteDeviceJoinTokens(deviceId)
      await revokeBoxStreams([device], [userId], machine.teamId)
      if (remove) await devices.deleteOne(scope)
    },
  }
}
