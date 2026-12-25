import { Hono } from 'hono'

import { deletionInput, exportInput } from '@/lib/api/cloud-exit'
import { deletePrivateComputer } from '@/lib/cloud-compute/exit/deletion'
import { createPrivateExport, downloadPrivateExport } from '@/lib/cloud-compute/exit/exports'
import { unavailable } from '@/lib/entitlements/scope'
import { requireRecentVerification } from '@/lib/identity/step-up'
import { isCloud } from '@/lib/instance/cloud'
import { zv } from '@/lib/validate'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const key = (c: Context<Env>) => c.req.header('Idempotency-Key') ?? ''

// Only the person's own sign-in. CLI tokens and agent runs carry no session.
// Checked per route, because this router shares its mount with other Cloud routes.
function signedIn(c: Context<Env>) {
  const sessionId = c.get('sessionId')

  c.header('Cache-Control', 'private, no-store')
  if (!isCloud() || !sessionId || c.get('cliToken')) throw unavailable()

  return { sessionId, member: { teamId: c.get('teamId'), userId: c.get('userId') } }
}

async function verified(c: Context<Env>) {
  const actor = signedIn(c)

  await requireRecentVerification(actor.member.userId, actor.sessionId, true)

  return actor
}

export const cloudExitRoutes = new Hono<Env>()

cloudExitRoutes.post('/exports', zv('json', exportInput), async (c) => {
  const { member, sessionId } = await verified(c)

  return c.json(await createPrivateExport(member, sessionId, key(c), c.req.valid('json')))
})
cloudExitRoutes.get('/exports/:id/download', async (c) => {
  const { member, sessionId } = signedIn(c)
  const body = await downloadPrivateExport(member, sessionId, c.req.param('id'), c.req.raw.signal)

  return new Response(body, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="ngertiin-private-export.zip"',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
    },
  })
})
cloudExitRoutes.post('/deletions', zv('json', deletionInput), async (c) => {
  const { member } = await verified(c)
  const { computerId, generation } = c.req.valid('json')

  return c.json(await deletePrivateComputer(member, key(c), { computerId, generation }))
})
