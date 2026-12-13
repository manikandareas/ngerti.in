import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { agentConversations } from '../db/shared'
import {
  createProject,
  listProjects,
  projects,
  requireProject,
  setupProjectIndexes,
  updateProject,
} from './store'

const scope = { ownerId: new ObjectId().toHexString(), teamId: new ObjectId().toHexString() }
const inspect: Parameters<typeof createProject>[2] = async (_scope, deviceId, rootPath) => ({
  rootPath,
  repositoryRoot: rootPath,
  computer: { ownerId: scope.ownerId, deviceId },
})
const create = (deviceId: string) =>
  createProject(scope, { deviceId, rootPath: '/repo/test' }, inspect)

describe.skipIf(!process.env.TEST_MONGODB_URI)('Project registry on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await setupProjectIndexes()
    await agentConversations().insertMany([
      {
        sessionId: scope.teamId + '-legacy',
        userId: scope.ownerId,
        teamId: scope.teamId,
        runtimeId: `local_${scope.ownerId}_mac_codex`,
        workspace: {
          kind: 'folder',
          path: '/repo/test',
          runtimeId: `local_${scope.ownerId}_mac_codex`,
        },
      },
      {
        sessionId: scope.teamId + '-ambiguous',
        userId: scope.ownerId,
        teamId: scope.teamId,
        runtimeId: `local_${scope.ownerId}_other_codex`,
        workspace: {
          kind: 'folder',
          path: '/repo/test',
          runtimeId: `local_${scope.ownerId}_mac_codex`,
        },
      },
    ] as never)
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: scope.teamId })
    await projects().deleteMany({ teamId: scope.teamId })
    await closeDb()
  })

  test('duplicate registration, distinct computers, legacy linking, revisions and private scope', async () => {
    const [first, retry] = await Promise.all([create('mac'), create('mac')])

    expect(first.id).toBe(retry.id)
    const other = await create('other')

    expect(other.id).not.toBe(first.id)
    expect((await listProjects(scope)).length).toBe(2)
    const legacy = await agentConversations().findOne({ sessionId: scope.teamId + '-legacy' })
    const ambiguous = await agentConversations().findOne({ sessionId: scope.teamId + '-ambiguous' })

    expect(legacy?.workspace?.projectId).toBe(first.id)
    expect(legacy?.workspace?.path).toBe('/repo/test')
    expect(ambiguous?.workspace?.projectId).toBeUndefined()
    const archived = await updateProject(scope, first.id, {
      expectedRevision: first.revision,
      name: 'My Project',
      pinned: true,
      archived: true,
    })

    expect(archived.name).toBe('My Project')
    expect(archived.archivedAt).toBeTruthy()
    expect(archived.pinnedAt).toBeTruthy()
    await expect(
      updateProject(scope, first.id, { expectedRevision: first.revision, name: 'Stale' }),
    ).rejects.toThrow()
    expect((await listProjects({ ...scope, ownerId: new ObjectId().toHexString() })).length).toBe(0)
    await expect(
      requireProject({ ...scope, teamId: new ObjectId().toHexString() }, first.id),
    ).rejects.toThrow()
    await closeDb()
    await connectDb()
    const persisted = await requireProject(scope, first.id)

    expect(persisted.name).toBe('My Project')
    expect(
      (
        await updateProject(scope, persisted._id, {
          expectedRevision: persisted.revision,
          archived: false,
        })
      ).archivedAt,
    ).toBeNull()
  })
})
