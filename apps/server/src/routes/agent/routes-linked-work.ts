import { z } from 'zod'
import { stopAgentThread } from '@/lib/agent/thread-stop'
import { currentChatWork } from '@/lib/agent/work-chat'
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

agent.post('/conversations/:sessionId/work/:id/stop', async (c) => {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const originId = c.req.param('sessionId')
  const value = z
    .object({ streamId: z.string().min(1).max(160).optional() })
    .strict()
    .safeParse(await c.req.json().catch(() => null))

  if (!value.success) throw new AppError(400, 'invalid_request', 'Select a current run.')
  if (!c.get('sessionId') || !teamId || !(await getReadableConversation(originId, userId, teamId)))
    throw new AppError(404, 'not_found', 'Conversation not found.')
  const { link, privateChat, task } = await currentChatWork(
    userId,
    teamId,
    originId,
    c.req.param('id'),
  )

  if (!privateChat || !task.delegation?.flow)
    throw new AppError(403, 'work_unavailable', 'Open the Task to manage this work.')

  return c.json(
    await stopAgentThread(
      { userId, teamId, sessionId: link.sourceId, locale: 'en' },
      link.targetId,
      { linkId: link._id, streamId: value.data.streamId },
    ),
  )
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
