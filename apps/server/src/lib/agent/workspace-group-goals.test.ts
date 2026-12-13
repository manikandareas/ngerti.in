import { expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { directGoalSource, groupGoalSource } from './workspace-group-goals'
import type { MessageMetadata } from './message-metadata'

const direct = {
  sessionId: 'channel', userId: 'owner', teamId: 'team', kind: 'channel' as const,
  agentSessionIds: ['bot'],
}
let channel: Record<string, unknown> = direct
let member = true
let persisted = true
let query: Record<string, unknown> | undefined

useAgentDb({
  getConversationBySessionId: async () => channel as never,
  agentMessages: () => ({
    findOne: async (filter: Record<string, unknown>) => {
      query = filter

      return persisted ? { messageId: 'post' } : null
    },
  }) as never,
})
useIdentity({ getTeamMembership: async () => member ? ({ role: 'MEMBER' } as never) : null })

const notice: MessageMetadata = {
  version: 1,
  source: 'agent.resource',
  sender: { type: 'system', id: 'channel:channel', displayName: 'Bot chat' },
  sentAt: '2026-01-01T00:00:00Z',
  channelPost: { id: 'post', sender: { type: 'user', id: 'owner', displayName: 'Owner' }, text: 'Track a Goal', more: 0 },
}

test('a verified owner post in the one-Bot DM can capture a private Goal', async () => {
  expect(await directGoalSource('team', 'bot', 'owner', notice)).toBe('post')
  expect(query).toMatchObject({
    sessionId: 'channel', userId: 'owner', messageId: 'post', role: 'user',
    'metadata.sender.type': 'user', 'metadata.sender.id': 'owner', 'metadata.source': 'ngertiin',
  })
  expect(await groupGoalSource('team', 'bot', notice)).toBeNull()
})

test('a DM Goal requires the same owner, active channel, attached Bot and persisted human post', async () => {
  const variants = [
    { ...direct, group: true },
    { ...direct, teamId: 'another-team' },
    { ...direct, userId: 'another-owner' },
    { ...direct, agentSessionIds: ['another-bot'] },
    { ...direct, agentSessionIds: ['bot', 'other-bot'] },
    { ...direct, archivedAt: new Date() },
    { ...direct, external: 'slack' },
  ]

  for (const variant of variants) {
    channel = variant
    expect(await directGoalSource('team', 'bot', 'owner', notice)).toBeNull()
  }
  channel = direct
  expect(await directGoalSource('team', 'bot', 'owner', {
    ...notice, channelPost: { ...notice.channelPost!, sender: { type: 'user', id: 'other', displayName: 'Other' } },
  })).toBeNull()
  persisted = false
  expect(await directGoalSource('team', 'bot', 'owner', notice)).toBeNull()
  persisted = true
  member = false
  expect(await directGoalSource('team', 'bot', 'owner', notice)).toBeNull()
  member = true
})

test('Group Chat Goals remain attributed to the Group rather than the Bot DM', async () => {
  channel = { ...direct, group: true }
  const source = await groupGoalSource('team', 'bot', notice)

  expect(source?.group.sessionId).toBe('channel')
  expect(source?.messageId).toBe('post')
  channel = direct
})
