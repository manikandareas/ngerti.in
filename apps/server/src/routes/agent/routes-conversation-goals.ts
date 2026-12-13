import { getReadableConversation } from '@/lib/agent/db'
import {
  assignGroupGoal,
  controlWorkspaceGoal,
  goalAssignmentInput,
  goalControlInput,
  listTeamGoals,
  listWorkspaceGoals,
} from '@/lib/agent/workspace-goals'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

async function goalScope(c: Context<{ Variables: AuthVariables }>) {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const sessionId = c.req.param('sessionId') ?? ''
  const viewerId = c.get('userId')
  const conversation = await getReadableConversation(sessionId, viewerId, teamId)

  if (!teamId || !conversation || conversation.teamId !== teamId)
    throw new AppError(404, 'not_found', 'Conversation not found')

  return { viewerId, scope: { teamId, sessionId, ownerId: conversation.userId } }
}

agent.get('/goals', async (c) => {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(404, 'not_found', 'Team not found')

  return c.json({ goals: await listTeamGoals(teamId, c.get('userId')) })
})

agent.get('/conversations/:sessionId/goals', async (c) => {
  const { scope, viewerId } = await goalScope(c)

  return c.json({ goals: await listWorkspaceGoals(scope), canManage: viewerId === scope.ownerId })
})

agent.patch('/conversations/:sessionId/goals/:goalId', zv('json', goalControlInput), async (c) => {
  const { scope, viewerId } = await goalScope(c)

  if (scope.ownerId !== viewerId)
    throw new AppError(403, 'forbidden', 'Only the conversation owner can change a Goal')

  return c.json(await controlWorkspaceGoal(scope, c.req.param('goalId'), c.req.valid('json')))
})

agent.patch(
  '/conversations/:sessionId/goals/:goalId/coordinator',
  zv('json', goalAssignmentInput),
  async (c) => {
    const { scope, viewerId } = await goalScope(c)

    if (scope.ownerId !== viewerId)
      throw new AppError(
        403,
        'forbidden',
        'Only the Group Chat owner can assign a Goal coordinator',
      )

    return c.json(await assignGroupGoal(scope, c.req.param('goalId'), c.req.valid('json')))
  },
)
