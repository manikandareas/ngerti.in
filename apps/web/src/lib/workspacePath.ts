import { withQuery } from '../workspace-request.ts'

export const pathFor = (
  teamId: string,
  sessionId: string,
  endpoint: string,
  query: Record<string, string | undefined> = {},
) =>
  withQuery(`/agent/conversations/${encodeURIComponent(sessionId)}/project-workspace/${endpoint}`, {
    teamId,
    ...query,
  })
