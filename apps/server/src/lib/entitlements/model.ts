import { randomUUID } from 'node:crypto'

import { agentProviderConnections } from '@/lib/agent/providers/store'

import { stale } from './scope'

import type { Allocation, Member } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

// Only metadata may reach an authorization record. Fence the same document
// that revocation and credential replacement update.
export async function personalConnection(tx: Transaction, owner: Member, connectionId?: string) {
  if (!connectionId) throw stale()
  const connection = await agentProviderConnections().findOneAndUpdate(
    {
      connectionId,
      teamId: owner.teamId,
      ownerId: owner.userId,
      status: 'ready',
      scope: 'personal',
      archivedAt: null,
      billingMode: 'api_key',
      encryptedSecret: { $exists: true },
    },
    { $set: { cloudFence: randomUUID() } },
    {
      session: tx.session,
      projection: { provider: 1, updatedAt: 1 },
    },
  )

  if (!connection) throw stale()

  return { id: connectionId, model: connection.provider, version: connection.updatedAt.getTime() }
}

export async function verifyConnection(tx: Transaction, machine: Allocation) {
  if (machine.modelPayer !== 'customer') return
  const current = await personalConnection(tx, machine, machine.connection?.id)

  if (current.version !== machine.connection?.version || current.model !== machine.connection.model)
    throw stale()
}
