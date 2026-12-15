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
  await agentConversations().createIndex(
    { 'projectOrganization.settlementStatus': 1, 'projectOrganization.settledAt': 1 },
    {
      name: 'conversation_pending_settlement',
      partialFilterExpression: { 'projectOrganization.settlementStatus': 'pending' },
    },
  )
  await agentConversations().createIndex(
    { 'linkedResources.watch.mode': 1, 'linkedResources.checkedAt': 1 },
    {
      name: 'conversation_watched_resources',
      partialFilterExpression: { 'linkedResources.watch.mode': { $type: 'string' } },
    },
  )
  await agentConversations().createIndex(
    { 'workspace.path': 1, 'workspace.computer.ownerId': 1, 'workspace.computer.deviceId': 1 },
    {
      name: 'conversation_workspace_path',
      partialFilterExpression: { 'workspace.path': { $type: 'string' } },
    },
  )
  await agentConversations().createIndex(
    { 'projectOrganization.settledAt': 1, lastActiveAt: 1 },
    {
      name: 'conversation_settled_retention',
      partialFilterExpression: { 'projectOrganization.settledAt': { $type: 'date' } },
    },
  )
  await agentConversations().createIndex(
    { teamId: 1, userId: 1, 'projectFork.sourceSessionId': 1 },
    {
      name: 'conversation_project_fork_source',
      partialFilterExpression: { 'projectFork.sourceSessionId': { $type: 'string' } },
    },
  )
  await db()
    .collection('agent_project_moves')
    .createIndex({ teamId: 1, ownerId: 1, sessionId: 1, targetRuntimeId: 1, updatedAt: -1 })
  await db()
    .collection('agent_project_runs')
    .createIndex({ teamId: 1, ownerId: 1, sessionId: 1, createdAt: -1 })
  await db()
    .collection('agent_project_runs')
    .createIndex({ ownerId: 1, sessionId: 1, streamId: 1 }, { name: 'project_run_stream' })
  await db()
    .collection('agent_project_runs')
    .createIndex(
      { teamId: 1, ownerId: 1, sessionId: 1, state: 1, updatedAt: 1 },
      {
        name: 'project_run_active_state',
        partialFilterExpression: { state: { $in: ['capturing', 'awaiting_end', 'pending'] } },
      },
    )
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
    .collection('agent_project_terminals')
    .createIndex(
      { 'checkout.computer.ownerId': 1, 'checkout.computer.deviceId': 1 },
      { name: 'project_terminal_computer' },
    )
  await db()
    .collection('agent_project_terminals')
    .createIndex(
      { teamId: 1, ownerId: 1, 'checkout.sessionId': 1, createdAt: 1 },
      { name: 'project_terminal_session' },
    )
  await db()
    .collection('agent_project_history')
    .createIndex(
      { teamId: 1, ownerId: 1, sessionId: 1, state: 1, changedAt: -1 },
      { name: 'project_history_session_state' },
    )
  await db()
    .collection('agent_code_launches')
    .createIndex({ userId: 1, teamId: 1, sessionId: 1 }, { name: 'code_launch_session' })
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
  await db()
    .collection('agent_project_checkout_leases')
    .createIndex(
      { teamId: 1, ownerId: 1, 'checkout.sessionId': 1, purpose: 1 },
      { name: 'checkout_lease_session_purpose' },
    )
  await db()
    .collection('agent_project_checkout_leases')
    .createIndex(
      { teamId: 1, ownerId: 1, operationId: 1, purpose: 1 },
      { name: 'checkout_lease_operation_purpose' },
    )
}

export const scoped = (scope: ProjectScope, id?: string): Filter<Project> => ({
  ...scope,
  ...(id ? { _id: id } : {}),
})
