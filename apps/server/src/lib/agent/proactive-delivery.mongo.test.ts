import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import {
  preferences,
  later,
  noon,
  midnight,
  morning,
  workspace,
  specialist,
  setup,
  installProactiveFixture,
} from '../../../fixtures/proactive'

import { ensureChief, setChiefOfStaff } from './chief-setup'
import { hasChiefRole, liveChief, proactiveOwners } from './chief-store'
import { conversationAccess } from './db/access'
import { postText } from './db/channels'
import { renameConversation } from './db/maintenance'
import { addConversationParticipants, setGeneralAccess } from './db/participants'
import { addInputRequest, resolveInputRequest, snoozeInputRequest } from './db/pending-decision'
import { agentConversations, agentMessages } from './db/shared'
import { clearPendingUserMessages, enqueuePendingUserMessage } from './pending-messages'
import { localClock, proactiveRoutineFilter } from './proactive'
import { canUseSignal } from './proactive-access'
import { actOnBriefing, briefingItems } from './proactive-actions'
import { briefingAssignment, briefingReply } from './proactive-replies'
import { claimBatch, LEASE_MS, reclaimBatch } from './proactive-claims'
import { persistBatch } from './proactive-persist'
import { collectReminders } from './proactive-reminders'
import { recordFinding } from './proactive-reports'
import { assertProactiveMaySend } from './proactive-send'
import { patchProactiveSettings, proactiveView } from './proactive-settings'
import { proactiveSignals } from './proactive-signals'
import { proactiveDeliveries, proactiveReports } from './proactive-store'
import { createWatch, proactiveWatches } from './proactive-watches'
import { reportProactive, settleRoutine } from './routine-heartbeat'
import { agentRuns } from './run-admission'
import { agentTriggers } from './trigger-db'
import { triggerHistory } from './trigger-history'
import { verifiedTurn } from './verified-turn'
import { workspaceBoard, workspaceBoards } from './workspace-board-store'
import { captureWorkspaceGoal, workspaceGoals } from './workspace-goals'

import type { AgentMessage } from './db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

