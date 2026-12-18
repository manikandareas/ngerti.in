import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { pendingAccess } from '@/lib/website-credentials/access'
import {
  changeCredential,
  commitCredential,
  listCredentials,
  stageCredential,
} from '@/lib/website-credentials/credentials'
import { claim, decide } from '@/lib/website-credentials/decisions'
import {
  checkOperation,
  nativeWork,
  receiveOutcome,
  resumeWebsiteWork,
} from '@/lib/website-credentials/delivery'
import { syncDevice } from '@/lib/website-credentials/device'
import { activity, reportUrl, requests } from '@/lib/website-credentials/store'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Scope = { Variables: TeamAuthVariables }
const owner = (c: Context<Scope>) => ({ userId: c.get('userId'), teamId: c.get('teamId') })
const id = z.string().uuid()
const proof = id
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const version = z.number().int().positive()
const revision = z.object({ revision: version }).strict()
const item = z.object({ id, version, slot: id }).strict()
const loginUrl = z.string().min(1).max(2048)
const edit = z
  .object({
    proof,
    name: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[^\p{Cc}\p{Cf}]+$/u),
    loginUrl,
    maskedUsername: z.string().regex(/^(?:[\p{L}\p{N}]?•••(?:@[a-z0-9.-]{1,100})?|\*{3})$/iu),
    id: id.optional(),
    revision: version.optional(),
  })
  .strict()
  .refine((value) => Boolean(value.id) === Boolean(value.revision))
const sync = z
  .object({
    proof,
    state: z.enum(['ready', 'locked', 'unavailable']),
    portal: z.object({ loginUrl, document: digest }).strict().optional(),
    removed: z.array(item).max(16).optional(),
    inspected: z
      .array(item.extend({ present: z.boolean() }))
      .max(24)
      .optional(),
  })
  .strict()
const operation = z.object({ proof, operationId: id }).strict()
const days = z.number().int().min(0).max(31)
const receipt = operation.extend({
  result: z.discriminatedUnion('status', [
    z
      .object({
        status: z.literal('completed'),
        report: z
          .object({
            year: z.number().int().min(2000).max(2100),
            month: z.number().int().min(1).max(12),
            presentDays: days,
            absentDays: days,
          })
          .strict()
          .refine((r) => r.presentDays + r.absentDays <= 31),
      })
      .strict(),
    z.object({ status: z.enum(['failed', 'unknown', 'verification_required']) }).strict(),
  ]),
})

// Reject unexpected fields without returning paths, rejected values, or the request body.
async function read<T>(c: Context<Scope>, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null))

  if (!parsed.success)
    throw new AppError(400, 'invalid_request', 'Invalid website sign-in request.')

  return parsed.data
}

function privateRoutes() {
  const routes = new Hono<Scope>()

  routes.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (!c.get('sessionId') || c.get('cliToken') || c.get('previewConversationOwnerUserId')) {
      throw new AppError(403, 'session_required', 'Sign in to manage website logins.')
    }
    await next()
  })

  return routes
}

export const websiteCredentials = privateRoutes()
export const credentialAccess = privateRoutes()

websiteCredentials.get('/', async (c) =>
  c.json({
    credentials: await listCredentials(owner(c), c.req.query('q') ?? ''),
  }),
)

async function history(c: Context<Scope>, filterId?: string, limit = 100) {
  const entries = await activity()
    .find({ ...owner(c), ...(filterId ? { credentialId: filterId } : {}) })
    .sort({ at: -1 })
    .limit(limit)
    .toArray()

  // No free text, workspace counts, login destinations, or account identifiers.
  return entries.map(
    ({ _id, action, at, credentialId, requestId, operationId, botId, workId }) => ({
      id: _id,
      action,
      at,
      credentialId,
      requestId,
      operationId,
      botId,
      workId,
    }),
  )
}

websiteCredentials.get('/activity', async (c) => {
  const reports = await requests()
    .find(
      {
        ...owner(c),
        status: 'completed',
        report: { $exists: true },
        stopRequestedAt: { $exists: false },
      },
      { projection: { report: 1, finishedAt: 1 } },
    )
    .sort({ finishedAt: -1 })
    .limit(10)
    .toArray()

  return c.json({
    events: await history(c),
    reports: reports.map((r) => ({ id: r._id, report: r.report, at: r.finishedAt })),
  })
})
websiteCredentials.get('/activity/export', async (c) =>
  c.json({ events: await history(c, undefined, 0) }),
)
websiteCredentials.get('/:id/activity', async (c) =>
  c.json({ events: await history(c, c.req.param('id')) }),
)

websiteCredentials.post('/sync', async (c) => {
  const input = await read(c, sync)
  const device = await syncDevice(owner(c), c.get('sessionId')!, input)

  return c.json({ ...device, ...(await nativeWork(owner(c), device.deviceId)) })
})
websiteCredentials.post('/stage', async (c) =>
  c.json(await stageCredential(owner(c), await read(c, edit))),
)
websiteCredentials.post('/commit', async (c) => {
  const data = await read(c, z.object({ proof, item }).strict())

  await commitCredential(owner(c), data.proof, data.item)

  return c.json({ ok: true })
})
for (const action of ['disable', 'enable'] as const) {
  websiteCredentials.post(`/:id/${action}`, async (c) => {
    const expected = await read(c, revision)

    await changeCredential(owner(c), c.req.param('id'), expected.revision, action)

    return c.json({ ok: true })
  })
}
websiteCredentials.delete('/:id', async (c) => {
  const expected = await read(c, revision)

  await changeCredential(owner(c), c.req.param('id'), expected.revision, 'delete')

  return c.json({ ok: true })
})

credentialAccess.get('/', async (c) => {
  const enabled = Boolean(reportUrl())

  return c.json({ enabled, requests: enabled ? await pendingAccess(owner(c)) : [] })
})

credentialAccess.post('/:id/approve', async (c) => {
  const selection = await read(
    c,
    revision.extend({ credentialId: id, version, credentialRevision: version }),
  )

  await decide(owner(c), c.req.param('id'), { action: 'approve', ...selection })

  return c.json({ ok: true })
})
for (const action of ['deny', 'manual', 'cancel'] as const) {
  credentialAccess.post(`/:id/${action}`, async (c) => {
    const expected = await read(c, revision)
    const requestId = c.req.param('id')

    await decide(owner(c), requestId, { action, ...expected })
    // Queue failure is retried by the recovery worker. The owner's decision stands.
    await resumeWebsiteWork(requestId).catch(() => undefined)

    return c.json({ ok: true })
  })
}
credentialAccess.post('/:id/claim', async (c) => {
  const data = await read(c, z.object({ proof, contextId: digest, document: digest }).strict())

  return c.json(await claim(owner(c), c.get('sessionId')!, c.req.param('id'), data))
})
credentialAccess.post('/:id/check', async (c) => {
  const data = await read(c, operation)

  return c.json(
    await checkOperation(
      owner(c),
      c.get('sessionId')!,
      data.proof,
      c.req.param('id'),
      data.operationId,
    ),
  )
})
credentialAccess.post('/:id/receipt', async (c) => {
  const data = await read(c, receipt)
  const requestId = c.req.param('id')

  await receiveOutcome(owner(c), data.proof, requestId, data.operationId, data.result)
  await resumeWebsiteWork(requestId).catch(() => undefined)

  return c.json({ ok: true })
})
