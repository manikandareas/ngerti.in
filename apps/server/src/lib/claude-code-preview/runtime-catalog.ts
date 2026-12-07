import { config } from '@/config'
import {
  isLocalRuntimeId,
  opaqueRuntimeId,
  userSandboxRuntimeId,
} from '@/lib/agent/devices/local-runtime/address'
import {
  defaultUserSandboxStore,
  isUserSandboxConfigured,
  userSandboxContainerName,
} from '@/lib/agent/sandboxes'

import { listOwnLocalRuntimes, resolveLocalRuntimeEndpoint } from './local-runtime-catalog'
import { runtimeLogins } from './runtime-login-store'
import { OPENAB_PROVIDERS, runtimeLabel } from './runtime-provider'
import { fetchRuntimeQuota } from './runtime-quota'
import { usedUp, withSharedQuota } from './runtime-quota-shape'
import { runtimeGone } from './runtime-refusal'
import { listTeamRuntimes, resolveTeamRuntimeEndpoints } from './runtime-registry'

import type { RuntimeInstance } from './runtime-instances'
import type { OpenAbProvider } from './runtime-provider'
import type { RuntimeQuota } from './runtime-quota'
import type { TeamRuntimeEndpoint } from './team-openab-runtime'

export function developmentRuntimeEndpoint(
  provider: OpenAbProvider,
  purpose: 'transport' | 'control' = 'transport',
): (TeamRuntimeEndpoint & { runtimeId: string }) | undefined {
  // Local development runs one Claude Code and one Codex runtime.
  if (provider !== 'claude-code' && provider !== 'codex') return undefined
  const endpoint =
    provider === 'codex'
      ? config.claudeCodePreview.codexDevelopmentRuntimeEndpoint
      : config.claudeCodePreview.developmentRuntimeEndpoint

  if (!endpoint) return undefined
  const authKey =
    purpose === 'control'
      ? provider === 'codex'
        ? config.claudeCodePreview.codexDevelopmentControlKey
        : config.claudeCodePreview.developmentControlKey
      : endpoint.authKey

  if (!authKey) throw new Error('Configure the development runtime operator credential')

  return { ...endpoint, authKey, provider, runtimeId: `development-${provider}` }
}

const SANDBOX_SUBSCRIPTION_PROVIDERS: readonly OpenAbProvider[] = [
  'codex',
  'claude-code',
  'opencode',
  'pi',
]

async function listOwnUserSandboxRuntimes(
  teamId: string,
  userId: string,
): Promise<RuntimeInstance[]> {
  const configured = isUserSandboxConfigured()
  const existing = await defaultUserSandboxStore.findByOwner(teamId, userId).catch(() => null)
  const activeDoc = existing && existing.status !== 'deprovisioned' ? existing : null

  if (!configured && !activeDoc) return []

  const containerName = activeDoc?.containerName ?? userSandboxContainerName(teamId, userId)
  const sandboxId = activeDoc?.sandboxId ?? opaqueRuntimeId({
    kind: 'vps_user_sandbox',
    teamId,
    ownerId: userId,
    provider: 'sandbox',
  })
  const status = activeDoc?.status ?? 'paused'

  return SANDBOX_SUBSCRIPTION_PROVIDERS.map((provider) => ({
    id: userSandboxRuntimeId(teamId, userId, provider),
    runtimeId: opaqueRuntimeId({ kind: 'vps_user_sandbox', teamId, ownerId: userId, provider }),
    computerId: sandboxId,
    ref: {
      kind: 'vps_user_sandbox' as const,
      ownerId: userId,
      teamId,
      provider,
    },
    provider,
    label: `${runtimeLabel(provider)} · My VPS Sandbox`,
    status: 'active' as const,
    kind: 'external' as const,
    sandbox: {
      sandboxId,
      status,
      ownerUserId: userId,
      containerName,
      ...(activeDoc?.lastActiveAt ? { lastActiveAt: activeDoc.lastActiveAt.toISOString() } : {}),
    },
    createdAt: activeDoc?.createdAt.toISOString() ?? '',
  }))
}

