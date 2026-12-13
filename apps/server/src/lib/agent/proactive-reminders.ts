import { getTeamMembership } from '@/lib/identity/teams'

import { ownerKey, proactiveOwners } from './chief-store'
import { agentConversations } from './db/shared'
import { waitingOnYou } from './proactive-access'
import { newReport, safeSummary } from './proactive-report-content'
import { proactiveReports } from './proactive-store'

/** Open questions are already durable. Enqueue the reminder once without waking a model. */
export async function collectReminders(now: Date, only?: { ownerId: string; teamId: string }) {
  const conversations = agentConversations().find(
    {
      'inputRequests.status': 'open',
      inputRequests: {
        $elemMatch: { status: 'open', askedAt: { $lte: new Date(now.getTime() - 86_400_000) } },
      },
      ...(only ? { teamId: only.teamId, userId: only.ownerId } : { teamId: { $exists: true } }),
      kind: { $exists: false },
      archivedAt: { $exists: false },
      $or: [{ avatar: { $exists: true } }, { parentSessionId: { $exists: true } }],
    },
    { projection: { sessionId: 1, userId: 1, teamId: 1, parentSessionId: 1 } },
  )

  for await (const { teamId, userId: ownerId, sessionId, parentSessionId } of conversations) {
    if (!teamId) continue
    const scope = { teamId, ownerId }
    const owner = await proactiveOwners().findOne({ _id: ownerKey(scope), deliveryVersion: 2 })

    if (!owner || !(await getTeamMembership(ownerId, teamId))) continue
    const questions = await waitingOnYou(scope, sessionId, now)

    for (const question of questions) {
      const occurrence = `${sessionId}:${question.id}`
      const since = new Intl.DateTimeFormat(owner.locale.startsWith('id') ? 'id' : 'en', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: owner.timeZone,
      }).format(question.askedAt)
      const title = question.private
        ? owner.locale.startsWith('id')
          ? 'Ada permintaan pribadi'
          : 'A private request needs your input'
        : await safeSummary(question.title)
      const row = newReport(
        { ...scope, sessionId: parentSessionId ?? sessionId },
        `question:${occurrence}`,
        occurrence,
        'reminder',
        { priority: 'digest', topic_key: `question:${occurrence}`, summary: `${title} · ${since}` },
        { questionId: question.id, questionSessionId: sessionId },
        now,
      )

      const prior = await proactiveReports().findOneAndUpdate(
        { _id: row._id },
        { $setOnInsert: row },
        { upsert: true, projection: { status: 1 } },
      )

      // An answer can fail to send, or a snooze can expire after selection.
      // Reopen only an undelivered reminder whose question is eligible again.
      if (prior?.status === 'quarantined')
        await proactiveReports().replaceOne(
          { _id: row._id, ...scope, kind: 'reminder', status: 'quarantined' },
          row,
        )
    }
  }
}
