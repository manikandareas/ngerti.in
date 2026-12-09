export type ProviderConnectionScope = 'org' | 'personal'

/** Providers an org API key can be added for; subscriptions are signed in on a computer. */
export type ProviderConnectionKind =
  | 'muse-code'
  | 'openai-api'
  | 'anthropic-api'
  | 'custom-openai'

export type ProviderBillingMode = 'api_key'

export type ProviderBacking = 'control_plane_proxy'

export type ProviderConnectionStatus = 'ready' | 'sign_in_required' | 'disabled' | 'revoked'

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