describe.skipIf(!process.env.TEST_MONGODB_URI)('private Chief deliveries', () => {
  installProactiveFixture()

  test('concurrent setup and replacement converge across workspaces without sharing a session', async () => {
    const a = await workspace()
    const b = await workspace(a.ownerId)
    const [one, two, other] = await Promise.all([
      proactiveView(a, preferences),
      proactiveView(a, preferences),
      proactiveView(b, preferences),
    ])

    expect(one.dmChannelId).toBe(two.dmChannelId)
    expect(one.dmChannelId).not.toBe(other.dmChannelId)
    expect(one.chiefBotId).not.toBe(other.chiefBotId)
    expect(one.status).toBe('setup')
    expect(one.setupRuntimeId).toBeUndefined()
    const old = (await liveChief(a))!
    const maya = await specialist(a, 'Maya')
    const luna = await specialist(b, 'Luna')
    const outcomes = await Promise.allSettled([
      setChiefOfStaff(a.ownerId, a.teamId, maya.sessionId, 1),
      setChiefOfStaff(b.ownerId, b.teamId, luna.sessionId, 1),
    ])

    expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(outcomes.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { code: 'chief_changed' },
    })
    expect(await hasChiefRole(old.bot, { teamId: a.teamId, userId: a.ownerId })).toBe(false)
    const [first, second] = await Promise.all([proactiveView(a), proactiveView(b)])

    expect(first.chiefName).toBe(second.chiefName)
    expect(first.chiefRevision).toBe(2)
    expect(second.chiefRevision).toBe(2)
    expect(second.dmChannelId).not.toBe(first.dmChannelId)
    expect((await liveChief(a))?.bot.chiefIdentityId).toBe(
      (await liveChief(b))?.bot.chiefIdentityId,
    )
    expect(
      await agentConversations().countDocuments({ userId: a.ownerId, chiefDestination: true }),
    ).toBe(2)
    expect(await agentConversations().findOne({ sessionId: old.dm.sessionId })).toMatchObject({
      chiefPrivate: true,
    })
  })

  test('ambiguous legacy appointments hold delivery for explicit owner selection', async () => {
    const scope = await workspace()
    const a = await specialist(scope, 'A')
    const b = await specialist(scope, 'B')

    await agentConversations().updateMany(
      { sessionId: { $in: [a.sessionId, b.sessionId] } },
      { $set: { isChiefOfStaff: true } },
    )
    expect((await proactiveView(scope)).status).toBe('needs_selection')
    expect(await liveChief(scope)).toBeNull()
    const next = await setChiefOfStaff(scope.ownerId, scope.teamId, b.sessionId, 0)

    expect(next.chiefBotId).toBe(b.sessionId)
    expect(
      await agentConversations().countDocuments({ teamId: scope.teamId, isChiefOfStaff: true }),
    ).toBe(1)
  })

  test('cutover waits for the old run, imports once and honors its last delivery and instructions', async () => {
    const scope = await workspace()
    const bot = await specialist(scope, 'Legacy')
    const filter = proactiveRoutineFilter(scope.teamId, scope.ownerId, bot.sessionId)
    const now = new Date()
    const timeZone = 'Asia/Makassar'
    const { day } = localClock(now, timeZone)
    const activeHours = { from: 18, until: 5 }
    const messageTemplate = 'Keep this personal check.'

    await agentConversations().updateOne(
      { sessionId: bot.sessionId },
      { $set: { isChiefOfStaff: true } },
    )
    await agentTriggers().updateOne(filter, {
      $set: {
        timeZone,
        messageTemplate,
        'proactive.activeHours': activeHours,
        'proactive.digest': [{ text: 'One pending update', at: now }],
        heartbeatRun: { streamId: 'old-worker', startedAt: now, scheduledFor: now },
      },
    })
    expect((await ensureChief(scope)).deliveryVersion).toBe(1)
    expect(await proactiveReports().countDocuments(scope)).toBe(0)
    await agentTriggers().updateOne(filter, {
      $unset: { heartbeatRun: '' },
      $set: {
        'proactive.day': { day, checks: 2, normal: 2 },
        'proactive.topics': [{ key: `digest:${day}`, priority: 'normal', at: now }],
        'proactive.lastSignalWakeAt': now,
      },
    })
    await ensureChief(scope)
    expect(await ensureChief(scope)).toMatchObject({
      deliveryVersion: 2,
      timeZone,
      activeHours,
      briefingDay: day,
      budget: { day, spent: 2 },
    })
    expect(await proactiveReports().countDocuments({ ...scope, status: 'pending' })).toBe(1)
    const source = (await agentTriggers().findOne(filter))!

    expect(source.messageTemplate).toBe(messageTemplate)
    expect(source.proactive?.digest).toBeUndefined()
    expect(source.proactive?.day).toEqual({ day, checks: 2 })
    expect(source.proactive?.lastWake).toEqual({ info: now })
    const history = await triggerHistory()
      .find({
        userId: scope.ownerId,
        teamId: scope.teamId,
        via: 'proactive_migration',
      })
      .toArray()

    expect(history).toHaveLength(1)
    expect(history[0]?.actorId).toBe('system')
    expect(JSON.stringify(history)).not.toContain(messageTemplate)
    expect(JSON.stringify(history)).not.toContain('One pending update')
  })

  test('a team-readable, group or external chat is never reused as a destination', async () => {
    const { scope, binding } = await setup()
    const maya = await specialist(scope, 'Maya')
    const shared = await specialist(scope, 'Shared')

    await agentConversations().updateOne({ sessionId: shared.sessionId }, {
      $set: { generalAccess: 'view' },
    } as never)
    await expect(
      setChiefOfStaff(scope.ownerId, scope.teamId, shared.sessionId, 1),
    ).rejects.toMatchObject({ code: 'private_bot_required' })
    const { _id: _ignored, ...base } = binding.dm
    const ids = ['team', 'group', 'external', 'guest'].map((name) => `${name}-${scope.teamId}`)

    for (const [i, patch] of [
      { generalAccess: 'view' },
      { group: true },
      { external: { type: 'slack' } },
      { participantIds: [scope.ownerId, 'guest'] },
    ].entries()) {
      await agentConversations().insertOne({
        ...base,
        sessionId: ids[i],
        agentSessionIds: [maya.sessionId],
        chiefPrivate: false,
        chiefDestination: false,
        ...patch,
      } as never)
    }
    const next = await setChiefOfStaff(scope.ownerId, scope.teamId, maya.sessionId, 1)

    expect(ids).not.toContain(next.dmChannelId!)
    expect((await liveChief(scope))?.dm.generalAccess).toBe('none')
  })

  test('a competing worker, expired lease and replacement never double-post or charge twice', async () => {
    const { scope, binding, row } = await setup()
    const maya = await specialist(scope, 'Maya')

    await proactiveReports().insertMany([row('one'), row('two'), row('three')])
    const claims = (await Promise.all([claimBatch(scope, later), claimBatch(scope, later)])).filter(
      Boolean,
    )

    expect(claims).toHaveLength(1)
    const batch = claims[0]!

    expect(batch.reportIds).toHaveLength(3)
    await proactiveReports().insertOne(row('new'))
    const switched = await setChiefOfStaff(scope.ownerId, scope.teamId, maya.sessionId, 1)
    const at = new Date(+later + LEASE_MS + 5)
    const recovered = (await reclaimBatch(at))!

    expect(recovered._id).toBe(batch._id)
    expect(await persistBatch(batch, at)).toBe(false)
    expect(await persistBatch(recovered, at)).toBe(true)
    expect(await persistBatch(recovered, at)).toBe(false)
    expect(await agentMessages().countDocuments({ sessionId: binding.dm.sessionId })).toBe(0)
    expect(
      await agentMessages().countDocuments({
        sessionId: switched.dmChannelId,
        messageId: batch.messageId,
      }),
    ).toBe(1)
    expect((await liveChief(scope))?.owner.budget?.spent).toBe(1)
    expect(await proactiveReports().countDocuments({ ...scope, status: 'pending' })).toBe(1)
    expect(await proactiveReports().countDocuments({ ...scope, summary: { $exists: true } })).toBe(
      1,
    )
    expect(await proactiveDeliveries().findOne({ _id: batch._id })).toMatchObject({
      state: 'persisted',
      chiefRevision: 2,
    })
  })

  test('three normal messages, a single overflow briefing, uncapped offline night alerts and no empty post', async () => {
    const { scope, row, binding } = await setup()

    for (let i = 0; i < 4; i++) {
      await proactiveReports().insertOne(row(`normal-${String(i)}`))
      const batch = await claimBatch(scope, later)

      if (i === 3) expect(batch).toBeUndefined()
      else expect(await persistBatch(batch!, later)).toBe(true)
    }
    for (let i = 0; i < 7; i++) {
      await proactiveReports().insertOne(row(`alert-${String(i)}`, 'urgent', midnight))
      const batch = (await claimBatch(scope, midnight, 'immediate'))!

      expect(batch.kind).toBe('urgent')
      expect(await persistBatch(batch, midnight)).toBe(true)
    }
    await proactiveReports().insertOne({
      ...row('manual', 'normal', midnight),
      manual: true,
      eligibleAt: midnight,
    })
    const manual = (await claimBatch(scope, midnight, 'immediate'))!

    expect(manual.kind).toBe('manual')
    expect(await persistBatch(manual, midnight)).toBe(true)
    await proactiveReports().insertOne(row('off-hours', 'digest', midnight))
    expect(await claimBatch(scope, midnight)).toBeUndefined()
    const briefing = (await claimBatch(scope, morning))!

    expect(briefing.kind).toBe('digest')
    expect(briefing.reportIds).toHaveLength(2)
    expect(await persistBatch(briefing, morning)).toBe(true)
    expect(await claimBatch(scope, morning)).toBeUndefined()
    expect(await agentMessages().countDocuments({ sessionId: binding.dm.sessionId })).toBe(12)
    expect((await liveChief(scope))?.owner.budget?.spent).toBe(3)
  })

  test('an edit of communication hours keeps spent budget and rejects a stale form', async () => {
    const { scope, binding } = await setup()
    const { revision, _id } = binding.owner
    const now = new Date()
    const { localClock } = await import('./proactive')
    const day = localClock(now, preferences.timeZone).day

    await proactiveOwners().updateOne(
      { _id },
      { $set: { briefingDay: day, budget: { day, spent: 3 } } },
    )
    const edit = {
      expectedRevision: revision,
      timeZone: 'Pacific/Pago_Pago',
      activeHours: { from: 22, until: 5 },
    }

    await patchProactiveSettings(scope, edit)
    await expect(patchProactiveSettings(scope, edit)).rejects.toMatchObject({
      code: 'settings_changed',
    })
    const owner = (await liveChief(scope))!.owner
    const localDay = localClock(now, edit.timeZone).day

    expect(owner.budget).toMatchObject({ day: localDay, spent: 3 })
    expect(owner.briefingDay).toBe(localDay)
  })

  test('a combined briefing routes only a verified owner reply to the named live source', async () => {
    const { scope, row, binding } = await setup()
    const maya = await specialist(scope, 'Maya')
    const luna = await specialist(scope, 'Luna')

    await proactiveReports().insertMany([
      row('one', 'digest', noon, maya.sessionId),
      row('two', 'digest', noon, luna.sessionId),
    ])
    const batch = (await claimBatch(scope, noon))!

    expect(await persistBatch(batch, noon)).toBe(true)
    const message = (await agentMessages().findOne({ messageId: batch.messageId }))!

    expect(postText(message.parts)).toContain('**Maya**')
    expect(postText(message.parts)).toContain('**Luna**')
    const post = (text: string): AgentMessage => ({
      ...message,
      messageId: 'owner-post',
      index: message.index + 1,
      role: 'user',
      parts: [{ type: 'text', text }],
      metadata: {
        source: 'ngertiin',
        version: 1,
        sentAt: noon.toISOString(),
        sender: { type: 'user', id: scope.ownerId, displayName: 'Owner' },
        replyTo: { id: batch.messageId, authorName: 'Chief', text: 'Forged quote' },
      },
    })
    const reply = (text: string) => briefingReply(scope, binding.bot.sessionId, post(text))
    const forMaya = await reply('Ask Maya to follow up')

    expect(forMaya?.workerBotId).toBe(maya.sessionId)
    expect(forMaya?.reports.join()).toContain('Incident one')
    expect(forMaya?.reports.join()).not.toContain('Incident two')
    expect(forMaya?.reports.join()).not.toContain('Forged quote')
    expect((await reply('Follow up on this'))?.workerBotId).toBeUndefined()
    expect((await reply('Ask Mayan support'))?.workerBotId).toBeUndefined()
    const channel = binding.dm.sessionId
    const items = (await briefingItems(scope, channel, batch.messageId)).items

    expect(items).toHaveLength(2)
    const index = items.find((item) => item.sourceSessionId === maya.sessionId)!.index

    expect((await reply(`Follow up on #${index + 1}`))?.workerBotId).toBe(maya.sessionId)
    const actor = {
      teamId: scope.teamId,
      userId: scope.ownerId,
      sessionId: binding.bot.sessionId,
      locale: 'en',
      turnKey: 'verified',
    }
    const { _id: _ignored, ...ownerPost } = post('Ask Maya to follow up')

    await agentMessages().insertOne(ownerPost)
    await agentConversations().updateOne(
      { sessionId: actor.sessionId },
      {
        $set: {
          claudeCodePreviewContext: {
            activeTurnKey: actor.turnKey,
            activeChannelId: channel,
            briefingPostIds: [ownerPost.messageId],
            briefingRequests: [forMaya!.request],
          },
        },
      },
    )
    const assignment = () => briefingAssignment(actor, maya.sessionId, [channel])

    expect(await assignment()).toEqual({
      requestId: forMaya!.requestId,
      requestingMessageId: ownerPost.messageId,
    })
    expect(await assignment()).toEqual(await assignment())
    await expect(briefingAssignment(actor, luna.sessionId, [channel])).rejects.toThrow()
    const other = await workspace(scope.ownerId)

    await expect(briefingItems(other, channel, batch.messageId)).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      briefingItems({ ...scope, ownerId: new ObjectId().toString() }, channel, batch.messageId),
    ).rejects.toMatchObject({ status: 404 })
    await agentConversations().updateOne(
      { sessionId: maya.sessionId },
      { $set: { archivedAt: new Date() } },
    )
    await expect(
      actOnBriefing(scope, channel, batch.messageId, index, 'open'),
    ).rejects.toMatchObject({ status: 404 })
    expect((await reply('Ask Maya to follow up'))?.workerBotId).toBeUndefined()
  })

  test('a disabled source is quarantined before append, leaving no message and no spent budget', async () => {
    const { scope, row, source } = await setup()
    const filter = proactiveRoutineFilter(scope.teamId, scope.ownerId, source.sessionId)
    const trigger = (await agentTriggers().findOne(filter))!
    const finding = row('revoked')

    finding.refs.triggerId = trigger._id.toHexString()
    await proactiveReports().insertOne(finding)
    const batch = (await claimBatch(scope, later))!

    await agentTriggers().updateOne(filter, { $set: { enabled: false } })
    expect(await persistBatch(batch, later)).toBe(false)
    expect((await proactiveReports().findOne({ _id: finding._id }))?.status).toBe('quarantined')
    expect((await liveChief(scope))?.owner.budget?.spent ?? 0).toBe(0)
    expect(await agentMessages().countDocuments({ userId: scope.ownerId })).toBe(0)
  })

  test('a viewer gets a private DM with no automatic schedule or inherited access', async () => {
    const scope = await workspace()

    await db()
      .collection('teams')
      .updateOne({ _id: new ObjectId(scope.teamId) }, { $set: { 'members.0.role': 'VIEWER' } })
    await ensureChief(scope, preferences)
    const current = (await liveChief(scope))!

    expect(current.dm.generalAccess).toBe('none')
    expect(await agentTriggers().countDocuments({ userId: scope.ownerId })).toBe(0)
    const stranger = new ObjectId().toHexString()

    for (const item of [current.dm, current.bot]) {
      expect(await addConversationParticipants(item.sessionId, [stranger])).toBeNull()
      expect(await setGeneralAccess(item.sessionId, 'view')).toBeNull()
      expect(conversationAccess(item, stranger, true)).toBeNull()
    }
  })

  test('fresh workspace sessions carry just the display identity and never inherit Bot instructions', async () => {
    const { scope, binding } = await setup()
    const second = await workspace(scope.ownerId)

    await ensureChief(second)
    await agentConversations().updateOne(
      { sessionId: binding.bot.sessionId },
      { $set: { instructions: 'First workspace only' } },
    )
    expect(
      await renameConversation(binding.dm.sessionId, scope.ownerId, scope.teamId, 'Raka'),
    ).toBe(true)
    const local = (await liveChief(second))!

    expect(local.bot.title).toBe('Raka')
    expect(local.bot.instructions).not.toContain('First workspace only')
    expect(local.bot.runtimeId).toBeUndefined()
    expect(local.bot.providerConnectionId).toBeUndefined()
    expect(local.owner.chiefRevision).toBe(binding.owner.chiefRevision)
  })

  test('a combined report is rebuilt without a card when it moves to another board', async () => {
    const { scope, row, source, binding } = await setup()
    const cardId = crypto.randomUUID()
    const boardId = crypto.randomUUID()

    await workspaceBoards().insertOne({ ...scope, _id: boardId, visibility: 'team' } as never)
    await workspaceBoard().insertOne({
      ...scope,
      _id: cardId,
      boardId,
      assignee_agent_id: source.sessionId,
    } as never)
    const signal = { ref: { type: 'card' as const, id: cardId, boardId } }

    expect(await canUseSignal(scope, source.sessionId, signal)).toBe(true)
    const privateRow = row('board-secret')

    privateRow.refs.signals = [signal]
    await proactiveReports().insertMany([privateRow, row('public')])
    const batch = (await claimBatch(scope, later))!

    await workspaceBoard().updateOne({ _id: cardId }, { $set: { boardId: crypto.randomUUID() } })
    expect(await canUseSignal(scope, source.sessionId, signal)).toBe(false)
    expect(await persistBatch(batch, later)).toBe(true)
    const message = await agentMessages().findOne({
      sessionId: binding.dm.sessionId,
      messageId: batch.messageId,
    })

    expect(postText(message?.parts)).toContain('Incident public')
    expect(postText(message?.parts)).not.toContain('board-secret')
    expect((await proactiveReports().findOne({ _id: privateRow._id }))?.status).toBe('quarantined')
  })

  test('a question reminder excludes queued answers, snoozed and new questions, and rechecks before posting', async () => {
    const { scope, source, binding } = await setup()
    const { sessionId, ownerId } = source
    const old = new Date(+noon - 90_000_000)

    for (const id of ['new', 'snooze', 'queued', 'answered', 'secret']) {
      await addInputRequest(sessionId, ownerId, {
        id,
        question: `Question ${id}`,
        category: id === 'secret' ? 'credential' : 'preference',
        askedAt: id === 'new' ? noon : old,
        ...(id === 'snooze' ? { snoozedUntil: later } : {}),
        ...(id === 'secret' ? { secretName: 'REDACT_ME' } : {}),
      })
    }
    await enqueuePendingUserMessage(ownerId, sessionId, {
      id: 'reply',
      source: 'app',
      renderedText: 'answered',
      receivedAt: noon.toISOString(),
      chat: {
        streamId: 'stream',
        locale: 'id',
        localTools: false,
        decisionReplyTo: 'queued',
        message: { id: 'reply', role: 'user', parts: [{ type: 'text', text: 'done' }] },
      },
    })
    try {
      await collectReminders(noon, scope)
      await collectReminders(noon, scope)
      const rows = await proactiveReports().find(scope).toArray()

      expect(new Set(rows.map((row) => row.refs.questionId))).toEqual(
        new Set(['answered', 'secret']),
      )
      expect(JSON.stringify(rows)).not.toContain('REDACT_ME')
      expect(JSON.stringify(rows)).not.toContain('Question secret')
      const batch = (await claimBatch(scope, noon))!

      await resolveInputRequest(sessionId, ownerId, 'answered')
      expect(await persistBatch(batch, noon)).toBe(true)
      const items = (await briefingItems(scope, binding.dm.sessionId, batch.messageId)).items

      expect(items.map((item) => item.questionId)).toEqual(['secret'])
      await resolveInputRequest(sessionId, ownerId, 'secret')
      expect(
        (await briefingItems(scope, binding.dm.sessionId, batch.messageId)).items,
      ).toHaveLength(0)
    } finally {
      await clearPendingUserMessages(ownerId, sessionId)
    }
  })

  test('a snooze after selection postpones the reminder without losing or repeating it', async () => {
    const { scope, source } = await setup()
    const { sessionId, ownerId } = source

    await addInputRequest(sessionId, ownerId, {
      id: 'review',
      question: 'Review the proposal?',
      category: 'preference',
      askedAt: new Date(+noon - 90_000_000),
    })
    await collectReminders(noon, scope)
    const original = (await claimBatch(scope, noon))!

    await snoozeInputRequest(sessionId, ownerId, 'review', later)
    expect(await persistBatch(original, noon)).toBe(false)
    await collectReminders(noon, scope)
    expect(await claimBatch(scope, noon)).toBeUndefined()
    await collectReminders(later, scope)
    const next = (await claimBatch(scope, later))!

    expect(next.reportIds).toEqual(original.reportIds)
    expect(await persistBatch(next, later)).toBe(true)
    await collectReminders(morning, scope)
    expect(await claimBatch(scope, morning)).toBeUndefined()
    expect(await proactiveReports().countDocuments(scope)).toBe(1)
  })

  test('a failed report keeps the surviving signal available for the next check', async () => {
    const { scope, source } = await setup()
    const { sessionId, teamId, ownerId } = source
    const filter = proactiveRoutineFilter(teamId, ownerId, sessionId)
    const now = new Date()
    const streamId = crypto.randomUUID()
    const id = new ObjectId()
    const trigger = (await agentTriggers().findOne(filter))!

    await proactiveSignals().insertOne({
      ...scope,
      _id: id,
      kind: 'routine_failed',
      severity: 'alert',
      botSessionId: sessionId,
      topicKey: 'build',
      summary: 'The build failed',
      ref: { type: 'trigger', id: trigger._id.toHexString() },
      dedupeKey: streamId,
      createdAt: now,
      expiresAt: new Date(+now + 60_000),
    })
    await agentTriggers().updateOne(filter, {
      $set: {
        heartbeatRun: {
          streamId,
          startedAt: now,
          scheduledFor: now,
          signalIds: [id, new ObjectId()],
        },
      },
    })
    await expect(
      recordFinding(source, streamId, {
        topic_key: 'build',
        priority: 'normal',
        summary: 'Two failures',
      }),
    ).rejects.toThrow()
    await settleRoutine(source, streamId, 'quiet')
    expect((await agentTriggers().findOne(filter))?.heartbeatOutcome).toBe('failed')
    expect((await proactiveSignals().findOne({ _id: id }))?.consumedAt).toBeUndefined()
    expect(await proactiveReports().countDocuments(scope)).toBe(0)
  })

  test('autonomous Watch and Goal receipts survive a silent turn and control just those resources', async () => {
    const { scope, source, binding } = await setup()
    const { sessionId, teamId, ownerId: userId } = source
    const streamId = crypto.randomUUID()
    const ctx = { sessionId, teamId, userId, streamId, turnKey: 'check-key' } as PreviewToolContext
    const filter = proactiveRoutineFilter(teamId, userId, sessionId)
    const now = new Date()

    await agentTriggers().updateOne(filter, {
      $set: { heartbeatRun: { streamId, startedAt: now, scheduledFor: now } },
    })
    agentRuns.set(streamId, { userId, sessionId, streamId, createdAt: Date.now() } as never)
    await agentConversations().updateOne(
      { sessionId },
      {
        $set: {
          claudeCodePreviewContext: {
            activeTurnKey: ctx.turnKey,
            activeTurnStreamId: streamId,
            activeTurnKind: 'proactive',
            proactiveSourceStreamId: streamId,
            activeTurnMessageId: streamId,
            activeTurnOrigin: 'trigger',
          },
        },
      },
    )
    const watch = await createWatch({
      ...scope,
      botSessionId: sessionId,
      streamId,
      autonomous: true,
      severity: 'alert',
      filter: {
        source: 'routine',
        triggerId: (await agentTriggers().findOne(filter))!._id.toHexString(),
      },
      reason: 'Notify me of a deployment failure',
    })
    const goal = await captureWorkspaceGoal(ctx, {
      title: 'Follow up on the build',
      objective: 'Fix CI',
      expected_revision: 0,
    })

    expect(await proactiveReports().countDocuments(scope)).toBe(2)
    await settleRoutine(source, streamId, 'quiet')
    await proactiveReports().updateMany(scope, { $set: { eligibleAt: noon } })
    const batch = (await claimBatch(scope, noon))!

    expect(batch.kind).toBe('receipt')
    expect(await persistBatch(batch, noon)).toBe(true)
    const channel = binding.dm.sessionId
    const { items } = await briefingItems(scope, channel, batch.messageId)

    expect(items).toHaveLength(2)
    const tracked = items.find((item) => item.watch)!
    const started = items.find((item) => item.goalRevision)!

    expect(tracked.confirm).toBe(true)
    expect(tracked.discuss).toBe(false)
    await actOnBriefing(scope, channel, batch.messageId, tracked.index, 'confirm')
    expect((await proactiveWatches().findOne({ _id: watch._id }))?.confirmedAt).toBeInstanceOf(Date)
    await expect(
      actOnBriefing(scope, channel, batch.messageId, tracked.index, 'stop', 1),
    ).rejects.toThrow()
    await expect(
      actOnBriefing(scope, channel, batch.messageId, started.index, 'stop', 99),
    ).rejects.toThrow()
    await actOnBriefing(
      scope,
      channel,
      batch.messageId,
      started.index,
      'stop',
      started.goalRevision,
    )
    expect((await workspaceGoals().findOne({ _id: goal.id }))?.state).toBe('stopped')
    await actOnBriefing(scope, channel, batch.messageId, tracked.index, 'remove')
    expect(await proactiveWatches().findOne({ _id: watch._id })).toBeNull()
    expect(await agentMessages().countDocuments({ sessionId: channel })).toBe(1)
  })

  test('a group gets a clean session and history, and returning to the DM restores its attachment', async () => {
    const { scope, binding } = await setup()
    const { ownerId: userId, teamId } = scope
    const { sessionId } = binding.bot
    const dmId = binding.dm.sessionId
    const groupId = crypto.randomUUID()

    await agentConversations().insertOne({
      sessionId: groupId,
      teamId,
      userId,
      kind: 'channel',
      group: true,
      agentSessionIds: [sessionId],
      title: 'Engineering',
      firstMessage: '',
      createdAt: noon,
      lastActiveAt: noon,
      messageCount: 1,
    })
    const { preparePreviewTurn } = await import('@/routes/agent/chat-preview-prepare')
    const { channelNoticeSender } = await import('./channel-wake')
    const { resolvePreviewToolContext } =
      await import('@/lib/claude-code-preview/preview-tool-context-resolve')
    const bot = async () => (await agentConversations().findOne({ sessionId }))!
    const native = async (openabSessionId: string) => {
      await agentConversations().updateOne(
        { sessionId },
        {
          $set: { claudeCodePreview: { openabSessionId, runtimeUrl: 'http://local.invalid' } },
        },
      )
    }
    const notice = (channel: string, text: string) => ({
      id: crypto.randomUUID(),
      role: 'user' as const,
      metadata: channelNoticeSender(teamId, channel, 'Chat'),
      parts: [{ type: 'text' as const, text }],
    })
    const open = (channel: string, streamId: string) =>
      preparePreviewTurn(
        {
          sessionId,
          teamId,
          userId,
          locale: 'en',
          origin: 'trigger',
          firstMessage: '',
          run: { streamId, channelIds: [channel], channelWoken: true },
          endpoint: { provider: 'claude-code' },
          channelInput: { count: 1, ownerPostIds: [], firstPostIndex: 1 },
          messages: [
            notice(dmId, 'PRIVATE_BINDING_MARKER'),
            {
              id: 'stored',
              role: 'assistant',
              parts: [{ type: 'text', text: 'PRIVATE_BINDING_MARKER' }],
            },
            notice(channel, 'current input'),
          ],
        } as unknown as Parameters<typeof preparePreviewTurn>[0],
        `key-${streamId}`,
      )

    await native('legacy-mixed')
    const dm = await open(dmId, 'dm')

    expect((await bot()).claudeCodePreview).toBeUndefined()
    await native('private-native')
    const group = await open(groupId, 'group')
    const afterGroup = await bot()

    expect(afterGroup.claudeCodePreview).toBeUndefined()
    expect(group.memory).toBeNull()
    expect(group.text).toContain('current input')
    expect(
      [group.message, group.text, group.systemPrompt, group.freshSessionMessage()].join(' '),
    ).not.toContain('PRIVATE_BINDING_MARKER')
    expect(group.systemPrompt).not.toContain(dmId)
    const ctx = { userId, teamId, sessionId }

    expect(
      (await resolvePreviewToolContext({ ...ctx, turn: dm.accessOptions.turn })).turnKey,
    ).toBeUndefined()
    expect(
      await resolvePreviewToolContext({ ...ctx, turn: group.accessOptions.turn }),
    ).toMatchObject({
      activeChannelId: groupId,
      sharedChannel: true,
      turnKey: 'key-group',
      streamId: 'group',
    })
    await native('group-native')
    await open(dmId, 'dm-2')
    expect((await bot()).claudeCodePreview?.openabSessionId).toBe('private-native')
    await open(groupId, 'group-2')
    expect((await bot()).claudeCodePreview?.openabSessionId).toBe('group-native')
  })

  test('stale Bot calls cannot list or remove a Watch between turns', async () => {
    const { scope, source } = await setup()
    const { watchTools } = await import('@/lib/claude-code-preview/preview-tools/watches')
    const watch = await createWatch({
      teamId: scope.teamId,
      ownerId: scope.ownerId,
      botSessionId: source.sessionId,
      filter: { source: 'meeting', titleContains: 'Finance' },
      reason: 'Finance meeting',
    })
    const tools = watchTools({
      sessionId: source.sessionId,
      teamId: scope.teamId,
      userId: scope.ownerId,
      locale: 'en',
      turnKey: 'expired',
      streamId: 'old',
    })

    await expect(
      tools.watch_list.execute!({ label: 'List current watches' }, {} as never),
    ).rejects.toThrow()
    await expect(
      tools.watch_delete.execute!(
        { label: 'Stop a watch', watch_id: watch._id.toHexString() },
        {} as never,
      ),
    ).rejects.toThrow()
    expect(await proactiveWatches().findOne({ _id: watch._id })).toBeTruthy()
  })

  test('a provisioned Chief starts without personal credentials or team connectors', async () => {
    const { binding } = await setup()

    expect(binding.bot.credentialAccess?.personalCredentialIds).toEqual([])
    expect(binding.bot.credentialAccess?.composioConnectionIds).toEqual([])
  })

  test('a durable proactive turn cannot publish even after reporting, and a later ordinary turn can', async () => {
    const { scope, source } = await setup()
    const { ownerId: userId, teamId } = scope
    const { sessionId } = source
    const streamId = crypto.randomUUID()
    const ctx = { userId, teamId, sessionId, streamId, turnKey: 'key' } as PreviewToolContext
    const report = { topic_key: 'incident', priority: 'normal' as const, summary: 'Checkout down' }
    const filter = proactiveRoutineFilter(teamId, userId, sessionId)

    await agentTriggers().updateOne(filter, {
      $set: { heartbeatRun: { streamId, scheduledFor: noon, startedAt: noon } },
    })
    agentRuns.set(streamId, { userId, sessionId, streamId, createdAt: Date.now() } as never)
    const context = { activeTurnKey: 'key', activeTurnStreamId: streamId }

    expect(await verifiedTurn(source, streamId)).toBeNull()
    await agentConversations().updateOne({ sessionId }, {
      $set: {
        claudeCodePreviewContext: {
          ...context,
          activeTurnKind: 'proactive',
          proactiveSourceStreamId: streamId,
        },
      },
    } as never)
    await expect(reportProactive({ ...ctx, turnKey: 'stale' }, report)).rejects.toThrow()
    await expect(reportProactive({ ...ctx, streamId: 'another' }, report)).rejects.toThrow()
    await expect(reportProactive({ ...ctx, streamId: undefined }, report)).rejects.toThrow()
    expect((await reportProactive(ctx, { ...report, topic_key: ' digest:fake' })).status).toBe(
      'suppressed',
    )
    expect((await reportProactive(ctx, report)).status).toBe('recorded')
    expect((await reportProactive(ctx, report)).status).toBe('duplicate')
    expect(await proactiveReports().countDocuments(scope)).toBe(1)
    await expect(assertProactiveMaySend(source, streamId, 'GMAIL_SEND_EMAIL')).rejects.toThrow()
    await settleRoutine(source, streamId, 'quiet')
    expect((await agentTriggers().findOne(filter))?.heartbeatOutcome).toBe('reported')
    expect(await verifiedTurn(source, streamId)).toBeNull()
    agentRuns.delete(streamId)
    const human = crypto.randomUUID()

    agentRuns.set(human, { userId, sessionId, streamId: human, createdAt: Date.now() } as never)
    await agentConversations().updateOne({ sessionId }, {
      $set: {
        claudeCodePreviewContext: {
          activeTurnKey: 'next',
          activeTurnStreamId: human,
          activeTurnKind: 'ordinary',
        },
      },
    } as never)
    await expect(assertProactiveMaySend(source, streamId, 'GMAIL_SEND_EMAIL')).rejects.toThrow()
    await expect(assertProactiveMaySend(source, human, 'GMAIL_SEND_EMAIL')).rejects.toThrow()
    await expect(
      assertProactiveMaySend(source, human, 'GMAIL_SEND_EMAIL', userId, 'key'),
    ).rejects.toThrow()
    expect(
      await assertProactiveMaySend(source, human, 'GMAIL_SEND_EMAIL', userId, 'next'),
    ).toBeUndefined()
  })
})
