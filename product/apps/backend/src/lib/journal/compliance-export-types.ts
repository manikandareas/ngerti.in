import type { AuditEvent } from './types'

export type SkillAuditEvent = {
  kind: 'skill'
  eventId: string
  ts: string
  type: 'skill_mutation'
  actor: { userId: string | null; teamId: string | null }
  resource: { kind: 'skill'; scope: string; name: string }
  mutation: {
    mutationId: string
    action: 'create' | 'update' | 'delete_object' | 'delete_skill'
    status: 'pending' | 'applied' | 'failed' | 'partial'
    source: 'desktop' | 'admin' | 'agent' | 'import' | 'legacy'
    revision: number | null
    changedKeys: string[]
    error: string | null
    requestId: string | null
    conversationId: string | null
    toolCallId: string | null
  }
}

export const COMPLIANCE_EXPORT_SCHEMA_VERSION = 1 as const

export type ComplianceIntegrityLevel = 'violated' | 'live' | 'sealed' | 'anchored'

export type ComplianceSessionEvidence = {
  sessionId: string
  title: string
  ownerUserId: string | null
  actors: string[]
  firstEventAt: string | null
  lastEventAt: string | null
  integrity: {
    chainOk: boolean
    contentDivergenceCount: number
    eventCount: number
    verifiedThroughSeq: number
    headHash: string | null
    sealedThrough: number
    lastAnchorAt: string | null
    level: ComplianceIntegrityLevel
    violations: { seq: number; code: string; message: string }[]
  }
  /** Complete, redacted, hash-covered chain. contentHot is intentionally excluded. */
  events: AuditEvent[]
}

export type ComplianceExportBundle = {
  schemaVersion: typeof COMPLIANCE_EXPORT_SCHEMA_VERSION
  generatedAt: string
  generatedByUserId: string
  scope: 'mine' | 'team'
  teamId: string | null
  filters: {
    from: string | null
    to: string | null
    mutationsOnly: boolean
  }
  selection: {
    /** A session is selected when at least one event matches the filters. */
    semantics: 'matching-sessions-complete-chains' | 'explicit-sessions-complete-chains'
    sessionCount: number
    agentEventCount: number
    resourceEventCount: number
  }
  sessions: ComplianceSessionEvidence[]
  /** Supplementary direct resource mutations; these are not members of a session hash chain. */
  resourceEvents: SkillAuditEvent[]
  users: Record<string, { name: string; username: string; avatarURL: string }>
}
