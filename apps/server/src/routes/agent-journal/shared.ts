import { agentConversations } from '@/lib/agent/db'
import { readsConversation } from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { canonicalize, sha256Hex } from '@/lib/journal'
import { normalizeComplianceTimestamp } from '@/lib/journal/compliance-export'

import type { AgentConversation } from '@/lib/agent/db'

export const MAX_EVENTS = 5000
export const LIST_MAX_EVENTS = 100
export const LIST_MAX_CONVERSATIONS = 50
export const EXPORT_MAX_SESSIONS = 250
export const EXPORT_MAX_AGENT_EVENTS = 100_000
export const EXPORT_MAX_RESOURCE_EVENTS = 10_000

// contentHot is the hash-exempt display copy; the server recomputes its hash
// against payload.contentHash on every read so every surface that shows it can
// mark items verified/divergent without client-side crypto.
function stableSerialize(value: unknown, alg: 'jcs' | 'json'): string {
  if (alg === 'jcs') {
    try {
      return canonicalize(value)
    } catch {
      /* fall through */
    }
  }

  return JSON.stringify(value) ?? String(value)
}

export function normalizeRangeTimestamp(label: string, value: string | undefined): string | null {
  try {
    return normalizeComplianceTimestamp(value ?? null)
  } catch {
    throw new AppError(400, 'invalid_request', `${label} must be an ISO-8601 timestamp`)
  }
}

export function contentMatches(contentHot: unknown, payload: unknown): boolean | null {
  const p = payload as { contentHash?: string; hashAlg?: 'jcs' | 'json' } | null

  if (!p || typeof p !== 'object' || typeof p.contentHash !== 'string') return null

  return sha256Hex(stableSerialize(contentHot, p.hashAlg ?? 'jcs')) === p.contentHash
}

// The audit trail of what agents did stays team-wide; what a private session
// was about does not, so its title is withheld from anyone it was not shared with.
export const JOURNAL_CONVERSATION_PROJECTION = {
  sessionId: 1,
  title: 1,
  userId: 1,
  teamId: 1,
  generalAccess: 1,
  participantIds: 1,
} as const

export function journalConversationTitle(conversation: AgentConversation, viewerId: string) {
  return readsConversation(conversation, viewerId)
    ? conversation.title || 'Untitled chat'
    : 'Private session'
}

export async function readableJournalConversations(
  conversations: AgentConversation[],
  viewerId: string,
  verifiedTeamId?: string,
) {
  const granted = conversations.filter((conversation) => readsConversation(conversation, viewerId))
  const memberships = new Set<string>(verifiedTeamId ? [verifiedTeamId] : [])

  if (!verifiedTeamId) {
    const teams = new Set(granted.flatMap(({ teamId }) => (teamId ? [teamId] : [])))

    for (const teamId of teams)
      if (await getTeamMembership(viewerId, teamId)) memberships.add(teamId)
  }

  return new Map(
    granted
      .filter(({ teamId }) => (teamId ? memberships.has(teamId) : !verifiedTeamId))
      .map((conversation) => [conversation.sessionId, conversation]),
  )
}

/** Withhold content if the current conversation and Team grants cannot be verified. */
export async function unreadableSessionIds(
  sessionIds: string[],
  viewerId: string,
  verifiedTeamId?: string,
) {
  if (sessionIds.length === 0) return new Set<string>()
  const docs = await agentConversations()
    .find({ sessionId: { $in: sessionIds } }, { projection: JOURNAL_CONVERSATION_PROJECTION })
    .toArray()

  const readable = await readableJournalConversations(docs, viewerId, verifiedTeamId)

  return new Set(sessionIds.filter((id) => !readable.has(id)))
}

/** An explicitly requested session answers like the transcript route: not found. */
export async function assertJournalSessionsReadable(
  sessionIds: string[],
  viewerId: string,
  verifiedTeamId?: string,
) {
  if ((await unreadableSessionIds(sessionIds, viewerId, verifiedTeamId)).size > 0)
    throw new AppError(404, 'not_found', 'Conversation not found')
}