/** Local agents and per-user VPS sandboxes appear only for their owner; without a user, only the team's own agents. */
export async function listRuntimeInstances(
  teamId: string,
  userId?: string,
): Promise<RuntimeInstance[]> {
  const groups = await Promise.all(
    OPENAB_PROVIDERS.map(async (provider) => {
      // Every registered runtime owns its login and reports it through its status.
      const registered: RuntimeInstance[] = (await listTeamRuntimes(teamId, provider)).map(
        (runtime) => ({
          id: runtime.id,
          runtimeId: opaqueRuntimeId({ kind: 'external', teamId, id: runtime.id, provider }),
          ref: {
            kind: 'external' as const,
            teamId,
            provider,
          },
          provider,
          label: runtime.label ?? `${runtimeLabel(provider)} · ${runtime.id.slice(0, 6)}`,
          status: runtime.status,
          kind: 'external' as const,
          ...(runtime.connection ? { connection: runtime.connection } : {}),
          createdAt: runtime.createdAt,
        }),
      )
      const development = developmentRuntimeEndpoint(provider)

      return [
        ...registered,
        ...(development
          ? [
              {
                id: development.runtimeId,
                runtimeId: opaqueRuntimeId({
                  kind: 'development',
                  teamId,
                  id: development.runtimeId,
                  provider,
                }),
                ref: {
                  kind: 'development' as const,
                  teamId,
                  provider,
                },
                provider,
                label: `${runtimeLabel(provider)} (local development)`,
                status: 'active' as const,
                kind: 'development' as const,
                createdAt: '',
              },
            ]
          : []),
      ]
    }),
  )

  const [ownLocal, ownSandbox] = userId
    ? await Promise.all([
        listOwnLocalRuntimes(teamId, userId),
        listOwnUserSandboxRuntimes(teamId, userId),
      ])
    : [[], []]

  return [...groups.flat(), ...ownSandbox, ...ownLocal]
}

/**
 * Flags registered agents a conversation cannot reach right now, by the same
 * chat (transport) lookup a move makes, so a picker can disable them up front
 * instead of failing on click. A missing control key only means usage cannot be
 * read (the Usage reading marks that `offline`); such an agent still chats, so it
 * stays ready. Kept out of listRuntimeInstances, which the chat path also calls:
 * resolving endpoints may read runtime keys, and only the picker needs this.
 */
export async function withRuntimeReadiness(
  teamId: string,
  instances: RuntimeInstance[],
): Promise<RuntimeInstance[]> {
  const endpoints = await Promise.all(
    OPENAB_PROVIDERS.map((provider) => resolveTeamRuntimeEndpoints(teamId, provider)),
  )
  const reachable = new Set(endpoints.flat().map((endpoint) => endpoint.runtimeId))

  return instances.map((instance) =>
    instance.kind === 'external' &&
    instance.ref?.kind !== 'vps_user_sandbox' &&
    instance.status === 'active' &&
    !reachable.has(instance.id)
      ? { ...instance, notReady: true as const }
      : instance,
  )
}

export async function requireRuntimeInstance(
  teamId: string,
  runtimeId: string,
  userId?: string,
): Promise<RuntimeInstance> {
  const instance = (await listRuntimeInstances(teamId, userId)).find(
    (candidate) => candidate.id === runtimeId || candidate.runtimeId === runtimeId,
  )

  if (!instance && userId && isLocalRuntimeId(runtimeId))
    await resolveLocalRuntimeEndpoint(teamId, runtimeId, userId, 'transport')
  if (!instance) throw runtimeGone()

  return instance
}

/** Usage for each instance, read by the agent that holds its own credential. */
export async function listRuntimeQuotas(
  teamId: string,
  instances: RuntimeInstance[],
): Promise<RuntimeQuota[]> {
  const signIns = await runtimeLogins()
    .find({ teamId, state: 'connected' }, { projection: { runtimeId: 1, attemptId: 1 } })
    .toArray()
  const signIn = new Map(signIns.map((login) => [login.runtimeId, login.attemptId]))

  const quotas = await Promise.all(
    instances.map((instance) =>
      fetchRuntimeQuota(teamId, instance, undefined, undefined, signIn.get(instance.id)),
    ),
  )

  return withSharedQuota(quotas, instances)
}

/** When an agent that ran out of usage gets it back: the latest reset among its used-up windows. */
export async function usageResetsAt(
  teamId: string,
  userId: string,
  runtimeId: string,
): Promise<string | undefined> {
  const instance = (await listRuntimeInstances(teamId, userId)).find(
    (entry) => entry.id === runtimeId,
  )
  const [quota] = instance ? await listRuntimeQuotas(teamId, [instance]) : []

  return usedUp(quota)?.resetsAt
}
