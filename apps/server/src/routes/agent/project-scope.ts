import { z } from 'zod'
import { projectId } from '@/lib/agent/projects/contracts'
import { AppError } from '@/lib/errors'
import { tokenTeamScope } from '@/lib/identity/token-team-scope'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export async function projectScope(c: Context<{ Variables: AuthVariables }>) {
  if (tokenTeamScope())
    throw new AppError(
      403,
      'project_account_required',
      'Project management requires an account session.',
    )
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(400, 'team_required', 'Choose a Team to open its projects.')

  return { teamId, ownerId: c.get('userId') }
}

export const params = z.object({ projectId })

export const taskParams = z.object({ sessionId: z.string().min(1).max(200) })

export const operationParams = z.object({
  operationId: projectId.or(z.string().regex(/^[a-f0-9]{64}$/)),
})
