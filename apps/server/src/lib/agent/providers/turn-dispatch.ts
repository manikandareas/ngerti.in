import { stripTrailingSlashes } from '@/lib/agent/text-scan'
import { AppError } from '@/lib/errors'
import { startManagedTurn } from '@/lib/managed-ai/turn'

import { defaultProviderAccessDeps, requireBoundProviderAccess } from './access'
import { providerIdentity } from './identity'
import { mintLlmProxyToken } from './llm-proxy-token'
import { supportedPiModels } from './pi-models'
import { acquireProviderTurnLease, requireReadyConnection } from './turn-lease'
import { usesApiKeyBilling } from './types'

import type { ProviderAccessDeps } from './access'
import type { ProviderConnection } from './types'
import type { ManagedTurnContext } from '@/lib/managed-ai/turn'

export type PreparedProviderTurn = {
  connection: ProviderConnection
  /** Adapter-scoped environment variables (never includes raw API keys). */
  adapterEnv: Record<string, string>
  /** Release the turn lease once the turn finishes or aborts. */
  release: (completed?: boolean) => void | Promise<void>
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

// Pi uses a per-session models.json. A Meta key belongs only to the native MSP adapter.
const PI_PROXY_PROVIDERS = new Set<ProviderConnection['provider']>([
  'anthropic-api',
  'openai-api',
  'custom-openai',
])

export function assertHarnessCanUseConnection(
  connection: ProviderConnection,
  harness: string | undefined,
) {
  if (
    (harness === 'pi' && PI_PROXY_PROVIDERS.has(connection.provider)) ||
    (harness === 'muse-code' &&
      connection.provider === 'muse-code' &&
      usesApiKeyBilling(connection.billingMode))
  ) {
    requireReadyConnection(connection)

    return
  }
  throw new AppError(
    409,
    'provider_harness_unsupported',
    `${connection.label} cannot be used with this agent. Choose ${connection.label} in the agent picker instead.`,
    { connectionId: connection.connectionId, provider: connection.provider, harness },
  )
}

export function requireHarnessConnection(harness: string | undefined, connectionId?: string) {
  if (harness === 'muse-code' && !connectionId?.trim())
    throw new AppError(
      409,
      'provider_connection_required',
      'Choose a Muse Code API key before starting this task.',
    )
}

function dispatchModels(connection: ProviderConnection, proxyModels?: string[]) {
  // Pi lists a custom endpoint's models only from what it is told.
  const allowed = connection.limits?.allowedModels
  const models =
    proxyModels && allowed?.length && connection.provider !== 'muse-code'
      ? supportedPiModels(connection.provider, allowed, proxyModels)
      : (allowed ?? [])

  if (allowed?.length && !models.length)
    throw new AppError(409, 'model_unavailable', 'No allowed model is available on this computer.')

  if (connection.provider === 'custom-openai' && models.length === 0)
    throw new AppError(
      409,
      'provider_models_required',
      `Add the model IDs ${connection.label} serves (Allowed models) to run it.`,
      { connectionId: connection.connectionId },
    )

  return models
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
  participants?: string[]
  proxyModels?: string[]
  teamId: string
  connectionId: string
  runId: string
  backendBaseUrl: string
  managedTurn?: ManagedTurnContext
  /** The resolved runtime, independently checked against the selected connection. */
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

  const participants = [...new Set(args.participants)].filter((id) => id !== args.actorId)

  await Promise.all(
    participants.map((id) =>
      requireBoundProviderAccess(
        id,
        args.teamId,
        args.connectionId,
        args.accessDeps ?? defaultProviderAccessDeps,
      ),
    ),
  )
  assertOwnerUsesPersonalConnection(connection, args.actorId)
  assertHarnessCanUseConnection(connection, args.harness)
  if (connection.managed)
    return startManagedTurn(connection, args.runId, args.backendBaseUrl, args.managedTurn)
  const models = dispatchModels(connection, args.proxyModels)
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
      identity: providerIdentity(connection),
      participants,
      allowedModels: connection.limits?.allowedModels,
      // OpenAB refreshes the credential file before each turn.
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
