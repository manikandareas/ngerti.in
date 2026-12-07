import type { EncryptedEnvelope } from '@/models'
import type { ObjectId } from 'mongodb'

export const PROVIDER_SCOPES = ['org', 'personal'] as const
export type ProviderScope = (typeof PROVIDER_SCOPES)[number]

export const PROVIDER_KINDS = [
  'codex',
  'claude-code',
  'opencode',
  'pi',
  'muse-code',
  'openai-api',
  'anthropic-api',
  'custom-openai',
] as const
export type ProviderKind = (typeof PROVIDER_KINDS)[number]

export const PROVIDER_BILLING_MODES = ['subscription', 'api_key'] as const
export type ProviderBillingMode = (typeof PROVIDER_BILLING_MODES)[number]

export const PROVIDER_BACKINGS = [
  'vps_org_slot',
  'vps_user_sandbox',
  'control_plane_proxy',
  'local_device',
] as const
export type ProviderBacking = (typeof PROVIDER_BACKINGS)[number]

export const PROVIDER_STATUSES = [
  'ready',
  'sign_in_required',
  'rate_limited',
  'disabled',
  'revoked',
] as const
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

export type ProviderSlotRef = {
  hostId: string
  slotId: string
  accountLabel?: string
  planLabel?: string
  lastVerifiedAt?: Date
}

export type ProviderRateLimitState = {
  resetsAt: Date
  reason?: string
  recordedAt: Date
}

export type ProviderSlotRuntimeState = {
  activeTurns: number
  maxConcurrentTurns: number
  rateLimitedUntil?: string
  rateLimitReason?: string
}

export type ProviderConnection = {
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
  /** Envelope-encrypted via DATABASE_CREDENTIAL_ENCRYPTION_KEY; populated only for api_key billing. */
  encryptedSecret?: EncryptedEnvelope
  /** Optional custom OpenAI-compatible base URL (non-secret metadata). */
  baseUrl?: string
  /** Subscription slot metadata on VPS host. */
  slotRef?: ProviderSlotRef
  /** Live rate-limit window reported by the provider; never triggers silent fallback. */
  rateLimit?: ProviderRateLimitState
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
  slotRef?: {
    hostId: string
    slotId: string
    accountLabel?: string
    planLabel?: string
    lastVerifiedAt?: string
  }
  runtime?: ProviderSlotRuntimeState
  createdAt: string
  updatedAt: string
}

export function defaultBackingFor(
  scope: ProviderScope,
  billingMode: ProviderBillingMode,
): ProviderBacking {
  if (billingMode === 'api_key') return 'control_plane_proxy'

  return scope === 'org' ? 'vps_org_slot' : 'vps_user_sandbox'
}

export function defaultStatusFor(
  billingMode: ProviderBillingMode,
  hasSecret: boolean,
  backing?: ProviderBacking,
): ProviderStatus {
  // Zero-trust local_device providers manage credentials exclusively on the owner's Mac.
  if (backing === 'local_device') return 'ready'
  if (billingMode === 'api_key') return hasSecret ? 'ready' : 'sign_in_required'

  return 'sign_in_required'
}

export function toProviderConnectionView(
  connection: ProviderConnection,
  canManage: boolean,
  runtime?: ProviderSlotRuntimeState,
): ProviderConnectionView {
  const effectiveStatus: ProviderStatus =
    runtime?.rateLimitedUntil && connection.status === 'ready'
      ? 'rate_limited'
      : connection.status === 'rate_limited' &&
          connection.rateLimit &&
          connection.rateLimit.resetsAt.getTime() <= Date.now()
        ? 'ready'
        : connection.status

  return {
    connectionId: connection.connectionId,
    teamId: connection.teamId,
    ownerId: connection.ownerId,
    scope: connection.scope,
    provider: connection.provider,
    billingMode: connection.billingMode,
    backing: connection.backing,
    label: connection.label,
    status: effectiveStatus,
    hasSecret: Boolean(connection.encryptedSecret),
    canManage,
    ...(connection.scope === 'org' && canManage && connection.access
      ? { access: connection.access }
      : {}),
    ...(connection.limits ? { limits: connection.limits } : {}),
    ...(connection.baseUrl ? { baseUrl: connection.baseUrl } : {}),
    ...(connection.slotRef
      ? {
          slotRef: {
            hostId: connection.slotRef.hostId,
            slotId: connection.slotRef.slotId,
            ...(connection.slotRef.accountLabel
              ? { accountLabel: connection.slotRef.accountLabel }
              : {}),
            ...(connection.slotRef.planLabel ? { planLabel: connection.slotRef.planLabel } : {}),
            ...(connection.slotRef.lastVerifiedAt
              ? { lastVerifiedAt: connection.slotRef.lastVerifiedAt.toISOString() }
              : {}),
          },
        }
      : {}),
    ...(runtime ? { runtime } : {}),
    createdAt: connection.createdAt.toISOString(),
    updatedAt: connection.updatedAt.toISOString(),
  }
}
