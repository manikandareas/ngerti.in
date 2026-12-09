import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { logEvent } from '@/lib/observability'

import { agentProviderConnections } from './store'

/**
 * Subscriptions are signed in on the member's own computer (plan C3), so the
 * subscription ProviderConnections of the retired sandbox path are archived, and
 * conversations bound to one are unbound; a conversation keeps its computer pin.
 * A Routine never holds its own connection: it runs on its target conversation's
 * (its Bot's), so every Routine binding is dropped. Idempotent.
 */
export async function retireSubscriptionConnections(): Promise<void> {
  const routines = await agentTriggers().updateMany(
    { providerConnectionId: { $exists: true } },
    { $unset: { providerConnectionId: '' } },
  )

  if (routines.modifiedCount) {
    logEvent('info', 'backend.migration.routine_provider_bindings_dropped', {
      routines: routines.modifiedCount,
    })
  }

  // Records written before connections became API-key only; the type no longer names them.
  const subscription = { billingMode: 'subscription' as string } as Record<string, unknown>
  const ids: string[] = await agentProviderConnections().distinct('connectionId', subscription)

  if (ids.length === 0) return
  const now = new Date()
  const archived = await agentProviderConnections().updateMany(
    { ...subscription, archivedAt: null },
    { $set: { status: 'revoked', archivedAt: now, updatedAt: now } },
  )
  const conversations = await agentConversations().updateMany(
    { providerConnectionId: { $in: ids } },
    { $unset: { providerConnectionId: '' } },
  )

  if (archived.modifiedCount || conversations.modifiedCount) {
    logEvent('info', 'backend.migration.subscription_connections_retired', {
      connections: archived.modifiedCount,
      conversations: conversations.modifiedCount,
    })
  }
}
