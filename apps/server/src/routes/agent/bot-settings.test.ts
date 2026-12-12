import { beforeEach, expect, test } from 'bun:test'

import { errorHandler } from '@/lib/errors'
import { useChiefStore } from '@/lib/test/doubles/chief-store'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { activateBotAudience } from './bot-turn-context'
import { agent } from './router'
import './routes-proactive'

import type { AgentConversation } from '@/lib/agent/db/shared'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const userId = 'bbbbbbbbbbbbbbbbbbbbbbbb'
let memory = portabilityDb()
let bot: AgentConversation

useDb({ db: () => memory })
useIdentity({
  authenticateToken: async () => ({ user: { id: userId }, sessionId: 'signed-in' }),
  getTeamMembership: async () => ({ role: 'MEMBER' }),
})
useChiefStore({
  liveChief: async () => ({ owner: { chiefRevision: 2 }, bot, dm: { sessionId: 'dm' } }),
})
useRuntimeCatalog({
  requireRuntimeInstance: async () => ({ id: 'mini', provider: 'codex', status: 'active' }),
  withRuntimeReadiness: async (_team, instances) => instances,
})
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
  memory.rows('agent_conversations').push(bot)
})

test('binding the selected Chief runtime records the owner once, even on retry', async () => {
  Object.assign(bot, { isChiefOfStaff: true, chiefPrivate: true, chiefRevision: 2 })
  const bind = (expectedChiefRevision: number) =>
    agent.request(`/proactive/introduction?teamId=${teamId}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ runtimeId: 'mini', expectedChiefRevision }),
    })

  expect((await bind(1)).status).toBe(409)
  expect(bot.settingsHistory).toBeUndefined()
  expect((await bind(2)).status).toBe(200)
  expect((await bind(2)).status).toBe(200)
  expect(bot.settingsRevision).toBe(1)
  expect(bot.settingsHistory).toMatchObject([
    { actorId: userId, via: 'placement', runtime: { to: { id: 'mini', provider: 'codex' } } },
  ])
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
