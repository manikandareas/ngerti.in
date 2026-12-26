import { z } from 'zod'

// This is the complete private write surface. Keep free-form text, arbitrary
// selectors and identity mutation out of both the protocol and the audit log.
export const objectId = z.string().regex(/^[a-f0-9]{24}$/)
const address = z.string().email().max(254).toLowerCase()
const uuid = z.string().uuid()
const revision = z.number().int().min(0).safe()
const service = z.enum(['all', 'enrollment', 'provisioning', 'ai'])

export const otp = z.string().regex(/^\d{6}$/)
export const reference = z.string().regex(/^(NG-[A-F0-9]{16}|OPS-\d{4,12})$/)
const reason = z.enum([
  'customer_request',
  'trial',
  'meter_error',
  'capacity',
  'safety',
  'maintenance',
  'verified',
  'investigation',
])
const team = { teamId: objectId }
const machine = { ...team, allocationId: uuid, generation: revision.positive() }
const confirmed = { reconciled: z.literal(true) }

export const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('activate_trial'), ...team, invitationId: uuid }).strict(),
  z.object({ action: z.literal('invite'), email: address }).strict(),
  z.object({ action: z.literal('resend_invite'), email: address, invitationId: uuid }).strict(),
  z.object({ action: z.literal('revoke_invite'), email: address, invitationId: uuid }).strict(),
  z.object({ action: z.literal('stop'), service, teamId: objectId.optional() }).strict(),
  z
    .object({
      action: z.literal('reopen'),
      service,
      teamId: objectId.optional(),
      stopId: uuid,
      ...confirmed,
    })
    .strict(),
  z
    .object({
      action: z.literal('suspend'),
      ...team,
      userId: objectId.optional(),
      hours: revision.min(1).max(720),
    })
    .strict(),
  z
    .object({ action: z.literal('restore'), ...team, userId: objectId.optional(), ...confirmed })
    .strict(),
  z
    .object({
      action: z.literal('grant'),
      ...team,
      userId: objectId,
      contactId: objectId,
      accountRevision: revision,
      credits: revision,
      seconds: revision,
      days: revision.min(1).max(31),
    })
    .strict(),
  z
    .object({
      action: z.literal('reverse'),
      ...team,
      debitId: uuid,
      bucketRevision: revision,
      amount: revision.positive(),
    })
    .strict(),
  z.object({ action: z.literal('limits'), ...team, credits: revision, seconds: revision }).strict(),
  z.object({ action: z.literal('pause'), ...machine }).strict(),
  z.object({ action: z.literal('quarantine'), ...machine }).strict(),
  z.object({ action: z.literal('release'), ...machine, ...confirmed }).strict(),
  z
    .object({ action: z.literal('drain'), ...machine, worker: z.string().regex(/^[a-f0-9]{64}$/) })
    .strict(),
  z.object({ action: z.literal('flag'), ...team, entryId: uuid }).strict(),
  z.object({ action: z.literal('rotation'), model: z.literal('flash-v1') }).strict(),
  z
    .object({
      action: z.literal('incident'),
      teamId: objectId.optional(),
      ref: reference,
      caseRevision: revision,
      state: z.enum(['acknowledged', 'resolved']),
      next: z.enum([
        'resume_next_run',
        'review_balance',
        'monitor',
        'contact_customer',
        'reconciled',
      ]),
    })
    .strict(),
  z.object({ action: z.literal('revoke'), ref: uuid }).strict(),
])
export const actionInput = z
  .object({ command, revision, caseRef: reference, reason, code: otp.optional() })
  .strict()
export const readInput = z
  .object({
    teamId: objectId.optional(),
    lookup: z.union([objectId, z.string().email().max(254), reference]).optional(),
    days: z.union([z.literal(7), z.literal(14), z.literal(30)]).default(14),
    caseState: z.enum(['active', 'resolved', 'all']).optional(),
    waitlist: z.object({ after: address.optional() }).strict().optional(),
    beforeCase: z.object({ at: z.string().datetime(), ref: reference }).strict().optional(),
    auditAction: z
      .string()
      .regex(/^[a-z_]{2,36}$/)
      .optional(),
    auditCase: reference.optional(),
    before: z.object({ at: z.string().datetime(), id: uuid }).strict().optional(),
  })
  .strict()
  .refine((q) => !q.waitlist || (!q.teamId && !q.lookup))
export type Command = z.infer<typeof command>
export type ActionInput = z.infer<typeof actionInput>
export type Query = z.input<typeof readInput>
export type Service = z.infer<typeof service>
export type ActionResult = { id: string; revision: number }
export type * from './projections'
