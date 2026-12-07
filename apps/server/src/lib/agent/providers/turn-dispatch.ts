import { defaultProviderAccessDeps, requireProviderAccess } from './access'
import { mintLlmProxyToken } from './llm-proxy-token'
import { acquireProviderSlotTurn } from './slot-concurrency'

import type { ProviderAccessDeps } from './access'
import type { ProviderConnection } from './types'

export type PreparedProviderTurn = {
  connection: ProviderConnection
  /** Adapter-scoped environment variables (never includes raw API keys). */
  adapterEnv: Record<string, string>
  /** Release the concurrency slot once the turn finishes or aborts. */
  release: () => void
}

/**
 * Admits a turn against a bound ProviderConnection:
 * - Rechecks org membership and active ProviderGrant via `requireProviderAccess`
 *   (revoked connections immediately fail with `provider_access_revoked`).
 * - Enforces concurrency and rate-limit guards without silent fallback.
 * - For Subscription connections, supplies `NGERTIIN_PROVIDER_CONNECTION_ID` so
 *   the VPS runtime isolates the adapter to `/var/lib/ngertiin/providers/<id>/home`.
 * - For API-Key connections, mints a short-lived per-run JWT and points the
 *   adapter at `/internal/llm-proxy/:provider` — raw API keys never enter runtime env.
 */
export async function prepareProviderTurnDispatch(args: {
  actorId: string
  teamId: string
  connectionId: string
  runId: string
  backendBaseUrl: string
  accessDeps?: ProviderAccessDeps
  maxConcurrentTurns?: number
}): Promise<PreparedProviderTurn> {
  const { connection } = await requireProviderAccess(
    args.actorId,
    args.teamId,
    args.connectionId,
    'use',
    args.accessDeps ?? defaultProviderAccessDeps,
  )

  const lease = acquireProviderSlotTurn(connection, {
    runId: args.runId,
    ...(args.maxConcurrentTurns ? { maxConcurrentTurns: args.maxConcurrentTurns } : {}),
  })

  try {
    if (connection.billingMode === 'api_key') {
      const proxyToken = await mintLlmProxyToken({
        runId: args.runId,
        teamId: args.teamId,
        actorId: args.actorId,
        connectionId: connection.connectionId,
        allowedModels: connection.limits?.allowedModels,
      })
      const base = args.backendBaseUrl.replace(/\/+$/u, '')

      return {
        connection,
        adapterEnv: {
          NGERTIIN_PROVIDER_CONNECTION_ID: connection.connectionId,
          NGERTIIN_LLM_PROXY_URL: `${base}/internal/llm-proxy/${connection.provider}`,
          NGERTIIN_LLM_PROXY_TOKEN: proxyToken,
        },
        release: lease.release,
      }
    }

    return {
      connection,
      adapterEnv: {
        NGERTIIN_PROVIDER_CONNECTION_ID: connection.connectionId,
      },
      release: lease.release,
    }
  } catch (error) {
    lease.release()
    throw error
  }
}
