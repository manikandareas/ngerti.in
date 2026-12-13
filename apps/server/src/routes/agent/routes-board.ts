import { z } from 'zod'

import {
  addBoardComment,
  changeBoardCard,
  createBoard,
  createBoardCard,
  createBoardColumn,
  deleteBoardCard,
  deleteBoardColumn,
  getBoardCardDetail,
  getBoardDetail,
  getBoardTrayActivity,
  listBoardComments,
  listBoards,
  moveBoardCard,
  reorderBoardColumns,
  updateBoard,
  updateBoardCard,
  updateBoardColumn,
} from '@/lib/agent/workspace-board'
import {
  boardCardId,
  boardColumnIdSchema,
  boardCommand,
  boardIdSchema,
  boardResume,
  deleteBoardColumnSchema,
  moveBoardCardSchema,
  newBoardCard,
  newBoardColumnSchema,
  newBoardCommentSchema,
  newBoardSchema,
  reorderBoardColumnsSchema,
  updateBoardCardSchema,
  updateBoardColumnSchema,
  updateBoardSchema,
} from '@/lib/agent/workspace-board-contracts'
import { dispatchBoardCommentMentions } from '@/lib/agent/workspace-board-scheduler'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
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
  const ownerId = c.get('userId')
  const membership = await getTeamMembership(ownerId, teamId)

  if (!membership) throw new AppError(403, 'forbidden', 'You are not a member of this Team')

  return { teamId, ownerId, teamRole: membership.role }
}

const boardParams = z.object({ boardId: boardIdSchema })
const columnParams = z.object({ boardId: boardIdSchema, columnId: boardColumnIdSchema })
const cardParams = z.object({ boardId: boardIdSchema, cardId: boardCardId })

// ---- Multi-Board Endpoints ----
agent.get('/boards', async (c) => c.json(await listBoards(await boardScope(c))))
agent.get('/boards/activity', async (c) => c.json(await getBoardTrayActivity(await boardScope(c))))
agent.post('/boards', zv('json', newBoardSchema), async (c) =>
  c.json(await createBoard(await boardScope(c), c.req.valid('json')), 201),
)
agent.get('/boards/:boardId', zv('param', boardParams), async (c) =>
  c.json(await getBoardDetail(await boardScope(c), c.req.valid('param').boardId)),
)
agent.patch('/boards/:boardId', zv('param', boardParams), zv('json', updateBoardSchema), async (c) =>
  c.json(
    await updateBoard(await boardScope(c), c.req.valid('param').boardId, c.req.valid('json')),
  ),
)

// ---- Dynamic Columns ----
agent.post(
  '/boards/:boardId/columns',
  zv('param', boardParams),
  zv('json', newBoardColumnSchema),
  async (c) =>
    c.json(
      await createBoardColumn(
        await boardScope(c),
        c.req.valid('param').boardId,
        c.req.valid('json'),
      ),
      201,
    ),
)
agent.post(
  '/boards/:boardId/columns/reorder',
  zv('param', boardParams),
  zv('json', reorderBoardColumnsSchema),
  async (c) =>
    c.json({
      columns: await reorderBoardColumns(
        await boardScope(c),
        c.req.valid('param').boardId,
        c.req.valid('json').column_ids,
      ),
    }),
)
agent.patch(
  '/boards/:boardId/columns/:columnId',
  zv('param', columnParams),
  zv('json', updateBoardColumnSchema),
  async (c) => {
    const { boardId, columnId } = c.req.valid('param')

    return c.json(
      await updateBoardColumn(await boardScope(c), boardId, columnId, c.req.valid('json')),
    )
  },
)
agent.delete('/boards/:boardId/columns/:columnId', zv('param', columnParams), async (c) => {
  const { boardId, columnId } = c.req.valid('param')
  const raw = await c.req.text()
  let parsed: z.infer<typeof deleteBoardColumnSchema> = {}

  if (raw.trim()) {
    let json: unknown

    try {
      json = JSON.parse(raw)
    } catch {
      throw new AppError(400, 'invalid_json', 'Request body must be valid JSON')
    }
    const result = deleteBoardColumnSchema.safeParse(json)

    if (!result.success) {
      throw new AppError(400, 'invalid_request', result.error.issues[0]?.message ?? 'Invalid body')
    }
    parsed = result.data
  }

  return c.json(await deleteBoardColumn(await boardScope(c), boardId, columnId, parsed.target_column_id))
})

