import { withTransaction } from '@/lib/db'
import { logEvent } from '@/lib/observability'

import { invalidate } from './cancel'
import { recoverWrites } from './credentials'
import { recordOutcome, resumeWebsiteWork } from './delivery'
import { reportUrl, requests } from './store'
import { currentWork, ownerOf } from './work'

export async function recoverWebsiteAccess() {
  await recoverWrites({})
  const now = new Date()
  const login = reportUrl()

  for await (const row of requests().find({
    status: { $in: ['pending', 'approved', 'executing'] },
  })) {
    const expired = row.expiresAt <= now

    if (
      row.status === 'executing' &&
      row.operationId &&
      row.expiresAt.getTime() + 60_000 < now.getTime()
    ) {
      await recordOutcome(
        { ...ownerOf(row), _id: row._id, deviceId: row.deviceId, operationId: row.operationId },
        { status: 'unknown' },
        false,
      )
      continue
    }
    if (row.stopRequestedAt) continue
    const valid =
      login !== undefined && new URL(login).origin === row.origin && Boolean(await currentWork(row))

    // An expired in-flight operation cannot send anything more. Allow a short
    // receipt window without mistaking a timeout for a human stop request.
    if (!valid || (expired && row.status !== 'executing')) {
      await withTransaction((session) =>
        invalidate(
          session,
          { _id: row._id, revision: row.revision },
          expired ? 'expired' : 'cancelled',
          valid,
        ),
      )
    }
  }
  // A queue failure leaves a durable retry time and must not block other owners.
  for await (const row of requests()
    .find({ wakeAfter: { $lte: new Date() } }, { projection: { _id: 1 } })
    .limit(100)) {
    await resumeWebsiteWork(row._id).catch(() => {
      logEvent('warn', 'website_sign_in.delivery_deferred', {})
    })
  }
}

// Also runs on a server with no Redis scheduler. Atomic claims protect
// multiple replicas and prevent a lost acknowledgment from restarting login.
export function startWebsiteRecovery() {
  let active: Promise<void> | undefined

  function sweep() {
    if (active) return
    active = recoverWebsiteAccess()
      .catch(() => {
        logEvent('warn', 'website_sign_in.recovery_deferred', {})
      })
      .finally(() => {
        active = undefined
      })
  }
  sweep()
  const timer = setInterval(sweep, 60_000)

  return async () => {
    clearInterval(timer)
    await active
  }
}
