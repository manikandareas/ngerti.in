import { assertRegistryInvariants } from '@/lib/agent/memory-slots'
import { cancelOpenAgentPlans } from '@/lib/agent/plans'
import { retireSubscriptionConnections } from '@/lib/agent/providers'
import { retireSingleOwnerRuntimes } from '@/lib/instance/org-runtime'
import { setupTraceIndexes } from '@/lib/agent/trace-store/store'
import { prepareCloudStorage } from '@/lib/billing/storage'
import { connectDb } from '@/lib/db'
import { backfillPersonalTokenExpiry } from '@/lib/identity/cli-tokens'
import { initInternalTokens } from '@/lib/internal-token'
import { setupMcpOAuthIndexes } from '@/lib/oauth/store'
import { logError, logEvent } from '@/lib/observability'
import { setupIndexes, tolerateIndexConflict } from '@/models/indexes'

export async function prepareBackendStorage() {
  await Promise.all([connectDb(), initInternalTokens()])
  await setupTraceIndexes().catch((error: unknown) => {
    logError('agent.trace.indexes_failed', error)
  })
  logEvent('info', 'backend.mongodb.connected')
  // Memory provider registry boot gate: a malformed provider bundle or a
  // MEMORY_PROVIDER default naming an unregistered/external provider fails the
  // deploy here, never a turn (SPI spec §a; A1 external-as-default rejection).
  assertRegistryInvariants()
  // Build indexes before listening. setupIndexes() runs its groups in parallel
  // (Promise.all), so the old serial ~24s cost is gone — but this deliberately
  // stays on the startup path: several groups carry UNIQUE indexes (identity,
  // email-otp, invitations, slack/lark, …), and serving requests before
  // those constraints exist would let duplicate/invalid records slip in on a fresh
  // deploy. Index-spec conflicts (Mongo 85/86) are tolerated per group — see
  // tolerateIndexConflict. Everything else still fails the boot.
  await setupIndexes()
  await prepareCloudStorage()
  await tolerateIndexConflict(setupMcpOAuthIndexes, 'mcp-oauth')
  logEvent('info', 'backend.mongodb.indexes_ready')

  // Plans were replaced by approval decisions (#2316): an agent Plan still open
  // would wait forever. Idempotent — a no-op once none remain.
  const cancelledPlans = await cancelOpenAgentPlans()

  if (cancelledPlans > 0) {
    logEvent('info', 'backend.migration.agent_plans_cancelled', { plans: cancelledPlans })
  }

  await backfillPersonalTokenExpiry()

  // Subscriptions moved to the member's computer (plan C3): the old connections are
  // archived and their conversations unbound. Idempotent.
  await retireSubscriptionConnections()
  await retireSingleOwnerRuntimes()
}
