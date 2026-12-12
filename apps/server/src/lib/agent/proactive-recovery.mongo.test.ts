import { describe, test, expect } from 'bun:test'

import { checking, installProactiveFixture, later, noon, setup } from '../../../fixtures/proactive'

import { proactiveOwners } from './chief-store'
import { agentConversations, agentMessages } from './db/shared'
import { proactiveRoutineFilter } from './proactive'
import { claimBatch } from './proactive-claims'
import { announceBriefing } from './proactive-delivery'
import { executeDraft, proactiveDrafts } from './proactive-drafts'
import { persistBatch } from './proactive-persist'
import { recordFinding } from './proactive-reports'
import { proactiveDeliveries, proactiveReports } from './proactive-store'
import { createWatch } from './proactive-watches'
import { reconcileLostHeartbeat, settleRoutine } from './routine-heartbeat'
import { agentRuns } from './run-admission'
import { agentTriggers } from './trigger-db'
import { serializeTrigger } from './trigger-service/shared'
import { testFireTrigger } from './trigger-service/test-fire'

describe.skipIf(!process.env.TEST_MONGODB_URI)('proactive recovery', () => {
  installProactiveFixture()

  for (const spent of [0, 3])
    test(`a Watch cannot bypass the normal allowance with ${String(spent)} slots spent`, async () => {
      const { source, scope, row } = await setup()
      const { streamId, filter } = await checking(source)
      const trigger = (await agentTriggers().findOne(filter))!

      await agentTriggers().updateOne(filter, { $set: { 'heartbeatRun.manual': false } })
      await createWatch({
        ...scope,
        botSessionId: source.sessionId,
        streamId,
        autonomous: true,
        reason: 'Build changes',
        filter: { source: 'routine', triggerId: trigger._id.toHexString() },
      })
      const finding = { ...row('unrelated article'), streamId }

      await proactiveReports().insertOne(finding)
      await proactiveReports().updateMany(scope, { $set: { createdAt: noon, eligibleAt: later } })
      await proactiveOwners().updateOne(scope, {
        $set: { budget: { day: '2026-01-01', spent, lastAt: noon } },
      })
      await settleRoutine(source, streamId, 'quiet')
      const batch = (await claimBatch(scope, later))!

      expect(batch.kind).toBe(spent === 3 ? 'receipt' : 'normal')
      expect(batch.reportIds.includes(finding._id)).toBe(spent === 0)
      expect(await persistBatch(batch, later)).toBe(true)
      expect((await proactiveOwners().findOne(scope))?.budget?.spent).toBe(spent === 3 ? 3 : 1)
      const result = await proactiveReports().findOne({ _id: finding._id })

      expect(result?.status).toBe(spent === 3 ? 'pending' : 'delivered')
      if (spent === 3) expect(result?.forBriefing).toBe(true)
      expect((await proactiveReports().findOne({ ...scope, kind: 'watch' }))?.status).toBe(
        'delivered',
      )
    })

  test('a manual check joins overlapping requests, keeps its identity across recovery and never repeats a delivered result', async () => {
    const { source, scope } = await setup()
    const filter = proactiveRoutineFilter(source.teamId, source.ownerId, source.sessionId)
    const current = async () => (await agentTriggers().findOne(filter))!
    const id = (await current())._id.toHexString()
    const check = (key: string) => testFireTrigger(id, source.ownerId, undefined, key)

    await Promise.all([check('click-1'), check('click-1'), check('click-2')])
    const queued = await current()

    expect(queued.heartbeatRequestKeys).toHaveLength(2)
    expect(serializeTrigger(queued)).toMatchObject({ proactive: { checkState: 'queued' } })
    expect(serializeTrigger(queued, false, false)).toHaveProperty('proactive', {})
    const { streamId } = await checking(source, queued.heartbeatOccurrence)

    expect(serializeTrigger(await current())).toMatchObject({
      proactive: { checkState: 'checking' },
    })
    await reconcileLostHeartbeat(await current())
    agentRuns.delete(streamId)
    const retry = await current()

    expect(retry.heartbeatOccurrence).toBe(queued.heartbeatOccurrence)
    expect(serializeTrigger(retry)).toMatchObject({ proactive: { checkState: 'recovery' } })
    const next = await checking(source, retry.heartbeatOccurrence)

    await recordFinding(source, next.streamId, {
      topic_key: 'task:packing',
      summary: 'Order is packed',
      priority: 'normal',
    })
    expect(await proactiveReports().countDocuments({ ...scope, status: 'delivered' })).toBe(1)
    await reconcileLostHeartbeat(await current())
    await check('click-1')
    await check('click-2')
    const closed = await current()

    expect(closed.heartbeatRequested).toBeUndefined()
    expect(closed.heartbeatRun).toBeUndefined()
    expect(closed.heartbeatOutcome).toBe('reported')
    expect(serializeTrigger(closed)).toMatchObject({ proactive: { findings: 1, delivered: 1 } })
    expect(serializeTrigger(closed)).not.toHaveProperty('lastCheckId')
    expect(await proactiveReports().countDocuments(scope)).toBe(1)
    await check('click-3')
    const quiet = await checking(source, (await current()).heartbeatOccurrence)

    await settleRoutine(source, quiet.streamId, 'quiet')
    expect((await current()).heartbeatOutcome).toBe('quiet')
    expect(serializeTrigger(await current())).not.toHaveProperty('proactive.findings')
  })

  test('a lost Gmail response can only be recovered from a unique matching draft on the same thread', async () => {
    const { source } = await setup()
    const { turnKey, streamId, filter } = await checking(source)
    const args = {
      thread_id: 'thread',
      recipient_email: 'test@example.com',
      subject: 'Schedule',
      body: 'Private reply',
    }
    let creates = 0
    let results: unknown[] = []
    const execute = (tool: string) => {
      if (tool === 'GMAIL_CREATE_EMAIL_DRAFT') {
        creates++
        throw new Error('Connection lost')
      }
      expect(tool).toBe('GMAIL_LIST_DRAFTS')

      return Promise.resolve({ data: { drafts: results } })
    }
    const draft = (key: string = turnKey) =>
      executeDraft({
        scope: source,
        actorId: source.ownerId,
        streamId,
        turnKey: key,
        account: 'mail',
        args,
        execute,
      })

    await expect(draft('expired')).rejects.toMatchObject({ status: 403 })
    await expect(draft()).rejects.toMatchObject({ code: 'draft_uncertain' })
    const saved = (await proactiveDrafts().findOne(source))!

    expect(JSON.stringify(saved)).not.toContain(args.body)
    expect(JSON.stringify(saved)).not.toContain(args.recipient_email)
    expect((await agentTriggers().findOne(filter))?.draftReview).toBe(true)
    const match = { ...args, id: 'draft1', timestamp: Date.now() }

    results = [{ ...match, thread_id: 'other' }]
    await expect(draft()).rejects.toMatchObject({ code: 'draft_uncertain' })
    results = [match, { ...match, id: 'draft2' }]
    await expect(draft()).rejects.toMatchObject({ code: 'draft_uncertain' })
    results = [match]
    await expect(draft()).resolves.toMatchObject({ data: { id: 'draft1', already_created: true } })
    expect((await agentTriggers().findOne(filter))?.draftReview).toBeUndefined()
    await expect(draft()).resolves.toMatchObject({ data: { id: 'draft1' } })
    expect(creates).toBe(1)
  })

  test('a lost run during creation recovers from the next page of Drafts before a late response arrives', async () => {
    const { source } = await setup()
    const first = await checking(source)
    const args = {
      recipient_email: 'test@example.com',
      subject: 'Meeting',
      body: 'Private reply',
      thread_id: 'meeting',
    }
    const trigger = async () => (await agentTriggers().findOne(first.filter))!
    const request = { scope: source, actorId: source.ownerId, account: 'mail', args }
    const calls: string[] = []
    let recovered: unknown

    const late = await executeDraft({
      ...request,
      streamId: first.streamId,
      turnKey: first.turnKey,
      execute: async (tool) => {
        calls.push(tool)
        await reconcileLostHeartbeat(await trigger())
        agentRuns.delete(first.streamId)
        const pending = await trigger()

        expect(pending.draftReview).toBe(true)
        expect((await proactiveDrafts().findOne(source))?.state).toBe('uncertain')
        const retry = await checking(source, pending.heartbeatOccurrence)

        recovered = await executeDraft({
          ...request,
          streamId: retry.streamId,
          turnKey: retry.turnKey,
          execute: (operation, input) => {
            calls.push(operation)
            const data = input.page_token
              ? { drafts: [{ ...args, id: 'only', timestamp: Date.now() }] }
              : { drafts: [], nextPageToken: 'next' }

            return Promise.resolve({ data })
          },
        })

        return { data: { id: 'only' } }
      },
    })

    expect(recovered).toMatchObject({ data: { id: 'only', already_created: true } })
    expect(late).toMatchObject({ data: { id: 'only' } })
    expect(calls).toEqual(['GMAIL_CREATE_EMAIL_DRAFT', 'GMAIL_LIST_DRAFTS', 'GMAIL_LIST_DRAFTS'])
    expect((await trigger()).draftReview).toBeUndefined()
    expect(await proactiveDrafts().countDocuments({ ...source, state: 'confirmed' })).toBe(1)
  })

  test('a successful envelope without a draft id still needs evidence, even after recovery', async () => {
    const { source } = await setup()
    const first = await checking(source)
    const args = { recipient_email: 'test@example.com', subject: 'Schedule', body: 'Private draft' }
    let creates = 0
    const attempt = (run: typeof first) =>
      executeDraft({
        scope: source,
        actorId: source.ownerId,
        streamId: run.streamId,
        turnKey: run.turnKey,
        account: 'mail',
        args,
        execute: (slug) => {
          if (slug === 'GMAIL_CREATE_EMAIL_DRAFT') {
            creates++

            return Promise.resolve({ successful: true, data: {} })
          }

          return Promise.resolve({ data: { response_data: { drafts: [] } } })
        },
      })

    await expect(attempt(first)).rejects.toMatchObject({ code: 'draft_uncertain' })
    agentRuns.delete(first.streamId)
    const second = await checking(source)

    await expect(attempt(second)).rejects.toMatchObject({ code: 'draft_uncertain' })
    expect(creates).toBe(1)
    expect((await agentTriggers().findOne(first.filter))?.draftReview).toBe(true)
  })

  test('overlapping attempts create one draft, even when the second starts before the response', async () => {
    const { source } = await setup()
    const { turnKey, streamId, filter } = await checking(source)
    const args = {
      thread_id: 'thread',
      recipient_email: 'test@example.com',
      subject: 'Schedule',
      body: 'Private reply',
    }
    let creates = 0
    const execute = (tool: string) => {
      if (tool === 'GMAIL_LIST_DRAFTS') return Promise.resolve({ data: { drafts: [] } })
      creates++

      return Promise.resolve({ successful: true, data: { id: 'only' } })
    }
    const draft = () =>
      executeDraft({
        scope: source,
        actorId: source.ownerId,
        streamId,
        turnKey,
        account: 'mail',
        args,
        execute,
      })
    const results = await Promise.allSettled([draft(), draft(), draft()])

    expect(results.some((r) => r.status === 'fulfilled')).toBe(true)
    expect(creates).toBe(1)
    expect((await proactiveDrafts().findOne(source))?.state).toBe('confirmed')
    expect((await agentTriggers().findOne(filter))?.draftReview).toBeUndefined()
  })

  for (const read of [false, true])
    test(`push retry ${
      read ? 'stops on read' : 'continues on pending devices'
    } without a second DM`, async () => {
      const { scope, row, binding } = await setup()

      await proactiveReports().insertOne(row('brief'))
      const batch = (await claimBatch(scope, later))!

      expect(await persistBatch(batch, later)).toBe(true)
      const state = async () => (await proactiveDeliveries().findOne({ _id: batch._id }))!
      let calls = 0
      const notify: NonNullable<Parameters<typeof announceBriefing>[2]> = async (
        _user,
        _push,
        attempt,
      ) => {
        calls++
        if (calls === 1) {
          await attempt.begin(['ios', 'android'])
          await attempt.complete('ios')

          return false
        }
        expect(attempt.remaining).toEqual(['android'])
        await attempt.complete('android')

        return true
      }

      expect(await announceBriefing(later, batch._id, notify)).toBe(true)
      expect((await state()).pendingDevices).toEqual(['android'])
      expect(await announceBriefing(later, batch._id, notify)).toBe(false)
      const sessionId = binding.dm.sessionId

      if (read)
        await agentConversations().updateOne(
          { sessionId },
          { $set: { readSeq: (await state()).activitySeq } },
        )
      expect(await announceBriefing(new Date(later.getTime() + 30_001), batch._id, notify)).toBe(
        true,
      )
      expect((await state()).announcedAt).toBeDefined()
      expect((await state()).pendingDevices).toBeUndefined()
      expect(calls).toBe(read ? 1 : 2)
      expect(await agentMessages().countDocuments({ sessionId })).toBe(1)
    })
})
