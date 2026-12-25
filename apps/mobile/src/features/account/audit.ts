// Audit: who did what in the team. Read only.
import { useMemo } from 'react'

import { keyOf, statusOf, usePages } from './query'

import type {
  AgentAuditEvent,
  AgentAuditEventsPage,
} from '../../../../web/src/api/agent-audit-types'

export type AuditRow = {
  id: string
  at: string
  kind: 'agent' | 'skill' | 'runtime_image'
  /** The server's event code, such as `tool_call_intent` or `decision.answered`. */
  type: string
  /** A person's name. */
  actor?: string
  /** The tool, Skill or agent acted on. */
  target?: string
  /** What happened to a Skill. */
  action?: string
  decision?: string
  chat?: string
  sessionId?: string
}

const word = (value: unknown) => (typeof value === 'string' ? value : undefined)

function detail(event: AgentAuditEvent) {
  if (event.kind === 'skill') return { target: event.resource.name, action: event.mutation.action }
  if (event.kind === 'runtime_image') return { target: event.resource.label }

  return {
    target: word(event.payload.toolName),
    decision: word(event.payload.decision),
    sessionId: event.session.conversationId,
  }
}

export function auditRows({ events, users, conversations }: AgentAuditEventsPage): AuditRow[] {
  return events.map((event) => {
    const about = detail(event)

    return {
      id: event.eventId,
      at: event.ts,
      kind: event.kind ?? 'agent',
      type: event.type,
      actor: users[event.actor.userId ?? '']?.name,
      chat: conversations[about.sessionId ?? '']?.title,
      ...about,
    }
  })
}

export function useAudit() {
  const query = usePages<AgentAuditEventsPage>(
    keyOf('audit'),
    (api, teamId, cursor) =>
      api.get('/agent-journal', { view: 'events', scope: 'team', teamId, cursor }),
    (page) => page.nextCursor,
  )
  const rows = useMemo(() => (query.data?.pages ?? []).flatMap(auditRows), [query.data])

  return {
    status: statusOf(query),
    rows,
    hasMore: query.hasNextPage,
    loadMore: (): Promise<unknown> => query.fetchNextPage(),
    refetch: (): Promise<unknown> => query.refetch(),
  }
}
