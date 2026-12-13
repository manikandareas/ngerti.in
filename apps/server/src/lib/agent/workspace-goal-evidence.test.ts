import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useModels } from '@/lib/test/doubles/models'

import { verifyWorkspaceGoalEvidence } from './workspace-goal-evidence'

let query: Record<string, unknown> | undefined

useModels({
  fileTransferGroups: () => ({
    find: (filter: Record<string, unknown>) => {
      query = filter

      return { toArray: async () => [] }
    },
  }),
  fileTransferItems: () => ({ find: () => ({ toArray: async () => [] }) }),
})

test('Group Goal file lookup fences peer evidence to the producing Bot turn', async () => {
  const teamId = new ObjectId()
  const groupId = new ObjectId()
  const now = new Date()
  const evidenceIds = [groupId.toHexString()]
  const coordinator = {
    teamId: teamId.toHexString(), sessionId: 'coordinator', actorId: 'owner', startedAt: now,
    evidenceIds,
  }
  const peer = {
    ...coordinator, sessionId: 'peer', actorId: 'member', producerStreamId: 'peer-turn',
  }

  await verifyWorkspaceGoalEvidence(coordinator)
  expect(query?.$or).toEqual([{
    _id: { $in: [groupId] }, sessionId: 'coordinator', userId: 'owner', createdAt: { $gte: now },
  }])

  const result = await verifyWorkspaceGoalEvidence(coordinator, undefined, [peer])

  expect(query?.teamId).toEqual(teamId)
  expect(query?.$or).toContainEqual({
    _id: { $in: [groupId] }, sessionId: 'peer', userId: 'member', producerStreamId: 'peer-turn',
    createdAt: { $gte: now },
  })
  expect(result.passed).toBe(false)
})

test('a previously accepted result must still be available at final completion', async () => {
  const teamId = new ObjectId().toHexString()
  const groupId = new ObjectId()
  const earlier = {
    teamId, sessionId: 'coordinator', actorId: 'owner',
    startedAt: new Date('2026-01-01T00:00:00Z'), evidenceIds: [groupId.toHexString()],
  }
  const current = { ...earlier, startedAt: new Date('2026-01-01T01:00:00Z'), evidenceIds: [] }
  const result = await verifyWorkspaceGoalEvidence(current, {
    checks: [{ title: 'Report', artifact_name: 'report.txt', exact_text: 'done' }],
    attempt_limit: 3,
    attemptsUsed: 1,
    accepted: [{ name: 'report.txt', groupId: groupId.toHexString() }],
  }, [earlier])

  expect(query?.$or).toContainEqual({
    _id: { $in: [groupId] }, sessionId: 'coordinator', userId: 'owner', createdAt: { $gte: earlier.startedAt },
  })
  expect(result.passed).toBe(false)
  expect(result.verification?.accepted).toEqual([])
  expect(result.remaining).toEqual(['Report: report.txt is missing.'])
  expect(result.confirmedEvidenceIds).toEqual([])
})
