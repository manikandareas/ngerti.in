import { expect, test } from 'bun:test'
import { claude, key, personal, team } from '@/lib/test/chat-eligibility-fixtures'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { prepareTurnBinding, assertPlacement, runtimeIdentity } from './runtime-binding'
import { equivalentPlacement } from './move-review'
import type { AgentConversation } from '@/lib/agent/db/shared'

const own = { ownerId: 'user', actorId: 'user', teamId: 'team' }
const dm = { ...own, privateChat: true }
const group = { ...own, participants: ['member'] }
const account = { ...claude, local: { ...claude.local!, accountKey: 'account-1' } }

test('team funding on an isolated Pi and explicit shared work are distinct from private credentials', () => {
  expect(() => assertPlacement(personal, dm, key.connection)).not.toThrow()
  expect(() => assertPlacement(team, group, key.connection)).not.toThrow()
  expect(() => assertPlacement(claude, dm)).not.toThrow()
  expect(() => assertPlacement(team, dm, key.connection)).toThrow()
  expect(() => assertPlacement(personal, group, key.connection)).toThrow()
  expect(() => assertPlacement(claude, group)).toThrow()
  expect(() => assertPlacement(claude, { ...own, actorId: 'member' })).toThrow()
  expect(() => assertPlacement(team, group, { ...key.connection, scope: 'personal' })).toThrow()
  expect(() =>
    assertPlacement({ ...claude, local: { ...claude.local!, privateComputer: false } }, own),
  ).toThrow()
})

test('provider rotation preserves the binding while a different payer, host or CLI account changes it', () => {
  const first = runtimeIdentity(personal, key.connection)

  expect(
    runtimeIdentity(personal, { ...key.connection, label: 'Updated', updatedAt: new Date() }),
  ).toBe(first)
  expect(runtimeIdentity(personal, { ...key.connection, ownerId: 'other' })).not.toBe(first)
  expect(
    runtimeIdentity(personal, { ...key.connection, baseUrl: 'https://other.invalid' }),
  ).not.toBe(first)
  expect(runtimeIdentity(team, key.connection)).not.toBe(first)
  expect(runtimeIdentity(account)).not.toBe(runtimeIdentity(claude))
  expect(
    runtimeIdentity(
      { ...personal, local: { ...personal.local!, accountKey: 'unrelated' } },
      key.connection,
    ),
  ).toBe(first)
})

test('a pre-turn fallback requires the same known account, private computer and file scope', () => {
  const chat = {
    runtimeId: account.id,
    runtimeBinding: runtimeIdentity(account),
    userId: 'user',
  } as AgentConversation
  const other = { ...account, id: 'second-instance' }

  expect(equivalentPlacement(chat, account, other)).toBe(true)
  for (const change of [
    { accountKey: undefined },
    { accountKey: 'other' },
    { deviceId: 'second' },
    { privateComputer: false },
    { apiKey: true as const },
  ])
    expect(
      equivalentPlacement(chat, account, { ...other, local: { ...other.local, ...change } }),
    ).toBe(false)
  expect(equivalentPlacement({ ...chat, parentSessionId: 'bot' }, account, other)).toBe(false)
  expect(equivalentPlacement({ ...chat, runtimeBinding: undefined }, account, other)).toBe(false)
})

const memory = portabilityDb()
let active = personal
const members = new Set(['user', 'member'])

useDb({ db: () => memory })
useIdentity({
  getTeamMembership: async (id: string) => (members.has(id) ? { role: 'VIEWER' } : null),
})
useRuntimeCatalog({ requireRuntimeInstance: async () => active })

test('a private Pi can use an organization connection, and a second member cannot run its private session', async () => {
  const connection = {
    ...key.connection,
    teamId: 'team',
    ownerId: 'user',
    access: { everyone: false, userIds: ['member'], managerIds: [] },
  }

  memory.rows('agent_provider_connections').push(connection)
  const chat = {
    sessionId: 'dm',
    userId: 'user',
    teamId: 'team',
    runtimeId: personal.id,
    providerConnectionId: 'key',
    chiefPrivate: true,
  } as AgentConversation

  memory.rows('agent_conversations').push(chat)
  active = personal
  const selection = { ...dm, sessionId: chat.sessionId, connectionId: 'key' }
  const turn = await prepareTurnBinding(personal, selection, chat)

  await turn.confirm()
  expect(chat.runtimeBinding).toBe(turn.binding)
  await expect(
    prepareTurnBinding(personal, { ...selection, actorId: 'member' }, chat),
  ).rejects.toMatchObject({ code: 'team_source_required' })
  active = { ...personal, local: { ...personal.local!, privateComputer: false } }
  await expect(turn.confirm()).rejects.toMatchObject({ code: 'private_computer_required' })
})

test('a shared turn rechecks its grant on the last step and a missing parent cannot be replaced', async () => {
  const connection = {
    ...key.connection,
    connectionId: 'group-key',
    teamId: 'team',
    ownerId: 'user',
    access: { everyone: false, userIds: ['member'], managerIds: [] },
  }

  memory.rows('agent_provider_connections').push(connection)
  const bot = {
    sessionId: 'root',
    userId: 'user',
    teamId: 'team',
    runtimeId: team.id,
    providerConnectionId: 'group-key',
  }
  const task = {
    sessionId: 'child',
    userId: 'user',
    teamId: 'team',
    parentSessionId: 'root',
    runtimeId: team.id,
  } as AgentConversation

  memory.rows('agent_conversations').push(task, bot)
  active = team
  const turn = await prepareTurnBinding(
    team,
    { ...group, sessionId: task.sessionId, connectionId: 'group-key' },
    task,
  )

  expect(turn.actors).toEqual(['user', 'member'])
  connection.access.userIds = []
  await expect(turn.confirm()).rejects.toMatchObject({ code: 'provider_access_revoked' })
  expect(task.runtimeBinding).toBeUndefined()
  connection.access.userIds = ['member']
  members.delete('member')
  await expect(turn.confirm()).rejects.toMatchObject({ code: 'forbidden' })
  members.add('member')
  await turn.confirm()
  expect(task.providerConnectionId).toBeUndefined()
  bot.userId = 'other'
  await expect(turn.confirm()).rejects.toMatchObject({ code: 'parent_unavailable' })
})
