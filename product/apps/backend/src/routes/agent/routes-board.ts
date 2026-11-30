import { z } from 'zod'

import { changeBoardCard, createBoardCard, listBoard } from '@/lib/agent/workspace-board'
import {
  boardCardId,
  boardCommand,
  boardResume,
  newBoardCard,
} from '@/lib/agent/workspace-board-contracts'
import { AppError } from '@/lib/errors'
import { tokenTeamScope } from '@/lib/identity/token-team-scope'
import { zv } from '@/lib/validate'

import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

async function boardScope(c: Context<{ Variables: AuthVariables }>) {
  if (tokenTeamScope())
    throw new AppError(403, 'board_account_required', 'The Board requires an account session')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  if (!teamId) throw new AppError(400, 'team_required', 'Choose a Team to open its Board')
  return { teamId, ownerId: c.get('userId') }
}

const cardParams = z.object({ cardId: boardCardId })

agent.get('/board', async (c) => c.json(await listBoard(await boardScope(c))))
agent.post('/board', zv('json', newBoardCard), async (c) =>
  c.json(await createBoardCard(await boardScope(c), c.req.valid('json')), 201),
)

for (const action of ['start', 'stop'] as const) {
  agent.post(
    `/board/:cardId/${action}`,
    zv('param', cardParams),
    zv('json', boardCommand),
    async (c) =>
      c.json(
        await changeBoardCard(
          await boardScope(c),
          c.req.valid('param').cardId,
          c.req.valid('json').expected_revision,
          action,
        ),
      ),
  )
}

agent.post('/board/:cardId/resume', zv('param', cardParams), zv('json', boardResume), async (c) => {
  const { expected_revision, information } = c.req.valid('json')
  return c.json(
    await changeBoardCard(
      await boardScope(c),
      c.req.valid('param').cardId,
      expected_revision,
      'resume',
      information,
    ),
  )
})
