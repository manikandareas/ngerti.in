// Audit: who did what in the team. Read only.
import { useMemo } from 'react'

import { copy } from '../../copy'

import { keyOf, statusOf, usePages } from './query'

import type {
  AgentAuditEvent,
  AgentAuditEventsPage,
  SkillAuditEvent,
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
  action?: SkillAuditEvent['mutation']['action']
  /** The change to a Skill did not go through. */
  failed?: boolean
  decision?: string
  chat?: string
  sessionId?: string
}

const word = (value: unknown) => (typeof value === 'string' ? value : undefined)

function detail(event: AgentAuditEvent): Partial<AuditRow> {
  if (event.kind === 'skill')
    return {
      target: event.resource.name,
      action: event.mutation.action,
      failed: event.mutation.status === 'failed',
    }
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

/** What happened, in words. An event this version does not know keeps the server's own name. */
export function said({ kind, type, target, action, failed, decision = '' }: AuditRow): string {
  const words = copy().audit

  if (kind === 'skill') return words.skill(target ?? '', action, failed)
  if (kind === 'runtime_image') return words.image(target ?? '')
  if (type === 'user_approval') {
    if (/reject|den/.test(decision)) return words.denied

    // An event whose content is withheld does not tell which way it went.
    return /appro|allow/.test(decision) ? words.approved : words.answered
  }
  if (type === 'tool_call_intent') return words.uses(target)
  if (type === 'tool_call_result' || type === 'client_tool_result') return words.used(target)

  return Object.hasOwn(words.events, type)
    ? words.events[type as keyof typeof words.events]
    : type.replaceAll(/[._]/g, ' ')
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
