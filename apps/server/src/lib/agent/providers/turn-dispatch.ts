import {
  isLocalRuntimeId,
  orgSlotSandboxKey,
  parseUserSandboxRuntimeId,
  userSandboxRuntimeId,
} from '@/lib/agent/devices/local-runtime/address'
import { touchUserSandboxActivity } from '@/lib/agent/sandboxes'
import { AppError } from '@/lib/errors'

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

const SANDBOX_SUBSCRIPTION_PROVIDERS = new Set(['codex', 'claude-code', 'opencode', 'pi'])

/**
 * The sandbox that holds a subscription's credentials: the owner's own sandbox for a
 * personal subscription, a dedicated container for an org-shared one. Undefined otherwise.
 */
export function providerSandboxKey(
  connection: Pick<ProviderConnection, 'backing' | 'billingMode' | 'ownerId' | 'connectionId'>,
): string | undefined {
  if (connection.billingMode !== 'subscription') return undefined
  if (connection.backing === 'vps_user_sandbox') return connection.ownerId
  if (connection.backing === 'vps_org_slot') return orgSlotSandboxKey(connection.connectionId)

  return undefined
}

/** The runtime a subscription connection must run on, whatever agent the composer had picked. */
export function providerConnectionRuntimeId(
  teamId: string,
  connection: Pick<
    ProviderConnection,
    'backing' | 'billingMode' | 'ownerId' | 'connectionId' | 'provider'
  >,
): string | undefined {
  const key = providerSandboxKey(connection)

  return key && SANDBOX_SUBSCRIPTION_PROVIDERS.has(connection.provider)
    ? userSandboxRuntimeId(teamId, key, connection.provider)
    : undefined
}

function assertProviderTargetIsolation(
  connection: ProviderConnection,
  actorId: string,
  teamId: string,
  targetRuntimeId: string | undefined,
): void {
  if (connection.scope === 'personal' && actorId !== connection.ownerId) {
    throw new AppError(
      403,
      'provider_access_denied',
      'Personal provider connections can only be used by their owner',
    )
  }
  if (!targetRuntimeId) return
  const sandboxTarget = parseUserSandboxRuntimeId(targetRuntimeId)
  const localTarget = isLocalRuntimeId(targetRuntimeId)

  if (connection.backing === 'vps_org_slot' && connection.billingMode === 'subscription') {
    if (
      !sandboxTarget ||
      sandboxTarget.userId !== orgSlotSandboxKey(connection.connectionId) ||
      sandboxTarget.teamId !== teamId
    ) {
      throw new AppError(
        403,
        'provider_slot_isolation_required',
        'An org subscription runs only in its own isolated container, never on the shared Org VPS Runtime.',
      )
    }
  }
  if (connection.backing === 'vps_user_sandbox') {
    if (!sandboxTarget || sandboxTarget.userId !== connection.ownerId || sandboxTarget.teamId !== teamId) {
      throw new AppError(
        403,
        'provider_sandbox_isolation_required',
        'Personal VPS subscription connections must run inside your own isolated VPS sandbox and never on the shared Org VPS Runtime.',
      )
    }
  }
  if (connection.backing === 'local_device' && !localTarget) {
    throw new AppError(
      403,
      'provider_local_device_required',
      'Zero-trust local providers must run on your local Mac (Full Local Runtime) and are never routed through the VPS.',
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
  if (connection.billingMode !== 'api_key' || !harness || !ACP_HARNESSES.has(harness)) return
  if (PROXY_HARNESSES[connection.provider]?.includes(harness)) return
  throw new AppError(
    409,
    'provider_harness_unsupported',
    `${connection.label} cannot run on this agent yet. Choose a Claude Code agent or another provider.`,
    { connectionId: connection.connectionId, provider: connection.provider, harness },
  )
}

/**
 * Admits a turn against a bound ProviderConnection:
 * - Rechecks org membership and active ProviderGrant via `requireProviderAccess`
 *   (revoked connections immediately fail with `provider_access_revoked`).
 * - Enforces strict owner/backing isolation (personal subscription slots never
 *   execute on the shared Org VPS Runtime; zero-trust local providers never route to VPS).
 * - Enforces concurrency and rate-limit guards without silent fallback between
 *   Personal and Org providers.
 * - For Subscription connections, supplies `NGERTIIN_PROVIDER_CONNECTION_ID` so
 *   the VPS runtime isolates the adapter to `<providersDir>/<id>/home`.
 * - For API-Key connections, mints a short-lived per-run JWT and points the
 *   adapter at `/internal/llm-proxy/:provider` — raw API keys never enter runtime env.
 */
export async function prepareProviderTurnDispatch(args: {
  actorId: string
  teamId: string
  connectionId: string
  runId: string
  backendBaseUrl: string
  targetRuntimeId?: string
  /** The runtime's agent (e.g. `claude-code`), checked against API-key proxy support. */
  harness?: string
  accessDeps?: ProviderAccessDeps
  maxConcurrentTurns?: number
  touchSandbox?: (teamId: string, userId: string) => Promise<void>
}): Promise<PreparedProviderTurn> {
  const { connection } = await requireProviderAccess(
    args.actorId,
    args.teamId,
    args.connectionId,
    'use',
    args.accessDeps ?? defaultProviderAccessDeps,
  )

  assertProviderTargetIsolation(connection, args.actorId, args.teamId, args.targetRuntimeId)
  assertHarnessCanUseConnection(connection, args.harness)

  const lease = acquireProviderSlotTurn(connection, {
    runId: args.runId,
    ...(args.maxConcurrentTurns ? { maxConcurrentTurns: args.maxConcurrentTurns } : {}),
  })

  const sandboxKey = providerSandboxKey(connection)

  if (sandboxKey) {
    const touch = args.touchSandbox ?? touchUserSandboxActivity

    void touch(args.teamId, sandboxKey).catch(() => {})
  }

  try {
    if (connection.billingMode === 'api_key') {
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
          NGERTIIN_PROVIDER_CONNECTION_ID: connection.connectionId,
          NGERTIIN_PROVIDER_SCOPE: connection.scope,
          NGERTIIN_LLM_PROXY_URL: `${base}/internal/llm-proxy/${connection.provider}`,
          NGERTIIN_LLM_PROXY_TOKEN: proxyToken,
        },
        release: lease.release,
      }
    }

    return {
      connection,
      // A local_device connection signs in with the Mac's own credential store, not a VPS slot.
      // An org slot owns its whole container, so its sign-in and turns share the container's own home.
      adapterEnv:
        connection.backing === 'local_device' || connection.backing === 'vps_org_slot'
          ? { NGERTIIN_PROVIDER_SCOPE: connection.scope }
          : {
              NGERTIIN_PROVIDER_CONNECTION_ID: connection.connectionId,
              NGERTIIN_PROVIDER_SCOPE: connection.scope,
            },
      release: lease.release,
    }
  } catch (error) {
    lease.release()
    throw error
  }
}
