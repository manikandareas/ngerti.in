import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { closeDb, connectDb } from '@/lib/db'

import { listTeamGoals, setupWorkspaceGoalIndexes, workspaceGoals } from './workspace-goals'

import type { WorkspaceGoal } from './workspace-goals'

const teamId = `team-goals-${randomUUID()}`
const otherTeam = `team-goals-${randomUUID()}`
const owner = `owner-${randomUUID()}`

function goal(id: string, fields: Partial<WorkspaceGoal>): WorkspaceGoal {
  return {
    _id: id,
    teamId,
    sessionId: 'chat',
    ownerId: owner,
    title: id,
    objective: id,
    progress: '',
    state: 'active',
    generation: 1,
    revision: 1,
    sourceMessageIds: [],
    sourceTurnIds: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...fields,
  }
}

describe.skipIf(!process.env.TEST_MONGODB_URI && !process.env.MONGODB_URI)('Home Goals', () => {
  beforeAll(async () => {
    await connectDb()
    await setupWorkspaceGoalIndexes()
    await workspaceGoals().insertMany([
      goal(`older-${teamId}`, { updatedAt: new Date(1_000) }),
      goal(`newer-${teamId}`, { updatedAt: new Date(2_000), sessionId: 'other-chat' }),
      goal(`someone-else-${teamId}`, { ownerId: 'someone-else' }),
      goal(`other-team-${teamId}`, { teamId: otherTeam }),
    ])
  })

  afterAll(async () => {
    await workspaceGoals().deleteMany({ teamId: { $in: [teamId, otherTeam] } })
    await closeDb()
  })

  test("lists only the viewer's own Goals in the team, newest first, with their chat", async () => {
    const goals = await listTeamGoals(teamId, owner)

    expect(goals.map((g) => g.id)).toEqual([`newer-${teamId}`, `older-${teamId}`])
    expect(goals[0]?.sessionId).toBe('other-chat')
  })
})
