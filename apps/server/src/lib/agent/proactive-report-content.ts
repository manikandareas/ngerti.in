import { redactTokenShapes } from '@/lib/secrets/scan'
import { occurrenceId } from './proactive-store'
import type { ProactiveReport } from './proactive'
import type { SourceReference, StoredReport } from './proactive-store'
import type { HeartbeatScope } from './routine-heartbeat'

export const NORMAL_BATCH_MS = 60_000

/** Plain, short data only. Clickable destinations come exclusively from revalidated source records. */
export async function safeSummary(input: string) {
  return (await redactTokenShapes(input))
    .replace(/(?:https?:\/\/|www\.|javascript:|data:|file:\/\/|mailto:)\S+/giu, '')
    .replace(/[*\x60[\]]/gu, '')
    .replace(/[\p{Cc}\p{Cf}<>]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 500)
}

export function newReport(
  scope: HeartbeatScope,
  streamId: string,
  occurrence: string,
  kind: StoredReport['kind'],
  report: ProactiveReport,
  refs: SourceReference,
  now: Date,
  manual = false,
): StoredReport {
  const { teamId, ownerId, sessionId: sourceBotId } = scope
  const immediate = manual || report.priority === 'urgent'
  const delay = immediate || report.priority === 'digest' ? 0 : NORMAL_BATCH_MS

  return {
    _id: occurrenceId(
      teamId,
      ownerId,
      sourceBotId,
      kind,
      occurrence,
      report.topic_key,
      report.change,
    ),
    teamId,
    ownerId,
    sourceBotId,
    streamId,
    kind,
    topic: report.topic_key,
    priority: report.priority,
    ...(manual ? { manual } : {}),
    ...(report.change ? { change: report.change } : {}),
    summary: report.summary,
    fingerprint: occurrenceId(report.summary),
    refs,
    createdAt: now,
    eligibleAt: new Date(now.getTime() + delay),
    status: 'pending',
  }
}
