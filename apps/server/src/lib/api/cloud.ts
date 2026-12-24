import { z } from 'zod'

import type { ApiOperation } from './registry'

const id = z.string().uuid()
const count = z.number().int().nonnegative()
const at = z.string().datetime()
const unit = z.enum(['computer_seconds', 'ai_nano_usd'])
const team = z.object({ teamId: z.string().regex(/^[0-9a-f]{24}$/) })
const common = {
  tags: ['Cloud'] as string[],
  auth: 'bearer',
  pathSchema: team,
  description: 'Only available for current authorized members of this team.',
} as const
const result = z.object({ id, revision: count })

export const usageQuery = z.object({ periodId: id, cursor: id.optional() }).strict()
export const accessInput = z.object({ revision: count }).strict()
export const decisionInput = accessInput.extend({ accept: z.boolean() })
export const summarySchema = z.object({
  version: z.literal(1),
  asOf: at,
  revision: count,
  seat: z.enum(['unassigned', 'suspended', 'active', 'unfunded', 'expired']),
  accessRequested: z.boolean(),
  notices: z
    .array(
      z.object({
        ref: z.string().regex(/^NG-[A-F0-9]{16}$/),
        reason: z.enum([
          'managed_ai_exhausted',
          'computer_quota_reached',
          'usage_pending',
          'workspace_suspended',
          'billing_action_required',
          'ai_consent_required',
        ]),
        at,
        action: z.literal('review_routine'),
      }),
    )
    .optional(),
  payer: z.string().nullable(),
  period: z.object({ id, start: at, end: at, plan: z.string(), tariff: z.string() }).nullable(),
  computer: z.object({ state: z.string(), generation: count }).nullable(),
  meters: z.array(
    z.object({ unit, included: count, posted: count, held: count, available: count }),
  ),
  capabilities: z.object({
    computerFunded: z.boolean(),
    aiFunded: z.boolean(),
    consentRequired: z.boolean(),
  }),
  actions: z.object({
    requestAccess: z.boolean(),
    provision: z.boolean(),
    managedAI: z.boolean(),
    checkout: z.boolean(),
  }),
})

export const cloudApiOperations = [
  {
    ...common,
    method: 'get',
    path: '/teams/:teamId/cloud/summary',
    operationId: 'cloud.summary',
    summary: 'Read my Cloud assignment and balances without starting work',
    responseSchema: summarySchema,
  },
  {
    ...common,
    method: 'get',
    path: '/teams/:teamId/cloud/usage',
    operationId: 'cloud.usage',
    summary: 'List my Cloud journal entries for a service period',
    querySchema: usageQuery,
    responseSchema: z.object({
      entries: z.array(
        z.object({
          id,
          operation: z.string(),
          at,
          unit,
          kind: z.string(),
          amount: count,
          correctionOf: z.string().optional(),
        }),
      ),
      next: id.nullable(),
    }),
  },
  {
    ...common,
    method: 'get',
    path: '/teams/:teamId/cloud/access-requests',
    operationId: 'cloud.requests',
    summary: 'List pending nominations as the billing contact',
    responseSchema: z.object({
      requests: z.array(z.object({ id, candidate: z.string(), at, revision: count })),
    }),
  },
  {
    ...common,
    method: 'post',
    path: '/teams/:teamId/cloud/access-requests',
    operationId: 'cloud.request',
    summary: 'Request the unassigned seat',
    description: 'Requires an Idempotency-Key header. No grant is issued.',
    requestSchema: accessInput,
    responseSchema: result,
  },
  {
    ...common,
    method: 'post',
    path: '/teams/:teamId/cloud/access-requests/:id/decision',
    operationId: 'cloud.decision',
    summary: 'Decide a nomination as the billing contact',
    description: 'Requires an Idempotency-Key header. No grant is issued.',
    pathSchema: team.extend({ id }),
    requestSchema: decisionInput,
    responseSchema: result,
  },
] as const satisfies readonly ApiOperation[]
