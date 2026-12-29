import { afterEach, beforeEach, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { FakeCoordinationStore } from '@/lib/test/fake-coordination-store'

import { startConversationTurn } from './conversation-turn'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
  hasPendingUserMessage,
} from './pending-messages'
import { listPendingUserMessages, queueHead } from './pending-queue'
import { startQueuedTurn } from './queued-turn'
import { agentRunSessionReservationKey, agentRunSessionReservations } from './run-activity'
import { checkQueuedPlacement } from './routine-placement'
import { installQueuedTurnStarter } from './session-released'
import { recordDirectWork, resolveWorkChat, workInput } from './work-chat'
import { ownerWorkBrief } from './work-brief'
import { workOrigin } from './work-links'
import { readState } from './work-read-state'
import { eligibleResult, postResult, reserveResult } from './work-result'

import type { AgentConversation } from './db'
import type { TaskReport } from './task-reports'
import type { WorkLink } from './work-binding'

const store = new FakeCoordinationStore()
const owner = { userId: 'owner', teamId: 'team' }
const actor = { ...owner, sessionId: 'bot', locale: 'en' }
const turn = { ...actor, streamId: 'stream', turnKey: 'turn' }
const createdAt = new Date(100)
const link: WorkLink = {
  ...owner,
  _id: 'action',
  targetId: 'worker',
  sourceId: 'bot',
  originId: 'dm',
  originMessageId: 'request',
  action: 'create',
  requestId: 'first',
  messageId: 'dispatch',
  signature: 'first',
  createdAt,
  status: 'started',
}
const result = { reportId: 'report', channelId: 'dm' }
const report: TaskReport = {
  ...owner,
  _id: result.reportId,
  sessionId: 'worker',
  parentSessionId: 'bot',
  promptMessageId: 'dispatch',
  reportId: 'answer',
  status: 'done',
  summary: 'Three plans compared',
  createdAt: new Date(200),
}
const conversation = (id: string) =>
  store.rows.agent_conversations!.find((row) => row.sessionId === id) as AgentConversation
const task = () => conversation('worker')
const dm = () => conversation('dm')
const parent = () => conversation('bot')

useDb({ db: () => ({ collection: store.collection }) })
useAgentDb({ getConversationBySessionId: async (id) => conversation(id) })
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) })
afterEach(async () => {
  await clearPendingUserMessages('owner', 'worker')
})
beforeEach(() => {
  store.rows = {
    agent_conversations: [
      {
        ...actor,
        avatar: 'avatar',
        claudeCodePreviewContext: {
          activeTurnStreamId: 'stream',
          activeTurnKey: 'turn',
          activeTaskReportId: 'report',
          activeChannelId: 'dm',
          workPostIndices: [1, 2],
        },
      },
      {
        ...owner,
        sessionId: 'dm',
        kind: 'channel',
        agentSessionIds: ['bot'],
        generalAccess: 'none',
      },
      {
        ...owner,
        sessionId: 'worker',
        title: 'Prices',
        parentSessionId: 'bot',
        generalAccess: 'none',
        lastActiveAt: createdAt,
        delegation: { flow: true, originId: 'dm' },
        taskReport: { id: report._id, status: report.status, at: report.createdAt },
      },
    ],
    agent_messages: ['request', 'unrelated', 'not-in-turn'].map((messageId, i) => ({
      ...owner,
      sessionId: 'dm',
      messageId,
      index: i + 1,
      metadata: { sender: { id: owner.userId, type: 'user' } },
      parts: [{ type: 'text', text: messageId }],
    })),
    agent_work_links: [{ ...link }],
    agent_task_reports: [{ ...report }],
  }
})

