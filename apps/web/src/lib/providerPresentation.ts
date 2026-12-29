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

/** A team key can run on a private computer, including one hosted on the team's VPS. */
export function providerBillingBadge(instance: RuntimeInstance): string {
  if (instance.apiKeyOf?.managed) return t('Included in your plan')
  if (instance.apiKeyOf) return `${providerSourceLabel(instance.apiKeyOf.scope)} (${t('API Key')})`
  const billing =
    instance.local?.apiKey || instance.local?.customProvider ? t('API Key') : t('Subscription')
  const shared =
    !instance.chat?.privateComputer &&
    (instance.ref?.kind === 'vps_org' ||
      Boolean(instance.local?.box) ||
      instance.kind === 'managed')

  return `${providerSourceLabel(shared ? 'org' : 'personal')} (${billing})`
}

/** Tooltip on the Org / Personal label: who pays for turns on this connection. */
export function providerBilledToLabel(scope: ProviderConnectionScope): string {
  return scope === 'org' ? t('Usage is billed to the org') : t('Usage is billed to its owner')
}

/** Canonical user-facing badge for a provider connection, e.g. `OpenAI · Org Shared (API Key)`. */
export function providerBadgeLabel(
  connection: Pick<ProviderConnection, 'provider' | 'scope'>,
): string {
  // A newer server can name a provider this build does not know.
  const kinds: Partial<typeof PROVIDER_KIND_META> = PROVIDER_KIND_META
  const providerName = kinds[connection.provider]?.label ?? connection.provider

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
  if (key?.status !== 'ready' || KEY_RUNTIME[key.provider] !== instance.provider) return
  if (instance.provider === 'muse-code' && instance.kind !== 'local') return

  if (
    instance.chat &&
    !instance.chat.keys.some(
      (candidate) =>
        candidate.connectionId === key.connectionId &&
        (!candidate.blocked || candidate.blocked === 'offline'),
    )
  )
    return

  return keyAgent(instance, key)
}

export function managedAgent(instance: RuntimeInstance, connectionId: string) {
  const key = instance.chat?.keys.find((k) => k.managed && k.connectionId === connectionId)

  if (key && (!key.blocked || key.blocked === 'offline')) return keyAgent(instance, key)
}
function keyAgent(
  instance: RuntimeInstance,
  key: Pick<ProviderConnection, 'connectionId' | 'scope' | 'label'> & { managed?: boolean },
): RuntimeInstance {
  return {
    ...instance,
    label: key.label,
    apiKeyOf: {
      runtimeId: instance.id,
      connectionId: key.connectionId,
      scope: key.scope,
      ...(key.managed ? { managed: true } : {}),
    },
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

export function accountRevision(account?: RuntimeInstance | null) {
  if (!account?.apiKeyOf) return account?.local?.accountKey

  return account.chat?.keys.find((key) => key.connectionId === account.apiKeyOf?.connectionId)
    ?.revision
}

/** One catalog for the composer and the first private chat. No provider-list race. */
export function chatAccounts(instances: RuntimeInstance[], context: 'private' | 'workspace') {
  const accounts = instances.flatMap((instance): RuntimeInstance[] => {
    if (instance.deletion) return []
    const { chat } = instance

    if (!chat) {
      // Older servers cannot attest to isolation, grants or key policy.
      if (
        context === 'private' ||
        instance.provider === 'muse-code' ||
        (instance.provider === 'pi' && instance.kind !== 'local')
      )
        return []

      return [instance]
    }
    if (context === 'private' && !chat.privateComputer) return []
    const result: RuntimeInstance[] = []

    if (!chat.blocked) result.push(instance)
    for (const key of chat.keys) {
      if (key.blocked) continue
      const agent = keyAgent(instance, key)
      const payer = key.scope === 'org' ? t('Team API key') : t('Personal API key')

      result.push({
        ...agent,
        id: `${instance.id}#key:${key.connectionId}`,
        label: key.managed ? key.label : `${key.label} · ${payer}`,
      })
    }

    return result
  })

  return accounts.map((account) => {
    const { apiKeyOf } = account

    if (
      !apiKeyOf ||
      !accounts.some(
        (other) => other !== account && other.apiKeyOf?.connectionId === apiKeyOf.connectionId,
      )
    )
      return account
    const host = instances.find((instance) => instance.id === apiKeyOf.runtimeId)
    const hostLabel = host?.local?.deviceLabel ?? host?.label ?? apiKeyOf.runtimeId

    return { ...account, label: `${account.label} · ${hostLabel}` }
  })
}

export function needsProviderSetup(connection: ProviderConnection) {
  return (
    connection.provider === 'custom-openai' &&
    (!connection.baseUrl || !connection.limits?.allowedModels?.length)
  )
}
