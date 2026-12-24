import { config } from '@/config'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { activePeriod, currentMember, sameSeat } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'

import { managedCatalog, managedRuntime } from './catalog'

import type { ProviderConnection } from '@/lib/agent/providers/types'

// Public lookups expose a payer, never an editable provider or a supplier key.
// The dispatch transaction checks all funding and authorization again.
export async function managedSource(
  userId: string,
  teamId: string,
): Promise<ProviderConnection | undefined> {
  if (!config.cloud.managedAI || !config.cloud.aiProvider) return

  return cloudTransaction(async (tx) => {
    const { seat, legacy, consent } = await currentMember(tx, { userId, teamId })
    const catalog = managedCatalog(seat)

    if (!catalog || legacy) return
    const opts = { session: tx.session }
    const { accounts, allocations } = cloudStore()
    const account = await accounts.findOne({ _id: teamId, authority: 'cloud' }, opts)

    if (!account || !sameSeat(account.seat, seat)) return
    const period = await activePeriod(tx, seat)

    if (!period) return
    const machine = await allocations.findOne(
      {
        ...seat,
        revision: account.revision,
        live: true,
        periodId: period._id,
        modelPayer: 'cloud',
        state: { $in: ['ready', 'running'] },
        desired: 'running',
        quarantinedAt: { $exists: false },
        hardStop: { $gt: tx.now },
      },
      opts,
    )

    if (!machine) return

    return {
      connectionId: catalog.connectionId,
      ownerId: userId,
      teamId,
      managed: {
        runtimeId: managedRuntime(machine),
        allocationId: machine._id,
        generation: machine.generation,
        revision: account.revision,
        accepted: consent,
        version: catalog.version,
      },
      scope: 'personal',
      provider: 'custom-openai',
      billingMode: 'api_key',
      backing: 'control_plane_proxy',
      status: config.cloud.stopped || account.suspended || period.frozen ? 'disabled' : 'ready',
      label: 'Ngertiin AI',
      limits: { allowedModels: [catalog.model] },
      createdAt: period.start,
      updatedAt: period.start,
    }
  })
}

export function checkManagedPlacement(connection: ProviderConnection, runtimeId?: string) {
  if (!connection.managed || connection.managed.runtimeId !== runtimeId)
    throw new AppError(409, 'private_computer_required', 'Choose your assigned private Computer.')
  if (!connection.managed.accepted)
    throw new AppError(403, 'ai_consent_required', 'Review the current AI notice.')
}