test('copy only an active owner text post from the current private DM into a brief', async () => {
  const ctx = { ...turn, activeChannelId: 'dm', dmPostIndices: [1, 3] }
  const context = parent().claudeCodePreviewContext!
  const message = store.rows.agent_messages![0]!
  const metadata = {
    version: 1,
    source: 'ngertiin',
    sentAt: createdAt.toISOString(),
    sender: { id: owner.userId, type: 'user', displayName: 'Owner' },
  }
  const read = (index = 1) => ownerWorkBrief(ctx, index, 'Verify the result.')

  message.role = 'user'
  message.metadata = metadata
  context.activeTurnKind = 'ordinary'
  await expect(read()).rejects.toThrow('explicit brief')
  delete context.activeTaskReportId
  expect(await read()).toContain('<delegated-request>\nrequest\n</delegated-request>')
  message.excludedFromContext = true
  await expect(read()).rejects.toThrow('explicit brief')
  delete message.excludedFromContext
  await expect(read(2)).rejects.toThrow('explicit brief')
  await expect(read(3)).rejects.toThrow('explicit brief')
  await expect(ownerWorkBrief({ ...ctx, streamId: 'stale' }, 1, 'Go')).rejects.toThrow('explicit brief')
  dm().participantIds = ['other']
  await expect(read()).rejects.toThrow('explicit brief')
  delete dm().participantIds
  message.metadata = { ...metadata, replyTo: { authorName: 'Another', text: 'Quoted' } }
  await expect(read()).rejects.toThrow('explicit brief')
  message.metadata = { ...metadata, sender: { ...metadata.sender, type: 'agent', onBehalfOf: { id: 'owner' } } }
  await expect(read()).rejects.toThrow('explicit brief')
  message.metadata = metadata
  message.parts = [{ type: 'text', text: 'Check' }, { type: 'file', url: 'file' }]
  await expect(read()).rejects.toThrow('explicit brief')
  message.parts = [{ type: 'text', text: 'Key sk-' + 'a'.repeat(48) }]
  await expect(read()).rejects.toThrow('explicit brief')
})

test('a ready handoff is persisted and woken immediately without an offline retry', async () => {
  const id = 'delegation-worker'
  const seen = Promise.withResolvers<string>()

  task().runtimeId = 'runtime-a'
  parent().providerConnectionId = 'selected'

  installQueuedTurnStarter(async (user, session) => {
    if (await hasPendingUserMessage(user, session, id)) seen.resolve(session)
  })
  try {
    const receipt = await startConversationTurn(
      {
        ...owner,
        targetSessionId: 'worker',
        messageId: id,
        locale: 'en',
        persistBeforeStart: true,
        workBrief: 'Prepare a table.',
      },
      task(),
      'Compare prices',
      'agent.thread',
      {
        version: 1,
        source: 'agent.thread',
        sender: { type: 'agent', id: 'bot', displayName: 'Bot' },
        sentAt: createdAt.toISOString(),
      },
    )

    expect(receipt.status).toBe('queued')
    expect(await seen.promise).toBe('worker')
    const [message] = await listPendingUserMessages('owner', 'worker')

    expect(message?.placementRevision).toBeTruthy()
    await checkQueuedPlacement(message!, task())
    parent().providerConnectionId = 'different'
    await expect(checkQueuedPlacement(message!, task())).rejects.toThrow('destination changed')
    parent().providerConnectionId = 'selected'
    task().runtimeId = 'runtime-b'
    await expect(checkQueuedPlacement(message!, task())).rejects.toThrow('destination changed')
  } finally {
    installQueuedTurnStarter(startQueuedTurn)
  }
}, 1000)

test('each result and revision runs alone even when the same sender has other messages', () => {
  const normal = buildPendingUserMessage({ renderedText: 'Notice', source: 'agent.thread' })
  const returning = { ...normal, id: 'task-report-1', taskResult: result }
  const revision = { ...normal, id: 'work-1', workBrief: 'Private guidance' }

  expect(queueHead([normal, returning, revision], 'owner')).toEqual([normal])
  expect(queueHead([returning, normal, revision], 'owner')).toEqual([returning])
  expect(queueHead([revision, normal], 'owner')).toEqual([revision])
})

test('a batched handoff requires a verified owner post from this turn', async () => {
  const origin = (originPostIndex?: number) =>
    workOrigin({ ...actor, originPostIndex }, parent(), task(), true)

  await expect(origin()).rejects.toThrow('originPostIndex')
  expect((await origin(1)).originMessageId).toBe('request')
  expect((await origin(2)).originMessageId).toBe('unrelated')
  await expect(origin(3)).rejects.toThrow('unavailable')
  expect(await workInput(task(), 'dispatch')).toBe('request')
})

test('a group result requires the same addressed Bot and audience at delivery', async () => {
  dm().group = true
  dm().agentSessionIds = ['other', 'bot']
  const message = store.rows.agent_messages![0]!

  message.metadata.replyAgentId = 'other'
  expect(await resolveWorkChat(link)).toBeUndefined()
  message.metadata.replyAgentId = 'bot'
  expect((await resolveWorkChat(link))?.privateChat).toBe(false)
  expect(await recordDirectWork(task(), owner.userId, 'private-edit')).toBeUndefined()
  dm().participantIds = ['new-member']
  expect(await resolveWorkChat(link)).toBeUndefined()
  expect(await reserveResult(report, 'dm')).toBeUndefined()
})

