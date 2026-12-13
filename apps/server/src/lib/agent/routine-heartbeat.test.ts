import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { settleRoutine } from './routine-heartbeat'

let memory = portabilityDb()
let transactions = 0

useDb({
  db: (() => ({
    collection: (name: string) => {
      const collection = memory.collection(name)

      return {
        ...collection,
        findOne: async (query: Record<string, unknown>) => {
          const row = await collection.findOne(query)

          return row ? { ...row } : null
        },
      }
    },
  })) as never,
  withTransaction: async (body) => {
    transactions++
    await body({} as never)
  },
})

beforeEach(() => {
  memory = portabilityDb()
  transactions = 0
})

const scope = { teamId: 'team', ownerId: 'owner', sessionId: 'task' }

async function seedLoop(maxRuns: number) {
  const now = new Date()
  const row = {
    _id: new ObjectId(),
    teamId: scope.teamId,
    userId: scope.ownerId,
    targetSessionId: scope.sessionId,
    triggerType: 'loop',
    name: 'Fixture loop',
    messageTemplate: 'Check status',
    enabled: true,
    configRevision: 1,
    loopSchedule: { maxRuns, intervalSeconds: 60 },
    heartbeatRun: { streamId: 'stream', startedAt: now, scheduledFor: now, dispatchedAt: now, configRevision: 1 },
  }

  await memory.collection('agent_triggers').insertOne(row)

  return row
}

test('a Routine that reaches its limit records the disable in the same transaction', async () => {
  await seedLoop(1)
  await settleRoutine(scope, 'stream', 'reported', 'Done')

  expect(memory.rows('agent_triggers')[0]).toMatchObject({ enabled: false, configRevision: 2, loopProgress: { reason: 'run_limit', runs: 1 } })
  expect(memory.rows('agent_trigger_history')).toMatchObject([
    { via: 'routine_complete', actorId: 'system', reason: 'run_limit', before: { enabled: true }, after: { enabled: false } },
  ])
  expect(transactions).toBe(1)
})

test('a nonterminal Routine settlement advances run state without a configuration history entry', async () => {
  await seedLoop(2)
  await settleRoutine(scope, 'stream', 'reported', 'Done')

  expect(memory.rows('agent_triggers')[0]).toMatchObject({ enabled: true, configRevision: 1, loopProgress: { runs: 1 } })
  expect(memory.rows('agent_trigger_history')).toEqual([])
})
