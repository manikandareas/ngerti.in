import { z } from 'zod'

import {
  PROVIDER_BACKINGS,
  PROVIDER_BILLING_MODES,
  PROVIDER_KINDS,
  PROVIDER_SCOPES,
} from '@/lib/agent/providers'
import { AppError } from '@/lib/errors'

import type {
  ProviderAuditAction,
  ProviderConnection,
  ProviderConnectionAccess,
  ProviderStatus,
} from '@/lib/agent/providers'
import type { NgertiinTeamRole } from '@/lib/identity/types'

export const connectionParamSchema = z.object({
  connectionId: z.string().trim().min(1).max(128),
})

export const limitsSchema = z
  .object({
    allowedModels: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
    maxMonthlySpendUsd: z.number().finite().positive().max(1_000_000).optional(),
    maxDailyRuns: z.number().int().positive().max(1_000_000).optional(),
  })
  .strict()

export const accessSchema = z
  .object({
    everyone: z.boolean(),
    userIds: z.array(z.string().trim().min(1).max(64)).max(500).default([]),
    managerIds: z.array(z.string().trim().min(1).max(64)).max(500).optional(),
  })
  .strict()

export const createProviderSchema = z
  .object({
    scope: z.enum(PROVIDER_SCOPES),
    provider: z.enum(PROVIDER_KINDS),
    billingMode: z.enum(PROVIDER_BILLING_MODES),
    backing: z.enum(PROVIDER_BACKINGS).optional(),
    label: z.string().trim().min(1).max(120),
    apiKey: z.string().trim().min(1).max(4096).optional(),
    baseUrl: z.string().trim().url().max(500).optional(),
    access: accessSchema.optional(),
    limits: limitsSchema.optional(),
  })
  .strict()

export const updateProviderSchema = z
  .object({
    label: z.string().trim().min(1).max(120).optional(),
    status: z.enum(['ready', 'sign_in_required', 'disabled']).optional(),
    limits: limitsSchema.nullable().optional(),
    apiKey: z.string().trim().min(1).max(4096).optional(),
    baseUrl: z.string().trim().url().max(500).nullable().optional(),
  })
  .strict()

export const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

export const loginCodeSchema = z
  .object({
    attemptId: z.string().uuid(),
    code: z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .regex(/^[^\r\n]+$/u),
  })
  .strict()

export const loginCancelSchema = z
  .object({
    attemptId: z.string().uuid(),
  })
  .strict()

export type CreateProviderInput = z.infer<typeof createProviderSchema>
export type UpdateProviderInput = z.infer<typeof updateProviderSchema>
export type AccessInput = z.infer<typeof accessSchema>

export function assertCreateProviderAllowed(
  input: CreateProviderInput,
  role: NgertiinTeamRole,
): void {
  if (input.scope === 'org' && role !== 'ADMINISTRATOR') {
    throw new AppError(
      403,
      'admin_required',
      'Only team administrators can create organization provider connections',
    )
  }
  if (input.billingMode === 'subscription' && input.apiKey) {
    throw new AppError(400, 'invalid_request', 'Subscription connections cannot store an API key')
  }
  if (input.scope === 'personal' && input.access) {
    throw new AppError(
      400,
      'invalid_request',
      'Personal provider connections cannot be shared with other members',
    )
  }
  if (input.backing) {
    if (input.scope === 'personal' && input.backing === 'vps_org_slot') {
      throw new AppError(
        400,
        'invalid_provider_backing',
        'Personal provider connections cannot use the shared Org VPS slot; choose vps_user_sandbox, control_plane_proxy, or local_device',
      )
    }
    if (
      input.scope === 'org' &&
      (input.backing === 'vps_user_sandbox' || input.backing === 'local_device')
    ) {
      throw new AppError(
        400,
        'invalid_provider_backing',
        'Organization provider connections cannot use a personal sandbox or local device backing',
      )
    }
    if (input.billingMode === 'subscription' && input.backing === 'control_plane_proxy') {
      throw new AppError(
        400,
        'invalid_provider_backing',
        'Subscription connections cannot use control_plane_proxy backing',
      )
    }
    if (
      input.billingMode === 'api_key' &&
      (input.backing === 'vps_org_slot' || input.backing === 'vps_user_sandbox')
    ) {
      throw new AppError(
        400,
        'invalid_provider_backing',
        'API-key connections must use control_plane_proxy or local_device backing so raw keys never live in VPS slots',
      )
    }
  }
}

export function sanitizeProviderAccess(
  memberIds: ReadonlySet<string>,
  ownerId: string,
  input: AccessInput,
  fallbackManagers: string[],
): ProviderConnectionAccess {
  const managerIds = [
    ...new Set(
      (input.managerIds ?? fallbackManagers).filter((id) => id !== ownerId && memberIds.has(id)),
    ),
  ]
  const userIds = [
    ...new Set([
      ...input.userIds.filter((id) => id !== ownerId && memberIds.has(id)),
      ...managerIds,
    ]),
  ]

  return { everyone: input.everyone, userIds, managerIds }
}

export function assertCanChangeManagers(
  connection: ProviderConnection,
  userId: string,
  role: NgertiinTeamRole,
  previous: ProviderConnectionAccess,
  requestedManagers: string[] | undefined,
): void {
  if (requestedManagers === undefined) return
  if (connection.ownerId === userId || role === 'ADMINISTRATOR') return
  const requested = [...new Set(requestedManagers.filter((id) => id !== connection.ownerId))]
  const same =
    requested.length === previous.managerIds.length &&
    requested.every((id) => previous.managerIds.includes(id))

  if (!same) {
    throw new AppError(
      403,
      'owner_only',
      'Only the connection owner or a team administrator can change managers',
    )
  }
}

export function resolveUpdateAuditAction(
  before: ProviderStatus,
  after: ProviderStatus,
): ProviderAuditAction {
  if (before === 'sign_in_required' && after === 'ready') return 'sign_in'
  if (before === 'ready' && after === 'sign_in_required') return 'sign_out'

  return 'updated'
}
