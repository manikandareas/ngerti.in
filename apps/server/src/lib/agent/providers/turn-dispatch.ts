import { AppError } from '@/lib/errors'

import { defaultProviderAccessDeps, requireProviderAccess } from './access'
import { mintLlmProxyToken } from './llm-proxy-token'
import { acquireProviderTurnLease } from './turn-lease'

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

// ACP harnesses that can reach each API-key proxy provider. Codex, OpenCode and Pi
// read their auth from spawn-time config the backend cannot set per session yet.
const PROXY_HARNESSES: Partial<Record<ProviderConnection['provider'], readonly string[]>> = {
  'anthropic-api': ['claude-code'],
}
const ACP_HARNESSES = new Set(['claude-code', 'codex', 'opencode', 'pi'])

function assertHarnessCanUseConnection(connection: ProviderConnection, harness: string | undefined) {
  if (!harness || !ACP_HARNESSES.has(harness)) return
  if (PROXY_HARNESSES[connection.provider]?.includes(harness)) return
  throw new AppError(
    409,
    'provider_harness_unsupported',
    `${connection.label} cannot run on this agent yet. Choose a Claude Code agent or another provider.`,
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
  /** The runtime's agent (e.g. `claude-code`), checked against API-key proxy support. */
  harness?: string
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

  assertOwnerUsesPersonalConnection(connection, args.actorId)
  assertHarnessCanUseConnection(connection, args.harness)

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
    const base = args.backendBaseUrl.replace(/\/+$/u, '')

    return {
      connection,
      adapterEnv: {
        NGERTIIN_LLM_PROXY_URL: `${base}/internal/llm-proxy/${connection.provider}`,
        NGERTIIN_LLM_PROXY_TOKEN: proxyToken,
      },
      release: lease.release,
    }
  } catch (error) {
    lease.release()
    throw error
  }
}
