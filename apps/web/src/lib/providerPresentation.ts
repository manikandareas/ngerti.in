import { t } from '../i18n/index.ts'

import type {
  ProviderBacking,
  ProviderBillingMode,
  ProviderConnection,
  ProviderConnectionKind,
  ProviderConnectionScope,
  ProviderConnectionStatus,
} from '../types/provider-connections.ts'
import type { ExecutionTargetKind, RuntimeInstance } from '../types/runtime.ts'

export const PROVIDER_KIND_META: Record<
  ProviderConnectionKind,
  {
    label: string
    defaultBillingMode: ProviderBillingMode
    supportsSubscription: boolean
    supportsApiKey: boolean
  }
> = {
  codex: {
    label: 'Codex',
    defaultBillingMode: 'subscription',
    supportsSubscription: true,
    supportsApiKey: true,
  },
  'claude-code': {
    label: 'Claude Code',
    defaultBillingMode: 'subscription',
    supportsSubscription: true,
    supportsApiKey: true,
  },
  opencode: {
    label: 'OpenCode',
    defaultBillingMode: 'subscription',
    supportsSubscription: true,
    supportsApiKey: true,
  },
  pi: {
    label: 'Pi',
    defaultBillingMode: 'subscription',
    supportsSubscription: true,
    supportsApiKey: true,
  },
  'muse-code': {
    label: 'Muse Code',
    defaultBillingMode: 'api_key',
    supportsSubscription: false,
    supportsApiKey: true,
  },
  'openai-api': {
    label: 'OpenAI',
    defaultBillingMode: 'api_key',
    supportsSubscription: false,
    supportsApiKey: true,
  },
  'anthropic-api': {
    label: 'Anthropic',
    defaultBillingMode: 'api_key',
    supportsSubscription: false,
    supportsApiKey: true,
  },
  'custom-openai': {
    label: 'Custom OpenAI',
    defaultBillingMode: 'api_key',
    supportsSubscription: false,
    supportsApiKey: true,
  },
}

export const PROVIDER_KIND_LIST: ProviderConnectionKind[] = [
  'codex',
  'claude-code',
  'opencode',
  'pi',
  'muse-code',
  'openai-api',
  'anthropic-api',
  'custom-openai',
]

export function providerSourceLabel(scope: ProviderConnectionScope): string {
  return scope === 'org' ? t('Org Shared') : t('Personal')
}

export function providerBillingLabel(mode: ProviderBillingMode): string {
  return mode === 'subscription' ? t('Subscription') : t('API Key')
}

export function providerBackingLabel(backing: ProviderBacking): string {
  switch (backing) {
    case 'vps_org_slot':
      return t('Org VPS Slot')
    case 'vps_user_sandbox':
      return t('My VPS Sandbox')
    case 'control_plane_proxy':
      return t('Encrypted Proxy')
    case 'local_device':
      return t('Local Mac Only')
  }
}

/** Tooltip on the Org / Personal label: who pays for turns on this connection. */
export function providerBilledToLabel(scope: ProviderConnectionScope): string {
  return scope === 'org' ? t('Usage is billed to the org') : t('Usage is billed to its owner')
}

/** Tooltip on the share control of a subscription connection. */
export const SHARED_SUBSCRIPTION_TOOLTIP = () =>
  t(
    'Members share this account’s rate limits and can read its sign-in; you are responsible for the provider’s terms. No fallback to another provider.',
  )

/**
 * Canonical user-facing badge for a provider connection:
 * e.g. `Codex · Org Shared (Subscription)`, `Codex · Personal (Subscription)`, `OpenAI · Org Shared (API Key)`.
 */
export function providerBadgeLabel(
  connection: Pick<ProviderConnection, 'provider' | 'scope' | 'billingMode'>,
): string {
  const providerName = PROVIDER_KIND_META[connection.provider].label

  return `${providerName} · ${providerSourceLabel(connection.scope)} (${providerBillingLabel(connection.billingMode)})`
}

export function providerStatusMeta(status: ProviderConnectionStatus): {
  label: string
  tone: 'online' | 'pending' | 'off' | 'error'
} {
  switch (status) {
    case 'ready':
      return { label: t('Ready'), tone: 'online' }
    case 'sign_in_required':
      return { label: t('Sign-in required'), tone: 'pending' }
    case 'rate_limited':
      return { label: t('Rate limited'), tone: 'pending' }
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
 * `VPS (Team)` · `My VPS Sandbox` · `This computer` · `Other computers`.
 */
export function computerCategoryLabel(input: {
  refKind?: ExecutionTargetKind
  isThisComputer?: boolean
  isBox?: boolean
  runtimeKind?: RuntimeInstance['kind']
}): string {
  if (input.refKind === 'vps_user_sandbox') return t('My VPS Sandbox')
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

/**
 * API keys a new chat on `runtime` can run on; mirrors the server's harness check. A
 * subscription is never picked here: choosing the agent on a computer uses its own sign-in.
 */
export function providersForRuntime(connections: ProviderConnection[],
  runtime: Pick<RuntimeInstance, 'kind' | 'provider'>,
) {
  return connections.filter(
    (connection) =>
      connection.status !== 'revoked' &&
      connection.billingMode === 'api_key' &&
      (connection.backing !== 'local_device' || runtime.kind === 'local') &&
      connection.provider === 'anthropic-api' &&
      runtime.provider === 'claude-code',
  )
}
