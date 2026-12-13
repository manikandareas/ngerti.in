import { t } from '../i18n/index.ts'

import type {
  ProviderConnection,
  ProviderConnectionKind,
  ProviderConnectionScope,
  ProviderConnectionStatus,
} from '../types/provider-connections.ts'
import type { ExecutionTargetKind, RuntimeInstance } from '../types/runtime.ts'

export const PROVIDER_KIND_META: Record<ProviderConnectionKind, { label: string }> = {
  'openai-api': { label: 'OpenAI' },
  'anthropic-api': { label: 'Anthropic' },
  'muse-code': { label: 'Muse Code' },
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

// An API key is listed only on the runtime that can execute it.
const KEY_RUNTIME: Record<ProviderConnectionKind, RuntimeInstance['provider']> = {
  'muse-code': 'muse-code',
  'anthropic-api': 'pi',
  'openai-api': 'pi',
  'custom-openai': 'pi',
}

export const ADDABLE_PROVIDER_KINDS = PROVIDER_KIND_LIST

/** Only the saved connection can stand in for the host's personal CLI account.
 * Existing conversations still address the host by its real runtime ID. */
export function boundApiKeyAgent(
  instance: RuntimeInstance,
  key: ProviderConnection | undefined,
): RuntimeInstance | undefined {
  if (!key || key.status !== 'ready' || KEY_RUNTIME[key.provider] !== instance.provider) return
  if (instance.provider === 'muse-code' && instance.kind !== 'local') return

  return {
    ...instance,
    label: key.label,
    apiKeyOf: { runtimeId: instance.id, connectionId: key.connectionId, scope: key.scope },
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
  }
}

/** Local Pi also supports its own login. Muse Code always needs a named connection. */
export function withApiKeyAgents(
  instances: RuntimeInstance[],
  connections: ProviderConnection[],
): RuntimeInstance[] {
  return instances.flatMap((instance) => {
    if (instance.apiKeyOf || (instance.provider !== 'pi' && instance.provider !== 'muse-code'))
      return [instance]

    return [
      ...(instance.kind === 'local' && instance.provider === 'pi' ? [instance] : []),
      ...connections.flatMap((key) => {
        const agent = boundApiKeyAgent(instance, key)

        return agent ? [{ ...agent, id: `${instance.id}#key:${key.connectionId}` }] : []
      }),
    ]
  })
}
