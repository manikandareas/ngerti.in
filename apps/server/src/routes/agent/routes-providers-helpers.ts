import { z } from 'zod'

import { PROVIDER_KINDS, PROVIDER_SCOPES } from '@/lib/agent/providers'
import { AppError } from '@/lib/errors'
import { blockedUrlReason } from '@/lib/net/safe-outbound'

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

// The proxy sends the org's key here, so it must be a public host (checked again per request).
export const baseUrlSchema = z
  .string()
  .trim()
  .url()
  .max(500)
  .superRefine((url, ctx) => {
    const reason = blockedUrlReason(url)

    if (reason) ctx.addIssue({ code: 'custom', message: reason })
  })

export const createProviderSchema = z
  .object({
    scope: z.enum(PROVIDER_SCOPES),
    provider: z.enum(PROVIDER_KINDS),
    // Subscriptions are signed in on a computer, never stored here.
    billingMode: z.literal('api_key'),
    backing: z.literal('control_plane_proxy').optional(),
    label: z.string().trim().min(1).max(120),
    apiKey: z.string().trim().min(1).max(4096).optional(),
    baseUrl: baseUrlSchema.optional(),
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
    baseUrl: baseUrlSchema.nullable().optional(),
  })
  .strict()

export const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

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
  if (input.scope === 'personal' && input.access) {
    throw new AppError(
      400,
      'invalid_request',
      'Personal provider connections cannot be shared with other members',
    )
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
