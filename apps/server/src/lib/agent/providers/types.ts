import type { EncryptedEnvelope } from '@/models'
import type { ObjectId } from 'mongodb'

export const PROVIDER_SCOPES = ['org', 'personal'] as const
export type ProviderScope = (typeof PROVIDER_SCOPES)[number]

/** Providers an org API key can be added for; subscriptions are signed in on a computer instead. */
export const PROVIDER_KINDS = ['muse-code', 'openai-api', 'anthropic-api', 'custom-openai'] as const
export type ProviderKind = (typeof PROVIDER_KINDS)[number]

export const PROVIDER_BILLING_MODES = ['api_key'] as const
export type ProviderBillingMode = (typeof PROVIDER_BILLING_MODES)[number]

// Persisted connections may predate the currently supported billing modes.
export function usesApiKeyBilling(mode: unknown): mode is ProviderBillingMode {
  return mode === 'api_key'
}

/** Raw keys stay in the control plane; runtimes reach them only through the LLM proxy. */
export const PROVIDER_BACKINGS = ['control_plane_proxy'] as const
export type ProviderBacking = (typeof PROVIDER_BACKINGS)[number]

export const PROVIDER_STATUSES = ['ready', 'sign_in_required', 'disabled', 'revoked'] as const
export type ProviderStatus = (typeof PROVIDER_STATUSES)[number]

export type ProviderConnectionAccess = {
  everyone: boolean
  userIds: string[]
  managerIds: string[]
}

export type ProviderConnectionLimits = {
  allowedModels?: string[]
  maxMonthlySpendUsd?: number
  maxDailyRuns?: number
}

export type ProviderConnection = {
  /** Virtual control-plane binding. Never persisted as a customer credential. */
  managed?: {
    runtimeId: string
    allocationId: string
    generation: number
    revision: number
    accepted: boolean
    version: string
  }
  cloudFence?: string
  _id?: ObjectId
  /** Stable opaque UUID for this provider connection. */
  connectionId: string
  teamId: string
  ownerId: string
  scope: ProviderScope
  provider: ProviderKind
  billingMode: ProviderBillingMode
  backing: ProviderBacking
  label: string
  status: ProviderStatus
  /** Org-only sharing grants; omitted for personal connections. */
  access?: ProviderConnectionAccess
  limits?: ProviderConnectionLimits
  /** Envelope-encrypted via DATABASE_CREDENTIAL_ENCRYPTION_KEY. */
  encryptedSecret?: EncryptedEnvelope
  /** Optional custom OpenAI-compatible base URL (non-secret metadata). */
  baseUrl?: string
  archivedAt?: Date | null
  createdAt: Date
  updatedAt: Date
}

export type ProviderConnectionView = {
  connectionId: string
  teamId: string
  ownerId: string
  scope: ProviderScope
  provider: ProviderKind
  billingMode: ProviderBillingMode
  backing: ProviderBacking
  label: string
  status: ProviderStatus
  hasSecret: boolean
  canManage: boolean
  access?: ProviderConnectionAccess
  limits?: ProviderConnectionLimits
  baseUrl?: string
  createdAt: string
  updatedAt: string
}

export function toProviderConnectionView(
  connection: ProviderConnection,
  canManage: boolean,
): ProviderConnectionView {
  return {
    connectionId: connection.connectionId,
    teamId: connection.teamId,
    ownerId: connection.ownerId,
    scope: connection.scope,
    provider: connection.provider,
    billingMode: connection.billingMode,
    backing: connection.backing,
    label: connection.label,
    status: connection.status,
    hasSecret: Boolean(connection.encryptedSecret),
    canManage,
    ...(connection.scope === 'org' && canManage && connection.access
      ? { access: connection.access }
      : {}),
    ...(connection.limits ? { limits: connection.limits } : {}),
    ...(connection.baseUrl ? { baseUrl: connection.baseUrl } : {}),
    createdAt: connection.createdAt.toISOString(),
    updatedAt: connection.updatedAt.toISOString(),
  }
}
