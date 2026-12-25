import { z } from 'zod'

import type { ApiOperation } from './registry'

const id = z.string().uuid()
const count = z.number().int().nonnegative()
const team = z.object({ teamId: z.string().regex(/^[0-9a-f]{24}$/) })
const common = {
  tags: ['Cloud'] as string[],
  auth: 'bearer',
  method: 'post',
  pathSchema: team,
  description:
    'Requires a signed-in session verified in the last 10 minutes and an Idempotency-Key header.',
} as const

export const exportInput = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('private_conversations') }).strict(),
  z.object({ scope: z.literal('private_workspace'), computerId: id, generation: count }).strict(),
])
export type ExportInput = z.infer<typeof exportInput>
export const deletionInput = z
  .object({
    resource: z.literal('computer'),
    computerId: id,
    generation: count,
    confirmation: z.literal('DELETE'),
  })
  .strict()
export const exportSchema = z.object({
  id,
  conversations: count,
  files: count,
  bytes: count,
  omitted: z.object({ conversations: count, files: count }),
  expiresAt: z.string().datetime(),
})

export const cloudExitApiOperations = [
  {
    ...common,
    path: '/teams/:teamId/cloud/exports',
    operationId: 'cloud.export',
    summary: 'Prepare a short-lived export of my private conversations and their files',
    requestSchema: exportInput,
    responseSchema: exportSchema,
  },
  {
    ...common,
    path: '/teams/:teamId/cloud/deletions',
    operationId: 'cloud.delete',
    summary: 'Permanently delete my private Computer',
    requestSchema: deletionInput,
    responseSchema: z.object({ id, revision: count }),
  },
] as const satisfies readonly ApiOperation[]
