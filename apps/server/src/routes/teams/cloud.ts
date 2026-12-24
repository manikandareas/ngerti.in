import { Hono } from 'hono'

import { accessInput, decisionInput, noticeInput, usageQuery } from '@/lib/api/cloud'
import { decideSeat, pendingRequests, requestSeat } from '@/lib/entitlements/requests'
import { unavailable } from '@/lib/entitlements/scope'
import { cloudSummary, cloudUsage } from '@/lib/entitlements/summary'
import { isCloud } from '@/lib/instance/cloud'
import { cloudActivity } from '@/lib/managed-ai/activity'
import { decideManagedNotice } from '@/lib/managed-ai/consent'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }
const member = (c: Context<Env>) => ({ teamId: c.get('teamId'), userId: c.get('userId') })
const key = (c: Context<Env>) => c.req.header('Idempotency-Key') ?? ''

export const cloudRoutes = new Hono<Env>()

cloudRoutes.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  const personalRead = c.get('cliToken')?.kind === 'personal' && c.req.method === 'GET'

  if (!isCloud() || (!c.get('sessionId') && !personalRead)) throw unavailable()
  await next()
})

cloudRoutes.get('/activity', zv('query', usageQuery), async (c) => {
  const { periodId, cursor } = c.req.valid('query')

  return c.json(await cloudActivity(member(c), periodId, cursor))
})
cloudRoutes.post('/ai-consent', zv('json', noticeInput), async (c) =>
  c.json(await decideManagedNotice(member(c), key(c), c.req.valid('json'))),
)
cloudRoutes.get('/summary', async (c) => c.json(await cloudSummary(member(c))))
cloudRoutes.get('/usage', zv('query', usageQuery), async (c) => {
  const { periodId, cursor } = c.req.valid('query')

  return c.json(await cloudUsage(member(c), periodId, cursor))
})
cloudRoutes.get('/access-requests', requireTeamRole('ADMINISTRATOR'), async (c) =>
  c.json(await pendingRequests(member(c))),
)
cloudRoutes.post('/access-requests', zv('json', accessInput), async (c) =>
  c.json(await requestSeat(member(c), key(c), c.req.valid('json').revision)),
)
cloudRoutes.post(
  '/access-requests/:id/decision',
  requireTeamRole('ADMINISTRATOR'),
  zv('json', decisionInput),
  async (c) => {
    const { revision, accept } = c.req.valid('json')

    return c.json(await decideSeat(member(c), key(c), c.req.param('id'), revision, accept))
  },
)
