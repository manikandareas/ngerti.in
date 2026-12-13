import { db } from '@/lib/db'
import { agentConversations } from '../db/shared'
import type { ProjectSettings } from './contracts'
import type { ProjectComputer, ProjectRoot, ProjectScope } from './host'
import type { Filter } from 'mongodb'

export type Project = ProjectRoot & {
  _id: string
  teamId: string
  ownerId: string
  computer: ProjectComputer
  name: string
  icon?: string | null
  settings: ProjectSettings
  configSource?: { path: string; sha256: string }
  pinnedAt?: Date | null
  archivedAt?: Date | null
  unregisteredAt?: Date | null
  revision: number
  createdAt: Date
  updatedAt: Date
}

export const projects = () => db().collection<Project>('agent_projects')

export async function setupProjectIndexes() {
  await db()
    .collection('agent_project_attempts')
    .createIndex({ teamId: 1, ownerId: 1, projectId: 1, createdAt: -1 })
  await projects().createIndex(
    { teamId: 1, ownerId: 1, 'computer.ownerId': 1, 'computer.deviceId': 1, rootPath: 1 },
    { unique: true, name: 'project_owner_computer_root' },
  )
  await projects().createIndex({ teamId: 1, ownerId: 1, archivedAt: 1, updatedAt: -1 })
  await db()
    .collection('agent_project_workspaces')
    .createIndex({ teamId: 1, ownerId: 1, projectId: 1, path: 1 })
  await agentConversations().createIndex({
    teamId: 1,
    userId: 1,
    'workspace.projectId': 1,
    lastActiveAt: -1,
  })
  await db()
    .collection('agent_project_moves')
    .createIndex({ teamId: 1, ownerId: 1, sessionId: 1, targetRuntimeId: 1, updatedAt: -1 })
  await db()
    .collection('agent_project_runs')
    .createIndex({ teamId: 1, ownerId: 1, sessionId: 1, createdAt: -1 })
  await db()
    .collection('agent_project_runs')
    .createIndex(
      { nativeKey: 1 },
      {
        name: 'project_run_native_execution',
        unique: true,
        partialFilterExpression: { nativeKey: { $type: 'string' } },
      },
    )
  await db()
    .collection('agent_project_restores')
    .createIndex({ teamId: 1, ownerId: 1, 'checkout.sessionId': 1, createdAt: -1 })
  await db()
    .collection('agent_project_pull_operations')
    .createIndex({ teamId: 1, ownerId: 1, sessionId: 1, state: 1, updatedAt: -1 })
  await db()
    .collection('agent_project_pull_operations')
    .createIndex(
      {
        teamId: 1,
        ownerId: 1,
        'target.headRepositoryId': 1,
        'target.baseRepositoryId': 1,
        'target.head': 1,
        base: 1,
      },
      {
        name: 'project_pull_unconfirmed_target',
        unique: true,
        partialFilterExpression: { state: 'unknown' },
      },
    )
  await db()
    .collection('agent_project_pull_links')
    .createIndex({ teamId: 1, ownerId: 1, sessionId: 1, resourceId: 1 })
  await db()
    .collection('agent_project_checkout_leases')
    .createIndex({ 'checkout.computer.ownerId': 1, 'checkout.computer.deviceId': 1 })
}

export const scoped = (scope: ProjectScope, id?: string): Filter<Project> => ({
  ...scope,
  ...(id ? { _id: id } : {}),
})
