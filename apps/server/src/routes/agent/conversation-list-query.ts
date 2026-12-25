import { projectId as projectIdSchema } from '@/lib/agent/projects/contracts'
import { requireProject } from '@/lib/agent/projects/store'
import { AppError } from '@/lib/errors'
import { isTeamIdShape } from '@/lib/team-id'

import { parseArchivedParam, parseSortParam } from './conversations-list-params'
import { parseTriggerIdsParam } from './conversations-trigger-param'

import type { getConversations } from '@/lib/agent/db'

function validScope(value?: string) {
  if (value === undefined) return
  if (value === 'mine' || value === 'team' || value === 'shared') return value
  throw new AppError(400, 'invalid_request', "scope must be 'mine', 'team' or 'shared'")
}

function pageLimit(value?: string) {
  if (value === undefined) return
  const limit = Number(value)

  if (!Number.isFinite(limit)) throw new AppError(400, 'invalid_request', 'limit must be a number')

  return Math.max(1, Math.min(100, Math.trunc(limit)))
}

function text(value?: string) {
  const clean = value?.trim()

  if (!clean) return

  return clean
}

type Options = NonNullable<Parameters<typeof getConversations>[1]>
export async function conversationListQuery(
  userId: string,
  teamId: string,
  query: (key: string) => string | undefined,
): Promise<Options> {
  const scope = validScope(query('scope'))
  const ownerId = text(query('ownerId'))

  if (ownerId && !isTeamIdShape(ownerId))
    throw new AppError(400, 'invalid_request', 'ownerId must be a valid user id')
  const projectId = query('projectId')

  if (projectId !== undefined) {
    if (
      !projectIdSchema.safeParse(projectId).success ||
      (scope && scope !== 'mine') ||
      (ownerId && ownerId !== userId)
    )
      throw new AppError(400, 'invalid_request', 'Choose one of your projects.')
    await requireProject({ teamId, ownerId: userId }, projectId)
  }
  const archived = parseArchivedParam(query('archived'))
  const sort = parseSortParam(query('sort'), archived)
  const triggerIds = parseTriggerIdsParam(query('triggerId'))

  return {
    limit: pageLimit(query('limit')),
    cursor: query('cursor'),
    teamId,
    scope,
    ownerId,
    search: text(query('search'))?.slice(0, 200),
    projectId,
    archived,
    sort,
    ...(triggerIds ? { triggerIds } : {}),
    ...filters(query),
    withParents: !projectId,
  }
}
function filters(query: (key: string) => string | undefined) {
  return {
    ...(query('pendingDecision') === 'true' ? { pendingDecision: true } : {}),
    ...(query('includeOnboarding') === 'true' ? { includeOnboarding: true } : {}),
    ...(query('kind') === 'channel' ? { channels: true } : {}),
    ...(query('bots') === 'true' ? { bots: true } : {}),
  }
}
