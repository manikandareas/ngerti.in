import { beforeEach, expect, test } from 'bun:test'

import { createChatPermission } from '@/lib/agent/chat-permission'
import { errorHandler } from '@/lib/errors'
import { useChiefStore } from '@/lib/test/doubles/chief-store'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useLiveTurn } from '@/lib/test/doubles/live-turn'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { activateBotAudience } from './bot-turn-context'
import { registerChannelPermissions } from './channel-permissions'
import { agent } from './router'
import './routes-proactive'

import type { AgentConversation } from '@/lib/agent/db/shared'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const userId = 'bbbbbbbbbbbbbbbbbbbbbbbb'
let memory = portabilityDb()
let bot: AgentConversation

const requests = useFakeRuntimeRequests()
let proposedChannel: string
const dmId = crypto.randomUUID()
const controlId = `ngertiin-${crypto.randomUUID()}`

useLiveTurn({
  getLiveTurn: async () => ({
    startedAt: null,
    updatedAt: null,
    parts: [
      { type: 'text', text: 'Private turn' },
      {
        type: 'tool',
        id: controlId,
        name: 'local_cua',
        input: { title: 'Private window', app: { app: 'Editor', action: 'type' } },
      },
      {
        type: 'tool',
        id: 'post',
        name: 'channel_post',
        input: { channelId: proposedChannel, text: 'Hello' },
      },
    ],
  }),
})
useDb({ db: () => memory })
useIdentity({
  authenticateToken: async () => ({ user: { id: userId }, sessionId: 'signed-in' }),
  getTeamMembership: async () => ({ role: 'MEMBER' }),
})
useChiefStore({
  liveChief: async () => ({ owner: { chiefRevision: 2 }, bot, dm: { sessionId: dmId } }),
})
useRuntimeCatalog({
  requireRuntimeInstance: async (_team, id) => ({
    id, provider: 'codex', label: 'Codex', status: 'active', kind: 'local', createdAt: '',
    local: { privateComputer: id === 'mini', ownerUserId: userId, deviceId: id, deviceLabel: 'Mac',
      online: true, signedIn: true },
  }),
  withRuntimeReadiness: async (_team, instances) => instances,
})
registerChannelPermissions(agent)
agent.onError(errorHandler)

beforeEach(() => {
  memory = portabilityDb()
  bot = {
    sessionId: 'bot',
    userId,
    teamId,
    title: 'Assistant',
    avatar: '07-ada',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    claudeCodePreviewContext: { activeTurnKey: 'turn' },
  }
  memory.rows('agent_conversations').push(bot, {
    sessionId: dmId,
    userId,
    teamId,
    kind: 'channel',
    generalAccess: 'none',
    agentSessionIds: ['bot'],
    participantIds: [userId],
  })
})

test('binding the selected Chief runtime records the owner once, even on retry', async () => {
  Object.assign(bot, { isChiefOfStaff: true, chiefPrivate: true, chiefRevision: 2 })
  const bind = (expectedChiefRevision: number, runtimeId = 'mini') =>
    agent.request(`/proactive/introduction?teamId=${teamId}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ runtimeId, expectedChiefRevision }),
    })

  expect((await bind(1)).status).toBe(409)
  expect((await bind(2, 'shared')).status).toBe(409)
  expect(bot.settingsHistory).toBeUndefined()
  expect((await bind(2)).status).toBe(200)
  expect((await bind(2)).status).toBe(200)
  expect(bot.settingsRevision).toBe(1)
  expect(bot.settingsHistory).toMatchObject([
    { actorId: userId, via: 'placement', runtime: { to: { id: 'mini', provider: 'codex' } } },
  ])
})

test('a pending Chief cannot change its billing source by retrying an introduction', async () => {
  Object.assign(bot, { isChiefOfStaff: true, chiefPrivate: true, chiefRevision: 2,
    botOnboarding: 'pending', runtimeId: 'mini' })
  for (const [saved, requested] of [[undefined, 'new'], ['saved', undefined], ['saved', 'new']]) {
    bot.providerConnectionId = saved
    const response = await agent.request(`/proactive/introduction?teamId=${teamId}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ runtimeId: 'mini', expectedChiefRevision: 2, providerConnectionId: requested }),
    })

    expect(response.status).toBe(409)
    expect(await response.text()).toContain('runtime_changed')
    expect(bot.providerConnectionId).toBe(saved)
    expect(bot.settingsHistory).toBeUndefined()
  }
})

