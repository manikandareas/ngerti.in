import { t } from '../i18n/index.ts'

import type {
  ProviderConnection,
  ProviderConnectionKind,
  ProviderConnectionScope,
  ProviderConnectionStatus,
} from '../types/provider-connections.ts'
import type { ExecutionTargetKind, RuntimeInstance } from '../types/runtime.ts'

export const PROVIDER_KIND_META: Record<ProviderConnectionKind, { label: string }> = {
  'muse-code': { label: 'Muse Code' },
  'openai-api': { label: 'OpenAI' },
  'anthropic-api': { label: 'Anthropic' },
  'custom-openai': { label: 'Custom OpenAI' },
}

export const PROVIDER_KIND_LIST = Object.keys(PROVIDER_KIND_META) as ProviderConnectionKind[]

export function providerSourceLabel(scope: ProviderConnectionScope): string {
  return scope === 'org' ? t('Org Shared') : t('Personal')
}

/** Tooltip on the Org / Personal label: who pays for turns on this connection. */
export function providerBilledToLabel(scope: ProviderConnectionScope): string {
  return scope === 'org' ? t('Usage is billed to the org') : t('Usage is billed to its owner')
}

/** Canonical user-facing badge for a provider connection, e.g. `OpenAI · Org Shared (API Key)`. */
export function providerBadgeLabel(
  connection: Pick<ProviderConnection, 'provider' | 'scope'>,
): string {
  const providerName = PROVIDER_KIND_META[connection.provider]?.label ?? connection.provider

  return `${providerName} · ${providerSourceLabel(connection.scope)} (${t('API Key')})`
}

export function providerStatusMeta(status: ProviderConnectionStatus): {
  label: string
  tone: 'online' | 'pending' | 'off' | 'error'
} {
  switch (status) {
    case 'ready':
      return { label: t('Ready'), tone: 'online' }
    case 'sign_in_required':
      return { label: t('API key required'), tone: 'pending' }
    case 'disabled':
      return { label: t('Disabled'), tone: 'off' }
    case 'revoked':
      return { label: t('Revoked'), tone: 'error' }
  }
}

export function providerShareSummary(
  connection: Pick<ProviderConnection, 'scope' | 'access'>,
): string {
  if (connection.scope === 'personal') return t('Only you')
  const access = connection.access

  if (!access) return t('Shared with you')
  if (access.everyone) return t('Everyone in team')
  if (access.userIds.length === 0) return t('Owner & managers only')
  if (access.userIds.length === 1) return t('Shared with 1 member')

  return t('Shared with {n} members', { n: access.userIds.length })
}

/**
 * Canonical computer category labels used across Settings, pickers, and banners:
 * `VPS (Team)` · `This computer` · `Other computers`.
 */
export function computerCategoryLabel(input: {
  refKind?: ExecutionTargetKind
  isThisComputer?: boolean
  isBox?: boolean
  runtimeKind?: RuntimeInstance['kind']
}): string {
  if (
    input.refKind === 'vps_org' ||
    input.isBox ||
    input.runtimeKind === 'managed' ||
    input.runtimeKind === 'external'
  ) {
    return t('VPS (Team)')
  }
  if (input.isThisComputer) return t('This computer')

  return t('Other computers')
}

// Mirrors the server's harness check: org API keys run only on Pi.
const PI_API_KEY_PROVIDERS = new Set(['anthropic-api', 'openai-api', 'custom-openai'])

/** The kinds an admin can add: a key of any other kind could never run (Muse Code on Pi). */
export const ADDABLE_PROVIDER_KINDS = PROVIDER_KIND_LIST.filter((kind) =>
  PI_API_KEY_PROVIDERS.has(kind),
)

/**
 * The picker's agents with each usable API key listed by its owner's name on every computer
 * that runs Pi; Pi runs the key, but is never shown for it. A team runtime's own Pi has no
 * sign-in of its own, so only a member's computer keeps its Pi listed.
 */
export function withApiKeyAgents(
  instances: RuntimeInstance[],
  connections: ProviderConnection[],
): RuntimeInstance[] {
  const keys = connections.filter(
    (connection) =>
      connection.status !== 'revoked' && PI_API_KEY_PROVIDERS.has(connection.provider),
  )

  return instances.flatMap((instance) => {
    if (instance.provider !== 'pi' || instance.apiKeyOf) return [instance]

    return [
      ...(instance.kind === 'local' ? [instance] : []),
      ...keys.map((key) => ({
        ...instance,
        id: `${instance.id}#key:${key.connectionId}`,
        label: key.label,
        apiKeyOf: { runtimeId: instance.id, connectionId: key.connectionId, scope: key.scope },
        // The key needs no sign-in on that computer.
        ...(instance.local
          ? {
              local: {
                ...instance.local,
                agentLabel: key.label,
                accountLabel: undefined,
                signedIn: true,
                apiKey: true as const,
              },
            }
          : {}),
      })),
    ]
  })
}
