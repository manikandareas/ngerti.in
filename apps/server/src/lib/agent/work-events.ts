import { logEvent } from '@/lib/observability'

import { agentConversations } from './db/shared'

// A missed hint is repaired by the next read. It must never turn a committed
// message, decision or delivery into a failed operation that a user might retry.
export async function announceWork(teamId: string, sessionId: string) {
  try {
    await agentConversations().updateOne(
      { sessionId, teamId, archivedAt: { $exists: false } },
      { $currentDate: { workUpdatedAt: true } },
    )
  } catch {
    logEvent('warn', 'agent.work.refresh_failed', { team_id: teamId, session_id: sessionId })
  }
}
