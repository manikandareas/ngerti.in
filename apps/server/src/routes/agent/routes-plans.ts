import { assertPlanAccess, getPlan } from '@/lib/agent/plans'
import { planGetOperation } from '@/lib/api/plans'
import { AppError } from '@/lib/errors'

import { defineAgentApiRoute } from './api-route'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

// Historical transcript rendering only. New approvals belong in Inbox.
defineAgentApiRoute(planGetOperation, async (c, { path }) => {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const plan = await getPlan(path.planId, { teamId, userId })

  if (!plan) throw new AppError(404, 'not_found', 'Plan not found')
  await assertPlanAccess(plan, userId, 'read')

  return c.json(plan)
})
