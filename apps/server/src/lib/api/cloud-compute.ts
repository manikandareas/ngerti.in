import { z } from 'zod'

import { stages } from '@/lib/cloud-compute/store'

import type { ApiOperation } from './registry'

const id = z.string().uuid()
const count = z.number().int().nonnegative()
const date = z.string().datetime()

export const startInput = z
  .object({
    source: z.literal('manual'),
    revision: count,
    allocationId: id.optional(),
    generation: count.positive().optional(),
  })
  .strict()
export const emptyInput = z.object({}).strict()
export const pauseInput = z
  .object({ generation: count.positive(), confirm: z.literal(true) })
  .strict()
export const computerSchema = z.object({
  id,
  runtimeId: z.string(),
  state: z.string(),
  generation: count,
  retentionUntil: date.nullable(),
  idleUntil: date.nullable(),
  hardStop: date.nullable(),
  canResume: z.boolean(),
  canPause: z.boolean(),
})
export const operationSchema = z.object({
  id,
  state: z.enum(stages),
  source: z.enum(['manual', 'chat', 'task', 'routine']),
  sessionId: z.string().nullable(),
  ref: z.string().regex(/^NG-[A-F0-9]{16}$/u),
  createdAt: date,
  deadline: date,
  notify: z.boolean(),
  reason: z.string().nullable(),
  canCancel: z.boolean(),
})

const path = '/teams/:teamId/cloud/'
const team = z.object({ teamId: z.string().regex(/^[a-f0-9]{24}$/u) })
const base = {
  method: 'post',
  auth: 'bearer',
  tags: ['Cloud'] as string[],
  pathSchema: team.extend({ id }),
  description:
    'Current member session and Idempotency-Key required. Confirm the current generation before changing a Computer.',
  requestSchema: emptyInput,
  responseSchema: z.object({ id, revision: count }),
} as const

export const computerApiOperations = [
  {
    ...base,
    path: `${path}starts`,
    operationId: 'cloud.start',
    summary: 'Start or resume my private Computer',
    requestSchema: startInput,
    pathSchema: team,
  },
  {
    method: 'get',
    auth: 'bearer',
    tags: ['Cloud'],
    pathSchema: base.pathSchema,
    path: `${path}operations/:id`,
    operationId: 'cloud.operation',
    summary: 'Check my request',
    description: 'Read only. Does not wake a Computer.',
    responseSchema: operationSchema,
  },
  {
    ...base,
    path: `${path}operations/:id/cancel`,
    operationId: 'cloud.cancel',
    summary: 'Request cancellation of my operation',
  },
  {
    ...base,
    path: `${path}operations/:id/notify`,
    operationId: 'cloud.notify',
    summary: 'Notify me when my Computer is ready',
  },
  {
    ...base,
    path: `${path}computers/:id/pause`,
    operationId: 'cloud.pause',
    summary: 'Pause my Computer and interrupt active work',
    requestSchema: pauseInput,
  },
] satisfies ApiOperation[]
