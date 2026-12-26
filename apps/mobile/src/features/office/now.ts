import { activityOf } from '../chat/activity'
import { botOf, byId, faceOf, isInterrupted, isRunning } from '../chat/bots'
import { routineBot } from '../work/timeline'

import type { AgentTrigger } from '../../../../web/src/api/agent-trigger-types'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { FaceOf } from '../../kit/face'

const ROWS = 3

export type NowRow = { key: string; title: string; bot?: string } & (
  | { kind: 'run'; sessionId: string; face?: FaceOf; note: string; startedAt?: number }
  | { kind: 'review' | 'failed'; at?: number; sessionId: string; face?: FaceOf }
  | { kind: 'routine'; at: number }
)

/** A Code Task that finished something its owner has not read. */
const isReady = (row: AgentConversation, now: number) =>
  (row.taskMode === 'code' || !!row.workspace?.projectId) &&
  Boolean(row.isOwner) &&
  !isRunning(row) &&
  (row.activitySeq ?? 0) > (row.readSeq ?? 0) &&
  !row.projectOrganization?.settledAt &&
  (Date.parse(row.projectOrganization?.snoozedUntil ?? '') || 0) <= now

/** What goes on now: runs, then work to read, then the next Routine. */
export function nowRows(
  conversations: readonly AgentConversation[],
  routines: readonly AgentTrigger[],
  now: number,
  limit = ROWS,
): NowRow[] {
  const rows = byId(conversations)
  const open = conversations.filter((row) => !row.archivedAt)
  const about = (row: AgentConversation) => {
    const bot = botOf(row, rows)

    return {
      sessionId: row.sessionId,
      title: row.title || row.firstMessage,
      bot: bot?.title,
      face: bot && faceOf(bot),
    }
  }
  const runs = open
    // A group shows its run on the Bot that answers.
    .filter((row) => isRunning(row) && row.kind !== 'channel')
    .map((row) => ({
      kind: 'run' as const,
      key: `run:${row.sessionId}`,
      ...about(row),
      note: activityOf(row),
      startedAt: row.activeRun?.startedAt ? Date.parse(row.activeRun.startedAt) : undefined,
    }))
  const reviews = open
    .filter((row) => isReady(row, now))
    .map((row) => ({
      kind: isInterrupted(row) ? ('failed' as const) : ('review' as const),
      key: `review:${row.sessionId}`,
      at: Date.parse(row.lastActiveAt ?? '') || undefined,
      ...about(row),
    }))
  const next = routines
    .filter(({ enabled, nextRunAt }) => enabled && Date.parse(nextRunAt ?? '') > now)
    .map((routine) => ({
      kind: 'routine' as const,
      key: `routine:${routine.id}`,
      title: routine.name,
      bot: routineBot(rows, routine)?.name,
      at: Date.parse(routine.nextRunAt!),
    }))
    .sort((a, b) => a.at - b.at)
    .slice(0, 1)

  return [...runs, ...reviews, ...next].slice(0, limit)
}
