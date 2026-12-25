import { agentDevices } from '@/lib/agent/devices/device-record'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { authorize, sameSeat } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { managedCatalog } from '@/lib/managed-ai/catalog'

import { hasDemand } from './handoff'

import type { AgentDevice } from '@/lib/agent/devices/device-record'
import type { Transaction } from '@/lib/billing/storage'

async function liveMachine(tx: Transaction, device: AgentDevice) {
  const { userId, deviceId, box } = device

  if (!box?.managed || box.createdBy !== userId || device.sharedHome) return
  const { allocationId, generation } = box.managed

  return cloudStore().allocations.findOne(
    {
      _id: allocationId,
      generation,
      teamId: box.teamId,
      userId,
      deviceId,
      live: true,
      desired: 'running',
      hardStop: { $gt: tx.now },
      quarantinedAt: { $exists: false },
      cleanupAfter: { $exists: false },
    },
    { session: tx.session },
  )
}

export async function authorizedHost(tx: Transaction, device: AgentDevice, joining: boolean) {
  const machine = await liveMachine(tx, device)

  if (!machine) return false
  try {
    const { seat, period, noticeRevision } = await authorize(
      tx,
      machine,
      machine.revision,
      machine.modelPayer,
    )

    if (
      !sameSeat(machine, seat) ||
      period._id !== machine.periodId ||
      machine.version !== managedCatalog(seat)?.version
    )
      return false
    if (machine.modelPayer === 'cloud' && machine.noticeRevision !== noticeRevision) return false
    if (machine.state === 'provisioning')
      return joining && machine.deadline > tx.now && (await hasDemand(tx, machine))

    return machine.state === 'ready' || machine.state === 'running'
  } catch (error) {
    if (error instanceof AppError) return false
    throw error
  }
}

export function allowHost(device: AgentDevice, joining = false) {
  return cloudTransaction((tx) => authorizedHost(tx, device, joining))
}

export async function claimHost(
  userId: string,
  deviceId: string,
  generation: number,
  platform: string,
  credentialHash: string,
) {
  if (!/^linux/i.test(platform)) return false

  return cloudTransaction(async (tx) => {
    const { session, now } = tx
    const where = {
      userId,
      deviceId,
      'box.managed.generation': generation,
      credentialHash: { $exists: false },
    }
    const device = await agentDevices().findOne(where, { session })

    if (!device?.box?.managed || !(await authorizedHost(tx, device, true))) return false
    const result = await cloudStore().allocations.updateOne(
      {
        _id: device.box.managed.allocationId,
        deviceId,
        generation,
        state: 'provisioning',
        desired: 'running',
        deadline: { $gt: now },
        joinedAtProvider: { $exists: false },
      },
      { $set: { joinedAtProvider: now } },
      { session },
    )

    if (!result.modifiedCount) return false
    await agentDevices().updateOne(
      where,
      { $set: { credentialHash, credentialIssuedAt: now, platform, updatedAt: now } },
      { session },
    )

    return true
  })
}
