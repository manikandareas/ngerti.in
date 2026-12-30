import { z } from 'zod'

import { computerApiOperations, computerSchema, operationSchema } from './cloud-compute'
import { cloudExitApiOperations } from './cloud-exit'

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
export const noticeInput = accessInput.extend({
  version: z.string().regex(/^[0-9a-f]{64}$/),
  decisionRevision: count,
  accepted: z.boolean(),
})
const source = z.enum(['chat', 'task', 'routine'])

export const decisionInput = accessInput.extend({ accept: z.boolean() })
export const summarySchema = z.object({
  version: z.literal(1),
  teamName: z.string(),
  asOf: at,
  revision: count,
  seat: z.enum(['unassigned', 'suspended', 'active', 'unfunded', 'expired']),
  accessRequested: z.boolean(),
  trial: z.enum(['pending', 'granted']).optional(),
  routines: z.array(
    z.object({
      id: z.string(),
      sessionId: z.string(),
      name: z.string(),
      enabled: z.boolean(),
      ref: z.string().nullable(),
    }),
  ),
  notices: z
    .array(
      z.object({
        ref: z.string().regex(/^NG-[A-F0-9]{16}$/),
        reason: z.enum([
          'managed_ai_exhausted',
          'computer_quota_reached',
          'cloud_capacity_unavailable',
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
  computer: computerSchema.nullable(),
  operations: z.array(operationSchema).optional(),
  meters: z.array(
    z.object({
      unit,
      included: count,
      unlimitedSpent: count.optional(),
      unlimited: z.literal(true).optional(),
      posted: count,
      spent: count,
      threshold: count.nullable(),
      held: count,
      available: count,
    }),
  ),
  offer: z
    .object({
      connectionId: id,
      version: z.string(),
      processor: z.string(),
      location: z.string(),
      model: z.string(),
      limits: z.object({ input: count, output: count, credits: count, minutes: count }),
      accepted: z.boolean(),
      decisionRevision: count,
      runtimeId: z.string().nullable(),
    })
    .nullable(),
  pendingSince: at.nullable(),
  stoppedRun: z
    .object({
      spent: count,
      source,
      ref: z.string().nullable(),
      reason: z.enum([
        'stopping',
        'usage_pending',
        'run_limit_reached',
        'managed_ai_exhausted',
        'interrupted',
      ]),
    })
    .nullable(),
  activeRun: z.object({ cutoff: at, spent: count, source, sessionId: z.string() }).nullable(),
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

export const activitySchema = z.object({
  entries: z.array(
    z.object({
      id,
      ref: z.string().nullable(),
      source: z.union([source, z.literal('computer')]),
      at,
      confirmedAt: at.nullable(),
      unit,
      state: z.enum(['reserved', 'dispatching', 'pending', 'settled', 'released', 'lost']),
      pendingUntil: at.nullable(),
      reserved: count,
      charged: count.nullable(),
      released: count,
      reversed: count,
      seconds: count.nullable(),
      model: z.string().nullable(),
      usage: z.object({ cached: count, uncached: count, output: count }).nullable(),
    }),
  ),
  next: id.nullable(),
})
export const cloudApiOperations = [
  ...computerApiOperations,
  ...cloudExitApiOperations,
  {
    ...common,
    method: 'get',
    path: '/teams/:teamId/cloud/activity',
    operationId: 'cloud.activity',
    summary: 'Read my measured Computer time and model receipts',
    querySchema: usageQuery,
    responseSchema: activitySchema,
  },
  {
    ...common,
    method: 'post',
    path: '/teams/:teamId/cloud/ai-consent',
    operationId: 'cloud.consent',
    summary: 'Record or revoke my current managed AI processing decision',
    description:
      'Requires an Idempotency-Key header and the current processor notice and assignment.',
    requestSchema: noticeInput,
    responseSchema: result,
  },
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