test('returning to a private session records the effective model change only once', async () => {
  const dm = { activeChannelId: 'dm' }

  await activateBotAudience(bot, dm, 'turn')
  bot.claudeCodePreview = {
    openabSessionId: 'private',
    runtimeUrl: 'wss://mini/acp',
    runtimeDefaults: { model: 'sol' },
  }
  await activateBotAudience(bot, { activeChannelId: 'group', sharedChannel: true }, 'turn')
  expect(bot.claudeCodePreview).toBeUndefined()
  expect(bot.initialSessionConfig).toEqual({ model: 'sol' })
  expect(bot.settingsHistory).toBeUndefined()
  bot.claudeCodePreview = {
    openabSessionId: 'shared',
    runtimeUrl: 'wss://mini/acp',
    runtimeDefaults: { model: 'astra' },
  }
  await activateBotAudience(bot, dm, 'turn')
  await activateBotAudience(bot, dm, 'turn')
  expect(bot.claudeCodePreview?.openabSessionId).toBe('private')
  expect(bot.settingsHistory).toMatchObject([
    {
      actorId: 'system',
      via: 'session_start',
      model: { from: { value: 'astra' }, to: { value: 'sol' } },
    },
  ])
})

test('a stale audience switch cannot overwrite a more recent picker change', async () => {
  const stale = structuredClone(bot)

  bot.initialSessionConfig = { model: 'sol' }
  bot.settingsRevision = 1
  await expect(activateBotAudience(stale, { activeChannelId: 'dm' }, 'turn')).rejects.toMatchObject(
    {
      code: 'chat_changed',
    },
  )
  expect(bot.previewAudience).toBeUndefined()
  expect(bot.initialSessionConfig).toEqual({ model: 'sol' })
  expect(bot.settingsRevision).toBe(1)
})

test('only the owner can decide a live runtime request in the original chat, once', async () => {
  const waitId = crypto.randomUUID()
  const key = `bot:${waitId}`
  const headers = { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }
  const path = (channelId: string) =>
    `/conversations/${channelId}/agents/bot/permissions/${waitId}?teamId=${teamId}`
  const read = async (channelId: string) =>
    (await agent.request(path(channelId), { headers })).json()
  const decide = () =>
    agent.request(path(dmId), {
      method: 'POST',
      headers,
      body: JSON.stringify({ decision: 'rejected' }),
    })

  bot.botOnboarding = 'active'
  bot.claudeCodePreviewContext = {
    activeTurnKey: 'turn',
    activeTurnStreamId: 'stream',
    activeTurnOrigin: 'user',
    activeTurnKind: 'ordinary',
    activeChannelId: dmId,
  }
  requests.records.set(key, {
    wait: {
      userId,
      sessionId: 'bot',
      kind: 'agent-permission',
      waitId,
      ref: 'post',
      createdAt: Date.now(),
    },
    decision: null,
  })
  proposedChannel = 'group'
  expect((await decide()).status).toBe(409)
  proposedChannel = dmId
  expect(await read('group')).toBeNull()
  bot.userId = 'other'
  expect(await read(dmId)).toBeNull()
  expect((await decide()).status).toBe(409)
  bot.userId = userId
  expect(await read(dmId)).toEqual({ kind: 'post', text: 'Hello', attachments: 0 })
  expect((await decide()).status).toBe(200)
  expect(requests.records.get(key)?.decision?.payload).toEqual({ decision: 'rejected' })
  expect((await decide()).status).toBe(409)
  expect(await read(dmId)).toBeNull()
})

test('a Bot control decision belongs to its owner and live channel and requires explicit consent', async () => {
  bot.claudeCodePreviewContext = {
    activeTurnKey: 'turn',
    activeTurnStreamId: 'stream',
    activeTurnOrigin: 'user',
    activeTurnKind: 'ordinary',
    activeChannelId: dmId,
  }
  const key = `bot:${controlId}`
  const wait = {
    userId,
    sessionId: 'bot',
    waitId: controlId,
    kind: 'authorization-rule' as const,
    createdAt: Date.now(),
    expiresAt: Date.now() + 120_000,
  }
  const url = `/conversations/${dmId}/agents/bot/permissions/${controlId}?teamId=${teamId}`
  const headers = { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }
  const read = async () => (await agent.request(url, { headers })).json()
  const decide = (liveControl?: true) =>
    agent.request(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ decision: 'approved', liveControl }),
    })

  requests.records.set(key, { wait, decision: null })
  expect(await read()).toBeNull()
  expect((await decide(true)).status).toBe(409)
  requests.records.set(key, { wait: { ...wait, liveControl: true }, decision: null })
  const preview = { kind: 'computer', waitId: controlId, app: 'Editor', action: 'type' }
  const lookup = url.replace(controlId, 'live-control')

  expect(await read()).toEqual(preview)
  expect(await (await agent.request(lookup, { headers })).json()).toEqual(preview)
  expect(
    (
      await agent.request(lookup, {
        method: 'POST',
        headers,
        body: JSON.stringify({ decision: 'approved', liveControl: true }),
      })
    ).status,
  ).toBe(409)
  expect((await decide()).status).toBe(409)
  bot.userId = 'other'
  expect(await read()).toBeNull()
  expect((await decide(true)).status).toBe(409)
  bot.userId = userId
  bot.claudeCodePreviewContext.activeChannelId = 'elsewhere'
  expect((await decide(true)).status).toBe(409)
  bot.claudeCodePreviewContext.activeChannelId = dmId
  expect((await decide(true)).status).toBe(200)
  expect(requests.records.get(key)?.decision?.payload).toEqual({ decision: 'approved' })
  expect((await decide(true)).status).toBe(409)
})

