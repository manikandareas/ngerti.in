export type ProviderConnectionScope = 'org' | 'personal'

export type ProviderConnectionKind =
  | 'codex'
  | 'claude-code'
  | 'opencode'
  | 'pi'
  | 'muse-code'
  | 'openai-api'
  | 'anthropic-api'
  | 'custom-openai'

export type ProviderBillingMode = 'subscription' | 'api_key'

export type ProviderBacking =
  | 'vps_org_slot'
  | 'vps_user_sandbox'
  | 'control_plane_proxy'
  | 'local_device'

export type ProviderConnectionStatus =
  | 'ready'
  | 'sign_in_required'
  | 'rate_limited'
  | 'disabled'
  | 'revoked'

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

export type ProviderConnectionSlotRef = {
  hostId: string
  slotId: string
  accountLabel?: string
  planLabel?: string
  lastVerifiedAt?: string
}

export type ProviderSlotRuntimeState = {
  activeTurns: number
  maxConcurrentTurns: number
  rateLimitedUntil?: string
  rateLimitReason?: string
}

export type ProviderConnectionLoginState =
  | 'idle'
  | 'starting'
  | 'awaiting_authorization'
  | 'connected'
  | 'failed'
  | 'cancelled'

export type ProviderConnectionLoginStatus = {
  state: ProviderConnectionLoginState
  attemptId?: string
  provider?: ProviderConnectionKind
  verificationUri?: string
  userCode?: string
  authorizationUrl?: string
  accountLabel?: string
  planLabel?: string
  error?: string
  expiresAt?: string
}

export type ProviderConnection = {
  connectionId: string
  teamId: string
  ownerId: string
  scope: ProviderConnectionScope
  provider: ProviderConnectionKind
  billingMode: ProviderBillingMode
  backing: ProviderBacking
  label: string
  status: ProviderConnectionStatus
  hasSecret: boolean
  canManage: boolean
  access?: ProviderConnectionAccess
  limits?: ProviderConnectionLimits
  baseUrl?: string
  slotRef?: ProviderConnectionSlotRef
  runtime?: ProviderSlotRuntimeState
  createdAt: string
  updatedAt: string
}

export type CreateProviderConnectionInput = {
  scope: ProviderConnectionScope
  provider: ProviderConnectionKind
  billingMode: ProviderBillingMode
  backing?: ProviderBacking
  label: string
  apiKey?: string
  baseUrl?: string
  access?: {
    everyone: boolean
    userIds: string[]
    managerIds?: string[]
  }
  limits?: ProviderConnectionLimits
}

export type UpdateProviderConnectionInput = {
  label?: string
  status?: 'ready' | 'sign_in_required' | 'disabled'
  limits?: ProviderConnectionLimits | null
  apiKey?: string
  baseUrl?: string | null
}

export type UpdateProviderConnectionAccessInput = {
  everyone: boolean
  userIds: string[]
  managerIds?: string[]
}

export type UserSandboxStatus =
  | 'provisioning'
  | 'running'
  | 'paused'
  | 'stopping'
  | 'deprovisioned'

export type UserSandboxQuotas = {
  cpus: number
  memoryMb: number
  pidsLimit: number
  diskMb: number
}

export type UserSandboxView = {
  enabled: boolean
  sandbox: {
    sandboxId: string
    teamId: string
    userId: string
    containerName: string
    status: UserSandboxStatus
    quotas: UserSandboxQuotas
    lastActiveAt: string
    pausedAt?: string
    createdAt: string
    updatedAt: string
  } | null
}
