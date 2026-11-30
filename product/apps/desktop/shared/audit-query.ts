import type { AgentAuditListArgs } from '../src/api/agent-audit-types.ts'

export function auditQuery(view: 'conversations' | 'events', args: AgentAuditListArgs): string {
  const params = new URLSearchParams({ view })

  if (args.scope) params.set('scope', args.scope)
  if (args.teamId) params.set('teamId', args.teamId)
  if (args.userId) params.set('userId', args.userId)
  if (args.sessionId) params.set('sessionId', args.sessionId)
  if (args.sessionIds?.length) params.set('sessionIds', args.sessionIds.join(','))
  if (args.mutationsOnly) params.set('mutationsOnly', 'true')
  if (args.from) params.set('from', args.from)
  if (args.to) params.set('to', args.to)
  if (args.cursor) params.set('cursor', args.cursor)

  return `/agent-journal?${params.toString()}`
}
