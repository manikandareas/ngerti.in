import { describe, test, expect } from 'bun:test'
import { ObjectId } from 'mongodb'

import { goalTools } from '@/lib/claude-code-preview/preview-tools/goals'
import { watchTools } from '@/lib/claude-code-preview/preview-tools/watches'

import {
  checking,
  installProactiveFixture,
  later,
  noon,
  setup,
  specialist,
} from '../../../fixtures/proactive'

import { assignBotTask } from './bot-assignments'
import { channelNoticeSender } from './channel-wake'
import { postText } from './db/channels'
import { agentConversations, agentMessages } from './db/shared'
import { claimBatch } from './proactive-claims'
import { persistBatch } from './proactive-persist'
import {
  briefingAssignment,
  briefingContext,
  briefingReply,
  clarifiedBriefing,
  rememberBriefingQuestion,
} from './proactive-replies'
import { recordFinding } from './proactive-reports'
import { proactiveSignals, signalContext } from './proactive-signals'
import { proactiveReports } from './proactive-store'
import { createWatch, proactiveWatches } from './proactive-watches'
import { agentRuns } from './run-admission'
import { agentTriggers } from './trigger-db'
import { workspaceBoard, workspaceBoards } from './workspace-board-store'
import { workspaceGoals } from './workspace-goals'

import type { AgentMessage } from './db/shared'

