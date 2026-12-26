import { beforeEach, expect, test } from 'bun:test'

import { noteChatPermissionNotGranted } from '@/lib/agent/chat-permission'
import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { serializeTimelineEvents } from './conversation-timeline'

import type { AgentConversation } from '@/lib/agent/db/shared'

const turn = {
  ownerId: 'owner',
  teamId: 'team',
  sessionId: 'bot',
  channelId: 'dm',
  requestId: 'turn',
  introduction: false,
}
let memory = portabilityDb()
let member = true
let bot: AgentConversation
let dm: AgentConversation
let other: AgentConversation
let stop: AbortController

useDb({ db: () => memory })
useIdentity({ getTeamMembership: async () => (member ? { role: 'MEMBER' } : null) })

beforeEach(() => {
  memory = portabilityDb()
  member = true
  stop = new AbortController()
  dm = {
    sessionId: 'dm',
    userId: 'owner',
    teamId: 'team',
    title: '',
    firstMessage: '',
    messageCount: 1,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    kind: 'channel',
    generalAccess: 'none',
    agentSessionIds: ['bot'],
  }
  other = { ...dm, sessionId: 'unrelated-dm' }
  bot = {
    ...dm,
    sessionId: 'bot',
    kind: undefined,
    agentSessionIds: undefined,
    avatar: '07-ada',
    claudeCodePreviewContext: {
      activeTurnKey: 'turn',
      activeTurnStreamId: 'stream',
      activeChannelId: 'dm',
      activeTurnKind: 'ordinary',
    },
  }
  memory.rows('agent_conversations').push(dm, other, bot)
})

type Bridge = NonNullable<Parameters<typeof handleOpenAbPermissionRequest>[1]>
const reply = (payload: Record<string, unknown>) =>
  ({ timedOut: false, decision: { resolvedAt: 2, payload } }) as const
const settle = (answer: Awaited<ReturnType<Bridge['awaitDecision']>>, waitId = 'private-wait') =>
  handleOpenAbPermissionRequest(
    {
      userId: turn.ownerId,
      conversationId: turn.sessionId,
      signal: stop.signal,
      request: {
        sessionId: 'native',
        toolCall: { toolCallId: 'tool', title: 'Private title', rawInput: { command: 'private' } },
        options: [{ optionId: 'once', name: 'Allow', kind: 'allow_once' }],
      },
      emit: () => undefined,
      handleTool: () => undefined,
      onNotGranted: (notice) => noteChatPermissionNotGranted(turn, 'stream', stop.signal, notice),
    },
    {
      getSessionBypass: async () => false,
      hasPendingMessages: async () => false,
      registerWait: async (args) => ({ ...args, createdAt: 1, waitId }),
      awaitDecision: async () => answer,
    },
  )

const denied = reply({ decision: 'rejected' })
const expired = { timedOut: true, reason: 'timeout' } as const
const timeline = (ownerId = 'owner') =>
  serializeTimelineEvents(dm.timelineEvents, new Map(), { ownerId, teamId: 'team', channel: dm })

test('a denial and expiry reach only the triggering DM once per wait, without tool data', async () => {
  await Promise.all([settle(denied), settle(denied)])
  await settle(expired, 'another-wait')
  expect(dm.timelineEvents).toHaveLength(2)
  expect(timeline()).toEqual([
    {
      kind: 'permission_not_granted',
      agentId: 'bot',
      outcome: 'denied',
      at: dm.timelineEvents![0]!.at.toISOString(),
      text: 'Permission denied. The action did not run.',
    },
    {
      kind: 'permission_not_granted',
      agentId: 'bot',
      outcome: 'expired',
      at: dm.transcriptUpdatedAt!.toISOString(),
      text: 'The permission request expired. The action did not run.',
    },
  ])
  expect(dm.messageCount).toBe(1)
  expect(memory.rows('agent_messages')).toEqual([])
  expect(other.timelineEvents).toBeUndefined()
  expect(bot.timelineEvents).toBeUndefined()
  expect(serializeTimelineEvents(dm.timelineEvents, new Map())).toEqual([])
  expect(timeline('teammate')).toEqual([])
  dm.participantIds = ['teammate']
  expect(timeline()).toEqual([])
  dm.participantIds = []
  dm.userId = 'teammate'
  expect(timeline('teammate')).toEqual([])
})

test('Stop, supersession, transport loss and non-decisions never produce a refusal notice', async () => {
  await settle(reply({ decision: 'approved' }))
  await settle(reply({ userMessage: 'continue' }))
  await settle(reply({ decision: 'rejected', reason: 'superseded_by_user_message' }))
  await settle(reply({ decision: 'rejected', reason: 'turn_cancelled' }))
  await settle({ timedOut: true, reason: 'vanished' })
  await settle({ timedOut: true, reason: 'aborted' })
  stop.abort()
  await settle(expired)
  await settle(denied)
  expect(dm.timelineEvents).toBeUndefined()
})

test('a different active DM, turn, stream, or expired team membership blocks the write', async () => {
  const context = bot.claudeCodePreviewContext!

  for (const field of ['activeChannelId', 'activeTurnKey', 'activeTurnStreamId'] as const) {
    const previous = context[field]

    context[field] = 'unrelated-dm'
    await settle(denied)
    context[field] = previous
  }
  member = false
  await settle(expired)
  expect(dm.timelineEvents).toBeUndefined()
  expect(other.timelineEvents).toBeUndefined()
})

test.each([
  { group: true },
  { external: 'slack' },
  { agentSessionIds: ['bot', 'other'] },
  { participantIds: ['teammate'] },
  { generalAccess: 'view' },
  { userId: 'someone' },
  { teamId: 'another' },
  { archivedAt: new Date() },
])('a shared or unavailable destination is excluded (%j)', async (change) => {
  Object.assign(dm, change)
  bot.claudeCodePreviewContext!.sharedChannel = true
  await settle(expired)
  expect(dm.timelineEvents).toBeUndefined()
})
