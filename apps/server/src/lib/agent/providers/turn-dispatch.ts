import { AppError } from '@/lib/errors'

import { defaultProviderAccessDeps, requireBoundProviderAccess } from './access'
import { mintLlmProxyToken } from './llm-proxy-token'
import { acquireProviderTurnLease } from './turn-lease'
import { stripTrailingSlashes } from '@/lib/agent/text-scan'

import type { ProviderAccessDeps } from './access'
import type { ProviderConnection } from './types'

export type PreparedProviderTurn = {
  connection: ProviderConnection
  /** Adapter-scoped environment variables (never includes raw API keys). */
  adapterEnv: Record<string, string>
  /** Release the turn lease once the turn finishes or aborts. */
  release: () => void
}

function assertOwnerUsesPersonalConnection(connection: ProviderConnection, actorId: string) {
  if (connection.scope === 'personal' && actorId !== connection.ownerId) {
    throw new AppError(
      403,
      'provider_access_denied',
      'Personal provider connections can only be used by their owner',
    )
  }
}

// API-key connections run only on Pi (C4), which takes a per-session models.json; every
// other agent signs in with a member's own subscription on their own computer.
const PI_PROXY_PROVIDERS = new Set<ProviderConnection['provider']>([
  'anthropic-api',
  'openai-api',
  'custom-openai',
])

export function assertHarnessCanUseConnection(
  connection: ProviderConnection,
  harness: string | undefined,
) {
  if (harness === 'pi' && PI_PROXY_PROVIDERS.has(connection.provider)) return
  throw new AppError(
    409,
    'provider_harness_unsupported',
    `${connection.label} cannot be used with this agent. Choose ${connection.label} in the agent picker instead.`,
    { connectionId: connection.connectionId, provider: connection.provider, harness },
  )
}

/**
 * Admits a turn against a bound API-key ProviderConnection:
 * - Rechecks org membership and active ProviderGrant via `requireProviderAccess`
 *   (revoked connections immediately fail with `provider_access_revoked`).
 * - Holds a turn lease without silent fallback to another provider.
 * - Mints a short-lived per-run JWT and points the adapter at
 *   `/internal/llm-proxy/:provider`; raw API keys never enter runtime env.
 */
export async function prepareProviderTurnDispatch(args: {
  actorId: string
  teamId: string
  connectionId: string
  runId: string
  backendBaseUrl: string
  /** The runtime's agent; only `pi` takes an API-key connection. */
  harness?: string
  accessDeps?: ProviderAccessDeps
  maxConcurrentTurns?: number
}): Promise<PreparedProviderTurn> {
  // Every caller passes the conversation's (or Routine's) binding.
  const { connection } = await requireBoundProviderAccess(
    args.actorId,
    args.teamId,
    args.connectionId,
    args.accessDeps ?? defaultProviderAccessDeps,
  )

  assertOwnerUsesPersonalConnection(connection, args.actorId)
  assertHarnessCanUseConnection(connection, args.harness)
  // Pi lists a custom endpoint's models only from what it is told.
  const models = connection.limits?.allowedModels ?? []
  if (connection.provider === 'custom-openai' && models.length === 0)
    throw new AppError(
      409,
      'provider_models_required',
      `Add the model IDs ${connection.label} serves (Allowed models) to run it.`,
      { connectionId: connection.connectionId },
    )

  const lease = acquireProviderTurnLease(connection, {
    runId: args.runId,
    ...(args.maxConcurrentTurns ? { maxConcurrentTurns: args.maxConcurrentTurns } : {}),
  })

  try {
    const proxyToken = await mintLlmProxyToken({
      runId: args.runId,
      teamId: args.teamId,
      actorId: args.actorId,
      connectionId: connection.connectionId,
      allowedModels: connection.limits?.allowedModels,
      // shortcut: adapters read the token from spawn env, so it must outlive the turn; upgrade to a per-call helper reading OPENAB_CREDENTIALS_DIR when turns exceed 1h.
      ttlSec: 60 * 60,
    })
    const base = stripTrailingSlashes(args.backendBaseUrl)

    return {
      connection,
      adapterEnv: {
        NGERTIIN_LLM_PROXY_URL: `${base}/internal/llm-proxy/${connection.provider}`,
        NGERTIIN_LLM_PROXY_TOKEN: proxyToken,
        ...(models.length ? { NGERTIIN_LLM_PROXY_MODELS: models.join(',') } : {}),
      },
      release: lease.release,
    }
  } catch (error) {
    lease.release()
    throw error
  }
}
