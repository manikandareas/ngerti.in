import { listRuntimeQuotas } from '@/lib/claude-code-preview/runtime-catalog'
import { usedUp } from '@/lib/claude-code-preview/runtime-quota-shape'
import { AppError } from '@/lib/errors'
import { codeQueue } from '../code-queue-store'
import { hasActiveAgentRunForSession } from '../run-admission'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type { AgentConversation } from '../db/shared'

// Persist the Stop sequence at opt-in. An occurrence created at the future
// reset time could otherwise miss an intervening Stop followed by Resume.
export async function confirmUsageReset(
  teamId: string,
  task: AgentConversation,
  runtime: RuntimeInstance,
  account: string,
  onceAt: Date,
) {
  const { userId, sessionId } = task
  const [[quota], queue, running] = await Promise.all([
    listRuntimeQuotas(teamId, [runtime]),
    codeQueue(userId, sessionId),
    hasActiveAgentRunForSession(userId, sessionId),
  ])
  const limit = usedUp(quota)

  if (
    !quota?.available ||
    (quota.accountKey && quota.accountKey !== account) ||
    !limit?.resetsAt ||
    Date.parse(limit.resetsAt) !== onceAt.getTime() ||
    quota.windows.some(
      (row) =>
        row.usedPercent >= 100 && (!row.resetsAt || !Number.isFinite(Date.parse(row.resetsAt))),
    ) ||
    running ||
    queue?.hold ||
    queue?.items.length ||
    queue?.delivering.length
  )
    throw new AppError(
      409,
      'usage_reset_changed',
      'Refresh usage and confirm the current reset time on this Task.',
    )

  return queue?.stopSequence ?? 0
}
