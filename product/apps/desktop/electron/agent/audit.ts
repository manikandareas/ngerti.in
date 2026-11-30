import { auditQuery } from '../../shared/audit-query.ts'

import { callJson, teamQuery } from './http'

import type {
  ComplianceExportBundle,
  SkillAuditEvent,
} from '../../../backend/src/lib/journal/compliance-export-types.ts'

export type { SkillAuditEvent } from '../../../backend/src/lib/journal/compliance-export-types.ts'

// Tamper-evident audit journal. Shapes mirror the backend's
// /agent-journal response; payload stays loosely typed because event payloads
// vary by event type and the timeline renders them defensively.
export type AgentJournalEvent = {
  kind?: 'agent'
  v: 1
  eventId: string
  seq: number
  ts: string
  type: string
  actor: { userId: string; teamId: string | null }
  session: {
    conversationId: string
    requestId: string | null
    streamId: string | null
    toolCallId: string | null
    modelId: string | null
  }
  payload: Record<string, unknown>
  payloadHash: string
  prevHash: string
  entryHash: string
  /** Hash-exempt display copy; verified server-side against payload.contentHash. */
  contentHot?: unknown
  contentVerified?: boolean | null
}

export type AgentAuditEvent = AgentJournalEvent | SkillAuditEvent

export type AgentJournalIntegrity = {
  chainOk: boolean
  violationCount: number
  violations: { seq: number; code: string; message: string }[]
  eventCount: number
  verifiedThroughSeq: number
  truncated: boolean
  headHash: string | null
  sealedThrough: number
  contentDivergenceCount: number
  level: 'violated' | 'live' | 'sealed' | 'anchored'
  lastAnchorAt: string | null
}

export type AgentJournalResponse = {
  sessionId: string
  events: AgentJournalEvent[]
  integrity: AgentJournalIntegrity
}

export async function getJournal(
  sessionId: string,
  teamId?: string,
): Promise<AgentJournalResponse> {
  return callJson<AgentJournalResponse>(
    'GET',
    `/agent-journal/${encodeURIComponent(sessionId)}${teamQuery(teamId)}`,
  )
}

// Cross-conversation audit listing.
export type AgentAuditListArgs = {
  scope?: 'mine' | 'team'
  teamId?: string
  userId?: string
  sessionId?: string
  sessionIds?: string[]
  mutationsOnly?: boolean
  from?: string
  to?: string
  cursor?: string
}

export type AgentAuditUser = { name: string; username: string; avatarURL: string }

export type AgentAuditConversationRow = {
  sessionId: string
  title: string
  ownerUserId: string | null
  lastTs: string
  firstTs: string
  eventCount: number
  mutationCount: number
  userIds: string[]
  /** Cheap seal-state approximation — full verification runs per conversation. */
  integrityLevel: 'live' | 'sealed' | 'anchored'
}

export type AgentAuditConversationsPage = {
  conversations: AgentAuditConversationRow[]
  users: Record<string, AgentAuditUser>
  nextCursor: string | null
}

export type AgentAuditEventsPage = {
  events: AgentAuditEvent[]
  conversations: Record<string, { title: string; ownerUserId?: string | null }>
  users: Record<string, AgentAuditUser>
  nextCursor: string | null
}

export type AgentComplianceIntegrity = {
  chainOk: boolean
  contentDivergenceCount: number
  eventCount: number
  verifiedThroughSeq: number
  headHash: string | null
  sealedThrough: number
  lastAnchorAt: string | null
  level: 'violated' | 'live' | 'sealed' | 'anchored'
  violations: { seq: number; code: string; message: string }[]
}

export type AgentComplianceExportBundle = ComplianceExportBundle

export async function listJournalConversations(
  args: AgentAuditListArgs,
): Promise<AgentAuditConversationsPage> {
  return callJson<AgentAuditConversationsPage>('GET', auditQuery('conversations', args))
}

export async function listJournalEvents(args: AgentAuditListArgs): Promise<AgentAuditEventsPage> {
  return callJson<AgentAuditEventsPage>('GET', auditQuery('events', args))
}

export async function getComplianceExport(
  args: AgentAuditListArgs,
): Promise<AgentComplianceExportBundle> {
  const query = auditQuery('events', args).replace('/agent-journal?', '/agent-journal/export?')

  return callJson<AgentComplianceExportBundle>('GET', query)
}
