import { expect, test } from 'bun:test'
import { routinePlacement, checkQueuedPlacement } from './routine-placement'
import type { AgentConversation } from './db'

test('rescheduling is required after a model, source, computer, folder or ownership change', async () => {
  const task = {
    teamId: 'team',
    userId: 'owner',
    sessionId: 'bot',
    runtimeId: 'host',
    providerConnectionId: 'key',
    initialSessionConfig: { model: 'selected' },
    workspace: { kind: 'folder', path: '/work', runtimeId: 'host' },
  } as AgentConversation
  const revision = await routinePlacement(task)

  expect(revision).toBeTruthy()
  await expect(
    checkQueuedPlacement({ placementRevision: revision }, { ...task, runtimeId: 'different' }),
  ).rejects.toMatchObject({ code: 'runtime_changed' })
  expect(await routinePlacement({ ...task, messageCount: 23, runtimeBinding: 'first-turn' })).toBe(
    revision,
  )
  for (const change of [
    { teamId: 'other' },
    {
      runtimeMigration: {
        fromRuntimeId: 'host',
        toRuntimeId: 'host',
        movedAt: new Date(),
        movedBy: 'owner',
      },
    },
    { userId: 'new' },
    { runtimeId: 'different' },
    { providerConnectionId: 'personal' },
    { initialSessionConfig: { model: 'other' } },
    { workspace: { ...task.workspace!, path: '/elsewhere' } },
  ])
    expect(await routinePlacement({ ...task, ...change })).not.toBe(revision)
})
