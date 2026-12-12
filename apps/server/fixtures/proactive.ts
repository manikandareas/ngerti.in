import { afterAll, afterEach, beforeAll } from 'bun:test'
import { ObjectId } from 'mongodb'
import { closeDb, connectDb, db } from '@/lib/db'
import { createBot } from '@/lib/agent/bots'
import { ensureChief } from '@/lib/agent/chief-setup'
import { chiefSelections, liveChief, proactiveOwners } from '@/lib/agent/chief-store'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { newReport } from '@/lib/agent/proactive-reports'
import { proactiveSignals } from '@/lib/agent/proactive-signals'
import {
  proactiveDeliveries,
  proactiveReports,
  setupProactiveDeliveryIndexes,
} from '@/lib/agent/proactive-store'
import { proactiveWatches } from '@/lib/agent/proactive-watches'
import { agentRuns } from '@/lib/agent/run-admission'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { triggerHistory } from '@/lib/agent/trigger-history'
import { workspaceBoard, workspaceBoards } from '@/lib/agent/workspace-board-store'
import { workspaceGoals } from '@/lib/agent/workspace-goals'
import type { Audience } from '@/lib/agent/chief-store'
import type { ProactivePriority } from '@/lib/agent/proactive'
import { proactiveDrafts } from '@/lib/agent/proactive-drafts'
import { briefingQuestions } from '@/lib/agent/proactive-replies'
import { proactiveRoutineFilter } from '@/lib/agent/proactive'
import type { HeartbeatScope } from '@/lib/agent/routine-heartbeat'

const accounts: string[] = []
const teams: ObjectId[] = []

export const preferences = { timeZone: 'Asia/Makassar', locale: 'id' }
export const noon = new Date('2026-01-01T04:00:00Z')
export const later = new Date(+noon + 61_000)
export const midnight = new Date('2026-01-01T18:00:00Z')
export const morning = new Date('2026-01-02T00:00:00Z')

export async function workspace(ownerId = new ObjectId().toHexString()) {
  const userId = new ObjectId(ownerId)
  const _id = new ObjectId()
  const now = new Date()

  accounts.push(ownerId)
  teams.push(_id)
  await db()
    .collection('teams')
    .insertOne({
      _id,
      name: 'Test',
      ownerID: userId,
      avatarUrl: '',
      contactEmails: [],
      members: [{ userId, role: 'ADMINISTRATOR', joinedAt: now }],
      createdAt: now,
      updatedAt: now,
    })

  return { ownerId, teamId: _id.toHexString() }
}

export const specialist = (s: Audience, title: string) =>
  createBot(s.ownerId, s.teamId, false, { title, source: { via: 'new_bot' } })

export async function setup() {
  const scope = await workspace()

  await ensureChief(scope, preferences)
  const binding = (await liveChief(scope))!
  const source = { ...scope, sessionId: binding.bot.sessionId }
  const row = (
    id: string,
    priority: ProactivePriority = 'normal',
    at = noon,
    bot = source.sessionId,
  ) =>
    newReport(
      { ...scope, sessionId: bot },
      `stream-${id}`,
      id,
      'finding',
      {
        topic_key: id,
        priority,
        summary: `Incident ${id}`,
      },
      {},
      at,
    )

  return { scope, binding, source, row }
}

export async function checking(source: HeartbeatScope, occurrence: string = crypto.randomUUID()) {
  const { sessionId, teamId, ownerId: userId } = source
  const streamId = crypto.randomUUID()
  const turnKey = crypto.randomUUID()
  const filter = proactiveRoutineFilter(teamId, userId, sessionId)
  const now = new Date()

  await agentTriggers().updateOne(filter, {
    $set: {
      heartbeatRun: {
        streamId,
        occurrence,
        manual: true,
        startedAt: now,
        scheduledFor: now,
        dispatchedAt: now,
      },
    },
    $unset: {
      heartbeatRequested: '',
      heartbeatWaiting: '',
      heartbeatDeferredUntil: '',
      heartbeatOccurrence: '',
    },
  })
  agentRuns.set(streamId, { userId, sessionId, streamId, createdAt: Date.now() } as never)
  await agentConversations().updateOne(
    { sessionId },
    {
      $set: {
        claudeCodePreviewContext: {
          activeTurnKey: turnKey,
          activeTurnStreamId: streamId,
          activeTurnKind: 'proactive',
          proactiveSourceStreamId: streamId,
          activeTurnMessageId: streamId,
          activeTurnOrigin: 'trigger',
        },
      },
    },
  )

  return { streamId, turnKey, filter }
}

export function installProactiveFixture() {
  beforeAll(async () => {
    await connectDb()
    await setupProactiveDeliveryIndexes()
  })
  afterEach(async () => {
    const owners = { $in: accounts.splice(0) }

    for (const [id, run] of agentRuns) if (owners.$in.includes(run.userId)) agentRuns.delete(id)
    await db()
      .collection('teams')
      .deleteMany({ _id: { $in: teams.splice(0) } })
    await chiefSelections().deleteMany({ _id: owners })
    await proactiveOwners().deleteMany({ ownerId: owners })
    await briefingQuestions().deleteMany({ ownerId: owners })
    await proactiveDrafts().deleteMany({ ownerId: owners })
    await proactiveReports().deleteMany({ ownerId: owners })
    await proactiveDeliveries().deleteMany({ ownerId: owners })
    await proactiveSignals().deleteMany({ ownerId: owners })
    await proactiveWatches().deleteMany({ ownerId: owners })
    await workspaceGoals().deleteMany({ ownerId: owners })
    await workspaceBoard().deleteMany({ ownerId: owners })
    await workspaceBoards().deleteMany({ ownerId: owners })
    await agentTriggers().deleteMany({ userId: owners })
    await triggerHistory().deleteMany({ userId: owners })
    await agentMessages().deleteMany({ userId: owners })
    await agentConversations().deleteMany({ userId: owners })
  })
  afterAll(closeDb)
}