async function twoDeliveries(duplicateLabel = false) {
  const { scope, row, binding } = await setup()
  const maya = await specialist(scope, 'Maya')
  const luna = await specialist(scope, duplicateLabel ? 'Maya' : 'Luna')
  const channel = binding.dm.sessionId
  const actor = {
    userId: scope.ownerId,
    teamId: scope.teamId,
    sessionId: binding.bot.sessionId,
    turnKey: 'channel-turn',
    locale: 'id',
  }
  const deliver = async (topic: string, bot: string, offset: number) => {
    await proactiveReports().insertOne(row(topic, 'normal', new Date(noon.getTime() + offset), bot))
    const now = new Date(later.getTime() + offset)
    const batch = (await claimBatch(scope, now))!

    expect(await persistBatch(batch, now)).toBe(true)

    return batch.messageId
  }
  const first = await deliver('warehouse', maya.sessionId, 0)
  const second = await deliver(duplicateLabel ? 'warehouse' : 'deployment', luna.sessionId, 120_000)
  const post = async (text: string, index: number, quote?: string) => {
    const entry: AgentMessage = {
      sessionId: channel,
      userId: scope.ownerId,
      role: 'user',
      messageId: crypto.randomUUID(),
      createdAt: later,
      updatedAt: later,
      index,
      parts: [{ type: 'text', text }],
      metadata: {
        source: 'ngertiin',
        version: 1,
        sender: { type: 'user', id: scope.ownerId, displayName: 'Owner' },
        sentAt: later.toISOString(),
        ...(quote ? { replyTo: { id: quote, authorName: 'Chief', text: 'A forged claim' } } : {}),
      },
    }

    await agentMessages().insertOne(entry)

    return entry
  }
  const bind = async (
    posts: AgentMessage[],
    answers: Parameters<typeof briefingContext>[4] = [],
  ) => {
    const ids = posts.map((entry) => entry.messageId)
    const result = await briefingContext(scope, actor.sessionId, channel, ids, answers)

    await agentConversations().updateOne(
      { sessionId: actor.sessionId },
      {
        $set: {
          claudeCodePreviewContext: {
            activeTurnKey: actor.turnKey,
            activeChannelId: channel,
            briefingPostIds: [...ids, ...answers.map((answer) => answer.postId)],
            briefingRequests: result.requests,
          },
        },
      },
    )

    return result
  }
  const assignment = (worker: string, key?: string) =>
    briefingAssignment(actor, worker, [channel], key)
  const reply = (entry: AgentMessage) => briefingReply(scope, actor.sessionId, entry)

  return { scope, channel, actor, maya, luna, first, second, post, bind, assignment, reply }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('briefing replies', () => {
  installProactiveFixture()

  test('group tools cannot list or remove private Watches, inspect private Goals or outlive membership', async () => {
    const { scope, source, binding } = await setup()
    const { ownerId: userId, teamId, sessionId } = source
    const groupId = crypto.randomUUID()
    const streamId = crypto.randomUUID()
    const turnKey = 'group-turn'
    const ctx = {
      userId,
      teamId,
      sessionId,
      streamId,
      turnKey,
      activeChannelId: groupId,
      sharedChannel: true as const,
      locale: 'en',
    }
    const sender = { type: 'user' as const, id: userId, displayName: 'Owner' }
    const post: AgentMessage = {
      userId,
      sessionId: groupId,
      role: 'user',
      messageId: crypto.randomUUID(),
      index: 0,
      createdAt: noon,
      updatedAt: noon,
      parts: [{ type: 'text', text: 'Watch this routine' }],
      metadata: { version: 1, source: 'ngertiin', sender, sentAt: noon.toISOString() },
    }

    await agentConversations().insertOne({
      teamId,
      userId,
      sessionId: groupId,
      kind: 'channel',
      group: true,
      agentSessionIds: [sessionId],
      generalAccess: 'none',
      title: 'Team',
      firstMessage: '',
      messageCount: 1,
      createdAt: noon,
      lastActiveAt: noon,
    })
    agentRuns.set(streamId, {
      userId,
      sessionId,
      streamId,
      channelIds: [groupId],
      createdAt: Date.now(),
    } as never)
    await agentConversations().updateOne(
      { sessionId },
      {
        $set: {
          claudeCodePreviewContext: {
            activeTurnStreamId: streamId,
            activeTurnKey: turnKey,
            activeChannelId: groupId,
            sharedChannel: true,
            activeTurnKind: 'ordinary',
            activeTurnMessageId: 'notice',
          },
        },
      },
    )
    await agentMessages().insertMany([
      post,
      {
        ...post,
        sessionId,
        messageId: 'notice',
        metadata: {
          ...channelNoticeSender(teamId, groupId, 'Team'),
          channelPost: { id: post.messageId, sender, text: 'Watch this routine', more: 0 },
        },
      },
    ])
    const hidden = await createWatch({
      ...scope,
      botSessionId: sessionId,
      filter: { source: 'meeting', titleContains: 'Finance' },
      reason: 'Private',
    })
    const tools = watchTools(ctx)
    const list = () => tools.watch_list.execute!({ label: 'List group watches' }, {} as never)
    const remove = (id: string) =>
      tools.watch_delete.execute!({ label: 'Stop watching', watch_id: id }, {} as never)

    expect(await list()).toEqual({ watches: [] })
    await expect(remove(hidden._id.toHexString())).rejects.toThrow('Watch not found')
    const trigger = (await agentTriggers().findOne({ teamId, userId, targetSessionId: sessionId }))!
    const watch = (await tools.watch_create.execute!(
      {
        label: 'Watch this routine',
        filter: { source: 'routine', triggerId: trigger._id.toHexString() },
        reason: 'Group status',
      },
      {} as never,
    )) as { watch_id: string }

    expect(await list()).toMatchObject({
      watches: [{ id: watch.watch_id, reason: 'Group status' }],
    })
    expect(await remove(watch.watch_id)).toEqual({ deleted: true })
    expect(await proactiveWatches().countDocuments({ _id: hidden._id })).toBe(1)
    await workspaceGoals().insertOne({
      ...source,
      _id: crypto.randomUUID(),
      title: 'Private',
      updatedAt: noon,
    } as never)
    const goals = (group_id?: string) =>
      goalTools(ctx).list_goals.execute!({ label: 'List goals', group_id }, {} as never)

    expect(await goals()).toEqual({ goals: [] })
    await expect(goals(binding.dm.sessionId)).rejects.toThrow('Group Chat not found')
    await agentConversations().updateOne({ sessionId: groupId }, { $set: { agentSessionIds: [] } })
    await expect(list()).rejects.toThrow('Only the owner')
    await expect(goals()).rejects.toThrow('Group Chat not found')
  })

  test('each summary keeps only its own source from a real check, including after a card is moved', async () => {
    const { scope, source, binding } = await setup()
    const { filter, streamId } = await checking(source)
    const boardId = crypto.randomUUID()
    const cardId = crypto.randomUUID()

    await workspaceBoards().insertOne({ ...scope, _id: boardId, visibility: 'team' } as never)
    await workspaceBoard().insertOne({
      ...scope,
      _id: cardId,
      boardId,
      assignee_agent_id: source.sessionId,
    } as never)
    const trigger = (await agentTriggers().findOne(filter))!
    const base = {
      ...scope,
      botSessionId: source.sessionId,
      severity: 'info' as const,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    }
    const card = {
      ...base,
      _id: new ObjectId(),
      kind: 'card_changed_by_person' as const,
      ref: { type: 'card' as const, id: cardId, boardId },
      topicKey: `card:${cardId}`,
      summary: 'Private board details',
      dedupeKey: crypto.randomUUID(),
    }
    const routine = {
      ...base,
      _id: new ObjectId(),
      kind: 'routine_failed' as const,
      ref: { type: 'trigger' as const, id: trigger._id.toHexString() },
      topicKey: 'routine:build',
      summary: 'Build failed',
      dedupeKey: crypto.randomUUID(),
    }

    await proactiveSignals().insertMany([routine, card])
    await agentTriggers().updateOne(filter, {
      $set: { 'heartbeatRun.manual': false, 'heartbeatRun.signalIds': [card._id, routine._id] },
    })
    const signals = signalContext([card, routine])
    const report = (index: number, topic: string, summary: string) =>
      recordFinding(source, streamId, {
        priority: 'normal',
        topic_key: topic,
        summary,
        source_index: index,
      })

    await expect(report(2, card.topicKey, card.summary)).rejects.toMatchObject({
      code: 'report_source_required',
    })
    await expect(report(3, routine.topicKey, routine.summary)).rejects.toMatchObject({
      code: 'report_source_required',
    })
    for (const signal of signals) await report(signal.source_index, signal.topicKey, signal.summary)
    const rows = await proactiveReports().find(scope).toArray()

    expect(rows).toHaveLength(2)
    expect(rows.find((row) => row.topic === card.topicKey)?.refs.signals).toEqual([
      { ref: card.ref },
    ])
    expect(rows.find((row) => row.topic === routine.topicKey)?.refs.signals).toEqual([
      { ref: routine.ref },
    ])
    // Use the fixture clock to exercise an in-hours combined delivery.
    await proactiveReports().updateMany(scope, { $set: { createdAt: noon, eligibleAt: later } })
    const batch = (await claimBatch(scope, later))!

    expect(batch.reportIds).toHaveLength(2)
    await workspaceBoard().updateOne({ _id: cardId }, { $set: { boardId: crypto.randomUUID() } })
    expect(await persistBatch(batch, later)).toBe(true)
    const post = await agentMessages().findOne({
      sessionId: binding.dm.sessionId,
      messageId: batch.messageId,
    })

    expect(postText(post?.parts)).toContain('Build failed')
    expect(postText(post?.parts)).not.toContain('Private board details')
    expect(await proactiveReports().findOne({ ...scope, topic: card.topicKey })).toMatchObject({
      status: 'quarantined',
    })
  })

  test('name and topic can select an earlier visible briefing, and a conflicting explicit quote cannot redirect it', async () => {
    const { post, reply, maya, luna, first, second } = await twoDeliveries()

    expect((await reply(await post('Ask Maya to follow up', 2)))?.workerBotId).toBe(maya.sessionId)
    expect((await reply(await post('Tindak lanjuti soal warehouse', 3)))?.workerBotId).toBe(
      maya.sessionId,
    )
    expect((await reply(await post('Ask them to handle it', 4)))?.workerBotId).toBeUndefined()
    expect(
      (await reply(await post('Ask Maya to follow up', 5, second)))?.workerBotId,
    ).toBeUndefined()
    expect((await reply(await post('Please follow up', 6, first)))?.workerBotId).toBe(
      maya.sessionId,
    )
    expect((await reply(await post('Check deployment', 7)))?.workerBotId).toBe(luna.sessionId)
    expect(await reply(await post('Ask Maya to create a new project', 8))).toBeUndefined()
    expect(
      (await reply(await post('Ask Rob to follow up with Maya', 9)))?.workerBotId,
    ).toBeUndefined()
  })

  test('indistinguishable choices ask for a direct reply and cannot authorize an assignment', async () => {
    const { post, reply, bind, assignment, maya, first } = await twoDeliveries(true)
    const entry = await post('Ask them to handle it', 2)
    const ambiguous = (await reply(entry))!

    expect(ambiguous.options).toBeUndefined()
    expect(ambiguous.guidance).toContain('reply directly')
    expect(ambiguous.workerBotId).toBeUndefined()
    await bind([entry])
    await expect(assignment(maya.sessionId, ambiguous.requestId)).rejects.toThrow(
      'request_user_decision',
    )
    const direct = await post('Please follow up', 3, first)

    await bind([direct])
    expect((await assignment(maya.sessionId))?.requestingMessageId).toBe(direct.messageId)
  })

  test('a held file, a moving read cursor and two queued owner posts cannot change assignment identity', async () => {
    const { post, reply, maya, luna, first, second, channel, actor, assignment, bind } =
      await twoDeliveries()
    const one = await post('Tindak lanjuti', 2, first)
    const two = await post('Please follow up', 3, second)
    const mayaReply = (await reply(one))!
    const lunaReply = (await reply(two))!

    await bind([one, two])
    await agentConversations().updateOne(
      { sessionId: channel },
      { $set: { [`agentReadIndex.${actor.sessionId}`]: 0 } },
    )
    await expect(assignment(luna.sessionId, 'guessed')).rejects.toThrow()
    await expect(assignment(luna.sessionId, mayaReply.requestId)).rejects.toThrow()
    expect((await assignment(maya.sessionId, mayaReply.requestId))?.requestingMessageId).toBe(
      one.messageId,
    )
    expect((await assignment(luna.sessionId, lunaReply.requestId))?.requestingMessageId).toBe(
      two.messageId,
    )
    await agentConversations().updateOne(
      { sessionId: channel },
      { $set: { [`agentReadIndex.${actor.sessionId}`]: 7 } },
    )
    expect((await assignment(maya.sessionId, mayaReply.requestId))?.requestingMessageId).toBe(
      one.messageId,
    )
    await agentMessages().deleteOne({ messageId: one.messageId })
    await expect(assignment(maya.sessionId, mayaReply.requestId)).rejects.toThrow()
  })

  test('an old caller cannot borrow the current assignment stream', async () => {
    const { channel, actor, maya, first, post, bind } = await twoDeliveries()

    await bind([await post('Please follow up', 2, first)])
    const current = crypto.randomUUID()

    agentRuns.set(current, {
      userId: actor.userId,
      sessionId: actor.sessionId,
      streamId: current,
      createdAt: Date.now(),
      channelIds: [channel],
    } as never)
    await agentConversations().updateOne(
      { sessionId: actor.sessionId },
      {
        $set: {
          'claudeCodePreviewContext.activeTurnKind': 'ordinary',
          'claudeCodePreviewContext.activeTurnStreamId': current,
        },
      },
    )
    const attempt = (streamId?: string) =>
      assignBotTask(
        { ...actor, streamId },
        {
          requestId: 'unbound',
          workerBotId: maya.sessionId,
          instruction: 'Follow up',
          completionCriteria: ['Complete'],
        },
      )

    await expect(attempt('stale')).rejects.toThrow('verified owner request')
    await expect(attempt()).rejects.toThrow('verified owner request')
  })

  test('clarification keeps the original owner post and refuses a withdrawn source', async () => {
    const { scope, channel, actor, maya, luna, post, bind, reply, assignment } =
      await twoDeliveries()
    const entry = await post('Ask them to handle it', 2)
    const ambiguous = (await reply(entry))!

    expect(ambiguous.options).toHaveLength(2)
    await bind([entry])
    await expect(assignment(maya.sessionId)).rejects.toThrow('request_user_decision')
    await rememberBriefingQuestion(
      { ...actor, activeChannelId: channel },
      'card',
      ambiguous.options,
    )
    const answer = async (text: string) =>
      clarifiedBriefing(scope, actor.sessionId, channel, 'card', text)
    const originalLabel = ambiguous.options!.find((option) => option.startsWith('Maya'))!
    const choice = (await answer('Maya'))!

    expect(choice).toEqual(
      (await answer(ambiguous.options!.find((option) => option.startsWith('Maya'))!))!,
    )
    await agentConversations().updateOne({ sessionId: maya.sessionId }, { $set: { title: 'Mira' } })
    expect(await answer(originalLabel)).toEqual(choice)
    await bind([], [choice])
    expect(await assignment(maya.sessionId)).toEqual({
      requestId: ambiguous.requestId,
      requestingMessageId: entry.messageId,
    })
    await expect(assignment(luna.sessionId)).rejects.toThrow()
    await agentConversations().updateOne(
      { sessionId: maya.sessionId },
      { $set: { archivedAt: new Date() } },
    )
    await expect(assignment(maya.sessionId)).rejects.toThrow()
    expect((await answer('Maya'))?.needsChoice).toBe(true)
    const unavailable = (await answer(originalLabel))!

    expect(unavailable.references).toEqual([])
    await bind([], [unavailable])
    await expect(assignment(luna.sessionId)).rejects.toThrow()
  })
})
