import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { adminStore } from '@/lib/cloud-admin/store'

import { managedRuntime } from './catalog'

import type { Allocation, Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

// Show only the caller's private schedules. Read the current trigger so a
// resumed or removed schedule cannot leave an actionable stale Inbox item.
export async function cloudRoutines(
  { session }: Transaction,
  seat: Seat,
  machine: Allocation | null,
  low: boolean,
) {
  const notices = await adminStore()
    .notifications.find({ ...seat, kind: 'inbox', state: 'recorded' }, { session })
    .sort({ at: -1 })
    .limit(50)
    .toArray()
  const { teamId, userId } = seat
  const member = { teamId, userId }

  if (!machine || (!notices.length && !low)) return { notices, routines: [] }
  const tasks = await agentConversations().distinct(
    'sessionId',
    {
      ...member,
      runtimeId: { $in: [managedRuntime(machine), machine.deviceId] },
      kind: { $ne: 'channel' },
      generalAccess: 'none',
      'participantIds.0': { $exists: false },
      archivedAt: { $exists: false },
      'claudeCodePreviewContext.sharedChannel': { $ne: true },
    },
    { session },
  )
  const active = await agentTriggers()
    .find(
      {
        ...member,
        targetSessionId: { $in: tasks },
        proactive: { $exists: false },
        groupRoutineExecutor: { $exists: false },
        ...(low ? {} : { enabled: false }),
      },
      {
        session,
        projection: { name: 1, enabled: 1, targetSessionId: 1, executionAuthorizationError: 1 },
      },
    )
    .sort({ _id: -1 })
    .limit(100)
    .toArray()
  const routines = active.flatMap((item) => {
    if (!item.targetSessionId) return []
    const id = item._id.toHexString()
    const notice = notices.find(
      (n) => n.triggerId === id && item.executionAuthorizationError?.includes(n.ref),
    )

    if (item.enabled ? !low : !notice) return []

    return [
      {
        id,
        sessionId: item.targetSessionId,
        name: item.name,
        enabled: item.enabled,
        ref: notice?.ref ?? null,
      },
    ]
  })

  return {
    notices: notices.filter((n) => !n.triggerId || routines.some((row) => row.ref === n.ref)),
    routines,
  }
}