test('a posted receipt survives a lost response and cannot be used by another turn', async () => {
  expect(await reserveResult(report, 'dm')).toEqual(result)
  expect(await eligibleResult('owner', 'team', 'bot', result)).toBe(true)
  expect(await readState(task(), link)).toMatchObject({ status: 'ready', delivery: 'pending' })
  let count = 0
  const post = async (messageId: string, replyTo?: string) => {
    count++
    expect(replyTo).toBe('request')
    store.rows.agent_messages!.push({
      ...owner,
      sessionId: 'dm',
      messageId,
      metadata: { sender: { type: 'agent', id: 'bot' } },
    })
    throw new Error('lost response')
  }

  await expect(postResult('report', 'dm', { ...turn, streamId: 'wrong' }, post)).rejects.toThrow(
    'unavailable',
  )
  await expect(postResult('report', 'dm', turn, post)).rejects.toThrow('lost response')
  await reserveResult(report, 'dm')
  const receipt = await postResult('report', 'dm', turn, post)

  expect(await postResult('report', 'dm', turn, post)).toBe(receipt)
  expect(count).toBe(1)
  expect(await eligibleResult('owner', 'team', 'bot', result)).toBe(false)
  expect(await readState(task(), link)).toMatchObject({ status: 'done', delivery: 'posted' })
})

test('a queued human correction withholds a stale result and binds only once on admission', async () => {
  await reserveResult(report, 'dm')
  await enqueuePendingUserMessage('owner', 'worker', {
    ...buildPendingUserMessage({
      renderedText: 'Include annual plans',
      source: 'app',
      actorUserId: 'owner',
    }),
    id: 'edit',
    chat: {
      streamId: 'direct',
      locale: 'en',
      localTools: false,
      message: {
        id: 'edit',
        role: 'user',
        parts: [{ type: 'text', text: 'Include annual plans' }],
      },
    },
  })
  expect(await eligibleResult('owner', 'team', 'bot', result)).toBe(false)
  expect(await readState(task(), link)).toMatchObject({
    status: 'queued',
    queuedFollowUps: 1,
    revisionPending: true,
    report: undefined,
  })
  await clearPendingUserMessages('owner', 'worker')
  const key = agentRunSessionReservationKey('owner', 'worker')

  agentRunSessionReservations.set(key, 'revision')
  try {
    expect(await readState(task(), link)).toMatchObject({
      status: 'preparing',
      revisionPending: true,
      delivery: undefined,
      report: undefined,
    })
  } finally {
    agentRunSessionReservations.delete(key)
  }
  for (let i = 0; i < 2; i++) expect(await recordDirectWork(task(), 'owner', 'edit')).toBe('edit')
  expect(store.rows.agent_work_links).toHaveLength(2)
  const edit = store.rows.agent_work_links![1] as WorkLink

  expect(edit).toMatchObject({ action: 'direct', messageId: 'edit', originMessageId: 'request' })
  expect(await readState(task(), edit)).toMatchObject({ status: 'unknown', report: undefined })
})

test('a claimed Flow dispatch is preparing until the worker publishes its stream', async () => {
  const key = agentRunSessionReservationKey('owner', 'worker')
  const dispatch = { ...link, status: 'queued' as const }

  delete task().taskReport

  agentRunSessionReservations.set(key, 'claim')
  try {
    expect(await readState(task(), dispatch)).toMatchObject({ status: 'preparing', canStop: false })
  } finally {
    agentRunSessionReservations.delete(key)
  }
  expect((await readState(task(), dispatch)).status).toBe('unknown')
})

test('a stop request affects just its revision and needs confirmation', async () => {
  task().workStop = { at: new Date(), state: 'requested', linkId: link._id }
  expect((await readState(task(), link)).status).toBe('stopping')
  expect(await reserveResult(report, 'dm')).toBeUndefined()
  task().workStop!.state = 'unconfirmed'
  expect((await readState(task(), link)).status).toBe('unknown')
  task().workStop!.state = 'stopped'
  expect((await readState(task(), link)).status).toBe('stopped')
  expect(
    (await readState(task(), { ...link, _id: 'next', messageId: 'next', createdAt: new Date() }))
      .status,
  ).toBe('unknown')
})