// ---- Cards (Tickets) ----
agent.post(
  '/boards/:boardId/cards',
  zv('param', boardParams),
  zv('json', newBoardCard),
  async (c) =>
    c.json(
      await createBoardCard(
        await boardScope(c),
        c.req.valid('param').boardId,
        c.req.valid('json'),
      ),
      201,
    ),
)
agent.get('/boards/:boardId/cards/:cardId', zv('param', cardParams), async (c) => {
  const { boardId, cardId } = c.req.valid('param')

  return c.json(await getBoardCardDetail(await boardScope(c), boardId, cardId))
})
agent.patch(
  '/boards/:boardId/cards/:cardId',
  zv('param', cardParams),
  zv('json', updateBoardCardSchema),
  async (c) => {
    const { boardId, cardId } = c.req.valid('param')

    return c.json(
      await updateBoardCard(await boardScope(c), boardId, cardId, c.req.valid('json')),
    )
  },
)
agent.post(
  '/boards/:boardId/cards/:cardId/move',
  zv('param', cardParams),
  zv('json', moveBoardCardSchema),
  async (c) => {
    const { boardId, cardId } = c.req.valid('param')

    return c.json(await moveBoardCard(await boardScope(c), boardId, cardId, c.req.valid('json')))
  },
)
agent.delete('/boards/:boardId/cards/:cardId', zv('param', cardParams), async (c) => {
  const { boardId, cardId } = c.req.valid('param')

  return c.json(await deleteBoardCard(await boardScope(c), boardId, cardId))
})

for (const action of ['start', 'stop'] as const) {
  agent.post(
    `/boards/:boardId/cards/:cardId/${action}`,
    zv('param', cardParams),
    zv('json', boardCommand),
    async (c) => {
      const { boardId, cardId } = c.req.valid('param')

      return c.json(
        await changeBoardCard(
          await boardScope(c),
          boardId,
          cardId,
          c.req.valid('json').expected_revision,
          action,
        ),
      )
    },
  )
}

agent.post(
  '/boards/:boardId/cards/:cardId/resume',
  zv('param', cardParams),
  zv('json', boardResume),
  async (c) => {
    const { boardId, cardId } = c.req.valid('param')
    const { expected_revision, information } = c.req.valid('json')

    return c.json(
      await changeBoardCard(
        await boardScope(c),
        boardId,
        cardId,
        expected_revision,
        'resume',
        information,
      ),
    )
  },
)

// ---- Ticket Comments ----
agent.get('/boards/:boardId/cards/:cardId/comments', zv('param', cardParams), async (c) => {
  const { boardId, cardId } = c.req.valid('param')

  return c.json({ comments: await listBoardComments(await boardScope(c), boardId, cardId) })
})

agent.post(
  '/boards/:boardId/cards/:cardId/comments',
  zv('param', cardParams),
  zv('json', newBoardCommentSchema),
  async (c) => {
    const scope = await boardScope(c)
    const { boardId, cardId } = c.req.valid('param')
    const input = c.req.valid('json')
    const result = await addBoardComment(scope, boardId, cardId, input)

    if (result.mentionedBotIds.length) {
      dispatchBoardCommentMentions({
        scope,
        card: result.card,
        authorName: result.comment.author_name,
        commentBody: input.body,
        mentionedBotIds: result.mentionedBotIds,
      })
    }

    return c.json({ comment: result.comment }, 201)
  },
)
