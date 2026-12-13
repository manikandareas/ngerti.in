import { listChannelAgents } from '@/lib/agent/db/channel-agents'
import { isChannel } from '@/lib/agent/db/channels'
import { withPresence } from '@/lib/agent/channel-agent-presence'
import { AppError } from '@/lib/errors'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'
import type { AgentConversation } from '@/lib/agent/db'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export const MAX_TITLE_LENGTH = 200
// A chat message, not a document.
export const MAX_MESSAGE_LENGTH = 20_000

type Body = Record<string, unknown>

export async function readBody(c: Context): Promise<Body> {
  return (await c.req.json().catch(() => ({}))) as Body
}

export async function requireTeam(c: Context<{ Variables: AuthVariables }>, body: Body = {}) {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.teamId))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')

  return teamId
}

export function requireText(value: unknown, name: string, max: number): string {
  const text = typeof value === 'string' ? value.trim() : ''

  if (!text || text.length > max)
    throw new AppError(400, 'invalid_request', `${name} must be 1 to ${String(max)} characters`)

  return text
}

export function channelOrNotFound(conversation: AgentConversation | null): AgentConversation {
  if (!conversation || !isChannel(conversation))
    throw new AppError(404, 'not_found', 'Channel not found')

  return conversation
}

export async function agentsResponse(channel: AgentConversation | null) {
  const found = channelOrNotFound(channel)

  return { agents: await withPresence(found.teamId, await listChannelAgents(found)) }
}
