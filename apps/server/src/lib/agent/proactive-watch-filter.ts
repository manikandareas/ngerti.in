import { z } from 'zod'

import type { ProactiveSignalKind } from './proactive-signals'

const text = (max: number) => z.string().trim().min(1).max(max)

export const watchFilterSchema = z.discriminatedUnion('source', [
  z.strictObject({
    source: z.literal('email'),
    from: z.array(text(200)).min(1).max(10).optional(),
    subjectContains: text(200).optional(),
    threadId: text(200).optional(),
  }),
  z.strictObject({ source: z.literal('card'), cardId: text(100) }),
  z.strictObject({ source: z.literal('goal'), goalId: text(100) }),
  z.strictObject({ source: z.literal('routine'), triggerId: text(100) }),
  z.strictObject({ source: z.literal('meeting'), titleContains: text(200) }),
])

export type WatchFilter = z.infer<typeof watchFilterSchema>

/** What a signal offers for matching; never stored. */
export type WatchSubject = { from?: string; subject?: string; threadId?: string; title?: string }

const SOURCE_OF: Partial<Record<ProactiveSignalKind, WatchFilter['source']>> = {
  email_received: 'email',
  card_changed_by_person: 'card',
  goal_blocked: 'goal',
  routine_failed: 'routine',
  meeting_soon: 'meeting',
}

export const watchSourceOf = (kind: ProactiveSignalKind) => SOURCE_OF[kind]

const contains = (value: string | undefined, part: string) =>
  Boolean(value?.toLowerCase().includes(part.toLowerCase()))

/** Whether a signal matches a watch filter; every given field must match. */
export function watchMatches(
  filter: WatchFilter,
  signal: { kind: ProactiveSignalKind; ref?: { id: string }; match?: WatchSubject },
) {
  if (watchSourceOf(signal.kind) !== filter.source) return false
  const subject = signal.match ?? {}

  switch (filter.source) {
    case 'email':
      return (
        (!filter.from || filter.from.some((from) => contains(subject.from, from))) &&
        (!filter.subjectContains || contains(subject.subject, filter.subjectContains)) &&
        (!filter.threadId || subject.threadId === filter.threadId)
      )
    case 'card':
      return signal.ref?.id === filter.cardId
    case 'goal':
      return signal.ref?.id === filter.goalId
    case 'routine':
      return signal.ref?.id === filter.triggerId
    case 'meeting':
      return contains(subject.title, filter.titleContains)
  }
}

// Equivalent filters are the same Watch, including retries in a recovered check.
export function filterKey(filter: WatchFilter) {
  switch (filter.source) {
    case 'email':
      return JSON.stringify([
        'email',
        filter.threadId,
        filter.subjectContains?.toLowerCase(),
        [...new Set(filter.from?.map((address) => address.toLowerCase()))].sort((a, b) =>
          a.localeCompare(b),
        ),
      ])
    case 'meeting':
      return JSON.stringify(['meeting', filter.titleContains.toLowerCase()])
    case 'card':
      return JSON.stringify(['card', filter.cardId])
    case 'goal':
      return JSON.stringify(['goal', filter.goalId])
    case 'routine':
      return JSON.stringify(['routine', filter.triggerId])
  }
}