test('Start chat is one greeting and one preference, later turns allow same-chat replies and questions', async () => {
  bot.botOnboarding = 'active'
  const context: NonNullable<AgentConversation['claudeCodePreviewContext']> = {
    activeTurnKey: 'turn',
    activeTurnStreamId: 'stream',
    activeTurnMessageId: 'bot-onboarding:bot',
    activeTurnOrigin: 'trigger' as const,
    activeTurnKind: 'ordinary' as const,
    activeChannelId: dmId,
  }

  bot.claudeCodePreviewContext = context
  const turn = {
    teamId,
    ownerId: userId,
    sessionId: 'bot',
    channelId: dmId,
    requestId: 'turn',
    introduction: true,
  }
  let allow = createChatPermission(turn)
  const signal = new AbortController().signal
  const once = { optionId: 'once', kind: 'allow_once', name: 'Once' }
  const always = { optionId: 'always', kind: 'allow_always', name: 'Always' }
  const ask = (tool: string, input: object, options = [always, once], proposed = input) =>
    allow(
      {
        sessionId: 'acp',
        toolCall: {
          toolCallId: crypto.randomUUID(),
          title: `mcp.ngertiin-tools.${tool}`,
          rawInput: { server: 'ngertiin-tools', tool, arguments: proposed },
        },
        options,
      },
      { mcpToolName: tool, input },
      'stream',
      signal,
    )
  const post = { label: 'Greet', channelId: dmId, text: 'Hello!' }
  const question = {
    label: 'Ask',
    category: 'preference',
    question: 'What should we start with?',
    body: 'Pick a focus.',
    options: ['Work', 'Personal'],
  }

  expect(await ask('list_bots', {})).toBeUndefined()
  expect(await ask('channel_post', post, [always])).toBeUndefined()
  expect(await ask('channel_post', { ...post, channelId: crypto.randomUUID() })).toBeUndefined()
  expect(await ask('channel_post', { ...post, files: ['private'] })).toBeUndefined()
  expect(await ask('channel_post', { ...post, replyTo: 1 })).toBeUndefined()
  expect(await ask('channel_post', post, [once], { ...post, text: 'Changed' })).toBeUndefined()
  expect(
    await ask('request_user_decision', { ...question, category: 'credential' }),
  ).toBeUndefined()
  expect(await ask('request_user_decision', { ...question, fields: [] })).toBeUndefined()
  context.sharedChannel = true
  expect(await ask('channel_post', post)).toBeUndefined()
  delete context.sharedChannel
  context.activeTurnStreamId = 'changed'
  expect(await ask('channel_post', post)).toBeUndefined()
  context.activeTurnStreamId = 'stream'
  const byId = {
    sessionId: 'acp',
    toolCall: { toolCallId: 'call', title: 'OpenAB tool request' },
    options: [always, once],
  }

  expect(await allow(byId, undefined, 'stream', signal)).toBeUndefined()
  const posts = await Promise.all([
    allow(byId, { mcpToolName: 'channel_post', input: post }, 'stream', signal),
    ask('channel_post', post),
  ])

  expect(posts.filter(Boolean)).toEqual([once])
  expect(await ask('request_user_decision', question)).toEqual(once)
  expect(await ask('request_user_decision', question)).toBeUndefined()

  delete context.activeTurnMessageId
  bot.botOnboarding = 'completed'
  allow = createChatPermission({ ...turn, introduction: false })
  expect(await ask('channel_read', { label: 'Read chat', channelId: dmId })).toEqual(once)
  expect(await ask('channel_post', { ...post, replyTo: 1 })).toEqual(once)
  expect(await ask('channel_post', post)).toEqual(once)
  expect(await ask('request_user_decision', { ...question, category: 'approval' })).toEqual(once)
  expect(await ask('request_user_decision', { ...question, multiSelect: true })).toEqual(once)
  expect(await ask('update_self', { instructions: 'Change my profile' })).toBeUndefined()
  expect(await ask('local_exec', { command: 'echo hello' })).toBeUndefined()
  expect(await ask('channel_post', { ...post, files: ['attachment'] })).toBeUndefined()
  expect(await ask('channel_post', { ...post, channelId: crypto.randomUUID() })).toBeUndefined()
  expect(
    await ask('channel_read', { label: 'Read elsewhere', channelId: crypto.randomUUID() }),
  ).toBeUndefined()
  expect(await ask('request_user_decision', { ...question, decision: 'approved' })).toBeUndefined()
  const chat = memory.rows('agent_conversations').find((row) => row.sessionId === dmId)!

  chat.group = true
  expect(await ask('channel_post', post)).toBeUndefined()
  context.sharedChannel = true
  expect(await ask('channel_post', post)).toEqual(once)
  chat.agentSessionIds = []
  expect(await ask('channel_post', post)).toBeUndefined()
})
