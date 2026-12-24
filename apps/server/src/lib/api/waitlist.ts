import { z } from 'zod'

import type { ApiOperation } from './registry'

export const waitlistRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email()
    .max(254)
    .describe('Address to write to when there is a spot.'),
  useCase: z
    .string()
    .trim()
    .max(500)
    .optional()
    .describe('Optional: what the person would hand to their AI team.'),
})

const waitlistResponseSchema = z.object({
  ok: z.literal(true).describe('The address is on the list, whether or not it already was.'),
})

export const waitlistApiOperations = [
  {
    operationId: 'waitlist.join',
    method: 'post',
    path: '/waitlist',
    tags: ['Waitlist'],
    summary: 'Join the Ngertiin waitlist',
    description:
      'Public, unauthenticated. Records interest only and grants no access. An address that ' +
      'already joined gets the same response. Rate limited per client; 429 means retry later.',
    auth: 'none',
    requestSchema: waitlistRequestSchema,
    responseSchema: waitlistResponseSchema,
  },
] as const satisfies readonly ApiOperation[]
