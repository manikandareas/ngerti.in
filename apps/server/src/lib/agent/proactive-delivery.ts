import { config } from '@/config'
import { getTeamMembership } from '@/lib/identity/teams'
import { logEvent } from '@/lib/observability'
import { notifyBriefing } from '@/lib/push/notify'

import { ensureChief } from './chief-binding'
import { isPrivateDestination, ownerKey, proactiveOwners } from './chief-store'
import { agentConversations, agentMessages } from './db/shared'
import { claimBatch, LEASE_MS, reclaimBatch, scopeOf } from './proactive-claims'
import { persistBatch } from './proactive-persist'
import { collectReminders } from './proactive-reminders'
import { proactiveDeliveries, proactiveReports } from './proactive-store'

import type { Audience } from './chief-store'
import type { Delivery } from './proactive-store'

/** The durable receipt survives a crash between Mongo commit and notification fanout. */
export async function announceBriefing(now: Date, deliveryId?: string, notify = notifyBriefing) {
  const announcingUntil = new Date(now.getTime() + LEASE_MS)
  const batch = await proactiveDeliveries().findOneAndUpdate(
    {
      ...(deliveryId ? { _id: deliveryId } : {}),
      state: 'persisted',
      announcedAt: { $exists: false },
      $or: [{ announcingUntil: { $exists: false } }, { announcingUntil: { $lte: now } }],
    },
    { $set: { announcingUntil }, $inc: { announcementAttempts: 1 } },
    { returnDocument: 'after' },
  )

  if (!batch) return false
  const { dmChannelId: sessionId, ownerId: userId, teamId, messageId } = batch
  const dm = await agentConversations().findOne({
    teamId,
    userId,
    sessionId,
    chiefPrivate: true,
    generalAccess: 'none',
  })

  const fence = {
    _id: batch._id,
    state: 'persisted' as const,
    announcingUntil,
    announcedAt: { $exists: false as const },
  }
  let complete = true

  try {
    if (
      isPrivateDestination(dm, batch, batch.chiefBotId) &&
      (!batch.activitySeq || (dm.readSeq ?? 0) < batch.activitySeq) &&
      dm.watcherIds?.includes(userId) &&
      (await getTeamMembership(userId, teamId)) &&
      (await agentMessages().findOne({ sessionId, userId, messageId }))
    ) {
      const owner = await proactiveOwners().findOne({ _id: ownerKey(batch) })

      complete = await notify(
        userId,
        {
          sessionId,
          teamId,
          deliveryId: batch._id,
          title: 'Chief of Staff',
          body: owner?.locale.startsWith('id')
            ? 'Ada kabar baru dari Bot kamu.'
            : 'You have a new update from your Bots.',
        },
        {
          remaining: batch.pendingDevices,
          begin: async (keys) => {
            const claim = await proactiveDeliveries().updateOne(fence, {
              $set: { pendingDevices: keys },
            })

            if (!claim.matchedCount) throw new Error('Notification lease changed')
          },
          complete: async (key) => {
            await proactiveDeliveries().updateOne(fence, { $pull: { pendingDevices: key } })
          },
        },
      )
    }
  } catch {
    complete = false
  }
  if (complete) {
    await proactiveDeliveries().updateOne(fence, {
      $set: { announcedAt: now },
      $unset: { announcingUntil: '', pendingDevices: '' },
    })
  } else {
    const delay = Math.min(
      900_000,
      30_000 * 2 ** Math.min(5, (batch.announcementAttempts ?? 1) - 1),
    )

    await proactiveDeliveries().updateOne(fence, {
      $set: { announcingUntil: new Date(now.getTime() + delay) },
    })
    logEvent('warn', 'agent.proactive.notification_deferred', { delivery_id: batch._id })
  }

  return true
}

async function deliver(batch: Delivery, now: Date) {
  try {
    if (await persistBatch(batch, now)) await announceBriefing(now, batch._id)
  } catch {
    const retryAt = new Date(
      now.getTime() + Math.min(300_000, 2 ** Math.min(batch.attempts, 8) * 1000),
    )
    const result = await proactiveDeliveries().updateOne(
      {
        _id: batch._id,
        leaseToken: batch.leaseToken,
        state: 'claimed',
      },
      { $set: { retryAt, leaseUntil: now } },
    )

    if (result.matchedCount)
      await proactiveOwners().updateOne(
        { _id: ownerKey(batch) },
        { $set: { deliveryWarning: true } },
      )
    logEvent('warn', 'agent.proactive.delivery_deferred', {
      delivery_id: batch._id,
      attempt: batch.attempts,
    })
  }
}

export async function dispatchProactive(
  audience: Audience,
  now = new Date(),
  mode: 'all' | 'immediate' = 'all',
) {
  if (config.agent.proactivePublicationPaused) return
  const scope = scopeOf(audience)
  const owner = await ensureChief(scope)

  if (owner.deliveryVersion !== 2 || !owner.dmChannelId) {
    await proactiveReports().updateMany(
      { ...scope, status: 'pending', eligibleAt: { $lte: now } },
      { $set: { eligibleAt: new Date(now.getTime() + 60_000) } },
    )

    return
  }
  for (let pass = 0; pass < 12; pass++) {
    const batch = await claimBatch(scope, now, mode)

    if (!batch) break
    await deliver(batch, now)
  }
}

export async function sweepProactiveDeliveries(now = new Date(), checkQuestions = true) {
  if (config.agent.proactivePublicationPaused) return
  for (let i = 0; i < 20; i++) {
    const abandoned = await reclaimBatch(now)

    if (!abandoned) break
    await deliver(abandoned, now)
  }
  if (checkQuestions)
    await collectReminders(now).catch(() => {
      logEvent('warn', 'agent.proactive.reminders_deferred', {})
    })
  const scopes = await proactiveReports()
    .aggregate<Audience>([
      { $match: { status: 'pending', eligibleAt: { $lte: now } } },
      {
        $group: { _id: { teamId: '$teamId', ownerId: '$ownerId' }, first: { $min: '$eligibleAt' } },
      },
      { $sort: { first: 1 } },
      { $limit: 100 },
      { $replaceWith: '$_id' },
    ])
    .toArray()

  for (const scope of scopes) {
    try {
      await dispatchProactive(scope, now)
    } catch {
      await proactiveOwners().updateOne(
        { _id: ownerKey(scope) },
        { $set: { deliveryWarning: true } },
      )
      await proactiveReports().updateMany(
        { ...scope, status: 'pending', eligibleAt: { $lte: now } },
        { $set: { eligibleAt: new Date(now.getTime() + 60_000) } },
      )
    }
  }
  for (let i = 0; i < 20; i++) if (!(await announceBriefing(now))) break
}

export function startProactiveDeliveries() {
  let running: Promise<void> | undefined
  let nextRemindersAt = 0
  const timer = setInterval(() => {
    if (running) return
    const now = new Date()
    const checkQuestions = now.getTime() >= nextRemindersAt

    if (checkQuestions) nextRemindersAt = now.getTime() + 60_000
    running = sweepProactiveDeliveries(now, checkQuestions)
      .catch(() => {
        logEvent('warn', 'agent.proactive.sweep_deferred', {})
      })
      .finally(() => {
        running = undefined
      })
  }, 10_000)

  return async () => {
    clearInterval(timer)
    await running
  }
}
