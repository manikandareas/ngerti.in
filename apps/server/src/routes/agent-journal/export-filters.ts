import { MUTATING_TOOL_NAMES } from '@/lib/agent/journal-capture'
import { AppError } from '@/lib/errors'
import { resolveVerifiedTeamId } from '@/routes/agent'
import { EXPORT_MAX_SESSIONS, normalizeRangeTimestamp } from '@/routes/agent-journal/shared'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export async function exportFilters(c: Context<{ Variables: AuthVariables }>) {
  const userId = c.get('userId')
  const scope = c.req.query('scope') === 'team' ? 'team' : 'mine'
  const requestedTeam = c.req.query('teamId')
  const teamId = await resolveVerifiedTeamId(c, requestedTeam)

  if (requestedTeam && !teamId) throw new AppError(403, 'forbidden', 'Team access is required')

  if (scope === 'team' && !teamId) {
    throw new AppError(400, 'invalid_request', 'scope=team requires a valid teamId')
  }

  const selected: Record<string, unknown> =
    scope === 'team'
      ? { 'actor.teamId': teamId }
      : { 'actor.userId': userId, ...(teamId ? { 'actor.teamId': teamId } : {}) }
  const filterUserId = c.req.query('userId')

  if (filterUserId) {
    if (scope !== 'team' && filterUserId !== userId) {
      throw new AppError(403, 'forbidden', 'userId filter requires scope=team')
    }
    selected['actor.userId'] = filterUserId
  }
  const requestedSessionId = c.req.query('sessionId')
  const requestedSessionIds = (c.req.query('sessionIds') ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)

  if (requestedSessionId && requestedSessionIds.length > 0) {
    throw new AppError(400, 'invalid_request', 'Use either sessionId or sessionIds, not both')
  }
  if (requestedSessionIds.length > EXPORT_MAX_SESSIONS) {
    throw new AppError(
      413,
      'compliance_export_too_large',
      `Select at most ${String(EXPORT_MAX_SESSIONS)} sessions per export`,
    )
  }
  const explicitSessionIds = requestedSessionId
    ? [requestedSessionId]
    : [...new Set(requestedSessionIds)]

  if (explicitSessionIds.length > 0) {
    selected.sessionId = { $in: explicitSessionIds }
  }

  const from = normalizeRangeTimestamp('from', c.req.query('from'))
  const to = normalizeRangeTimestamp('to', c.req.query('to'))

  if (from && to && from > to) {
    throw new AppError(400, 'invalid_request', 'from must be before to')
  }
  if (explicitSessionIds.length === 0 && (from || to)) {
    selected.ts = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) }
  }
  const mutationsOnly = c.req.query('mutationsOnly') === 'true'

  if (explicitSessionIds.length === 0 && mutationsOnly) {
    selected.type = 'tool_call_intent'
    selected['payload.toolName'] = { $in: [...MUTATING_TOOL_NAMES] }
  }

  return {
    userId,
    teamId,
    scope,
    selected,
    explicitSessionIds,
    filterUserId,
    from,
    to,
    mutationsOnly,
  } as const
}
