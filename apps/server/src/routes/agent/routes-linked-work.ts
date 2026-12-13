import { z } from 'zod'
import { controlReview } from '@/lib/agent/work-review'
import { getReadableConversation } from '@/lib/agent/db'
import { linkedWorkPage } from '@/lib/agent/work-feed'
import { AppError } from '@/lib/errors'
import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

agent.get('/conversations/:sessionId/work', async (c) => {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const origin = await getReadableConversation(c.req.param('sessionId'), userId, teamId)

  if (!origin) throw new AppError(404, 'not_found', 'Conversation not found.')
  c.header('Cache-Control', 'private, no-store')

  const cursor = c.req.query('cursor')

  if (cursor !== undefined && cursor !== 'latest' && !/^[a-f0-9]{64}$/.test(cursor))
    throw new AppError(400, 'invalid_cursor', 'Select a valid page of linked tasks.')
  const page = await linkedWorkPage(origin, userId, cursor === 'latest' ? undefined : cursor)

  return c.json(cursor ? page : page.items)
})

const reviewChange = z
  .object({
    version: z.number().int().positive(),
    action: z.enum(['pause', 'resume', 'cancel', 'take_over']),
  })
  .strict()

agent.post('/conversations/:sessionId/work/:id/review', async (c) => {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const originId = c.req.param('sessionId')
  const value = reviewChange.safeParse(await c.req.json().catch(() => null))

  if (!teamId || !(await getReadableConversation(originId, userId, teamId)))
    throw new AppError(404, 'not_found', 'Conversation not found.')
  if (!value.success) throw new AppError(400, 'invalid_review', 'Select a current review action.')

  return c.json(
    await controlReview(
      userId,
      teamId,
      originId,
      c.req.param('id'),
      value.data.version,
      value.data.action,
    ),
  )
})
