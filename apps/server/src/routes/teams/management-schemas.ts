import { ObjectId } from 'mongodb'
import { z } from 'zod'
import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'

export const updateTeamSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    // Older Desktop builds resend the icon URL they loaded. The icon is set
    // by uploading it to /avatar, so the field is accepted and ignored.
    avatarUrl: z.string().optional(),
  })
  .strict()

export const updateTeamMemberRoleSchema = z
  .object({
    role: z.enum(['ADMINISTRATOR', 'EDITOR', 'VIEWER']),
  })
  .strict()

export const transferOwnershipSchema = z
  .object({
    userId: z.string().refine((value) => ObjectId.isValid(value), 'Invalid userId'),
  })
  .strict()

export const updateEmailDomainDiscoverySchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict()

export const updateAgentRuntimeSchema = z
  .object({
    runtime: z.enum(OPENAB_PROVIDERS),
  })
  .strict()
