import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { agentConversations } from '../db/shared'
import { runtimeMatchesProjectComputer } from './computer'
import { inspectProjectRoot } from './host'
import { resolveRepositoryFolders } from './repositories'

import type { CreateProjectInput, ProjectSettings, UpdateProjectInput } from './contracts'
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

const scoped = (scope: ProjectScope, id?: string): Filter<Project> => ({
  ...scope,
  ...(id ? { _id: id } : {}),
})

export function projectView({ _id, ownerId: _ownerId, teamId: _teamId, ...project }: Project) {
  return { id: _id, ...project }
}

export async function listProjects(scope: ProjectScope) {
  const rows = await projects()
    .find({ ...scoped(scope), unregisteredAt: null })
    .sort({ pinnedAt: -1, updatedAt: -1 })
    .toArray()

  return rows.map(projectView)
}

export async function requireProject(scope: ProjectScope, id: string) {
  const project = await projects().findOne(scoped(scope, id))

  if (!project) throw new AppError(404, 'project_not_found', 'Project not found.')

  return project
}

/** Link only legacy tasks whose effective folder already matches this computer and canonical path. */
async function registerLegacyTasks(project: Project) {
  const candidates = agentConversations().find(
    {
      teamId: project.teamId,
      userId: project.ownerId,
      avatar: { $exists: false },
      kind: { $ne: 'channel' },
      'workspace.path': project.rootPath,
      'workspace.projectId': { $exists: false },
      'workspace.state': { $in: [null, 'ready'] },
      $expr: { $eq: ['$runtimeId', '$workspace.runtimeId'] },
    },
    { projection: { sessionId: 1, runtimeId: 1, workspace: 1 } },
  )

  for await (const task of candidates) {
    if (!runtimeMatchesProjectComputer(task.runtimeId, project.computer)) continue
    await agentConversations().updateOne(
      {
        sessionId: task.sessionId,
        userId: project.ownerId,
        teamId: project.teamId,
        runtimeId: task.runtimeId,
        'workspace.runtimeId': task.runtimeId,
        'workspace.path': project.rootPath,
        'workspace.projectId': { $exists: false },
        'workspace.state': { $in: [null, 'ready'] },
      },
      { $set: { 'workspace.projectId': project._id, 'workspace.computer': project.computer } },
    )
  }
}

export async function createProject(
  scope: ProjectScope,
  input: CreateProjectInput,
  inspect = inspectProjectRoot,
) {
  const { rootPath, repositoryRoot, computer } = await inspect(
    scope,
    input.deviceId,
    input.rootPath,
  )
  const filter = {
    ...scope,
    'computer.ownerId': computer.ownerId,
    'computer.deviceId': computer.deviceId,
    rootPath,
  }
  const now = new Date()

  try {
    const created = await projects().findOneAndUpdate(
      filter,
      {
        $setOnInsert: {
          _id: randomUUID(),
          ...scope,
          computer,
          rootPath,
          repositoryRoot,
          name: input.name ?? (basename(rootPath) || rootPath),
          settings: {},
          revision: 1,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true, returnDocument: 'after' },
    )

    if (created) {
      const restored = created.unregisteredAt
        ? await projects().findOneAndUpdate(
            { ...filter, revision: created.revision },
            {
              $set: { unregisteredAt: null, archivedAt: null, repositoryRoot, updatedAt: now },
              $inc: { revision: 1 },
            },
            { returnDocument: 'after' },
          )
        : created

      if (!restored) throw new AppError(409, 'project_conflict', 'Refresh and try again.')
      await registerLegacyTasks(restored)

      return projectView(restored)
    }
  } catch (error) {
    // The unique index also arbitrates concurrent registration from two clients.
    if ((error as { code?: number }).code !== 11000) throw error
  }
  const existing = await projects().findOne(filter)

  if (!existing)
    throw new AppError(409, 'project_registration_conflict', 'Retry project registration.')
  await registerLegacyTasks(existing)

  return projectView(existing)
}

export async function updateProject(scope: ProjectScope, id: string, input: UpdateProjectInput) {
  const current = await requireProject(scope, id)

  if (
    input.settings?.defaultRuntimeId &&
    !runtimeMatchesProjectComputer(input.settings.defaultRuntimeId, current.computer)
  )
    throw new AppError(409, 'project_computer_mismatch', 'Choose an agent on the project computer.')
  if (input.settings?.defaultModel && !input.settings.defaultRuntimeId)
    throw new AppError(
      400,
      'project_model_requires_agent',
      'Choose a default agent for this model.',
    )
  if (
    input.settings?.repositoryFolders &&
    JSON.stringify(input.settings.repositoryFolders) !==
      JSON.stringify(current.settings.repositoryFolders ?? [])
  ) {
    const rows = await resolveRepositoryFolders(current, input.settings.repositoryFolders)

    input = {
      ...input,
      settings: { ...input.settings, repositoryFolders: rows.map((row) => row.relativePath) },
    }
  }
  const now = new Date()
  const changes: Partial<Project> = {
    updatedAt: now,
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.icon === undefined ? {} : { icon: input.icon }),
    ...(input.settings === undefined ? {} : { settings: input.settings }),
    ...(input.pinned === undefined
      ? {}
      : { pinnedAt: input.pinned ? (current.pinnedAt ?? now) : null }),
    ...(input.archived === undefined
      ? {}
      : { archivedAt: input.archived ? (current.archivedAt ?? now) : null }),
  }
  const result = await projects().findOneAndUpdate(
    { ...scoped(scope, id), revision: input.expectedRevision },
    { $set: changes, $inc: { revision: 1 } },
    { returnDocument: 'after' },
  )

  if (!result)
    throw new AppError(409, 'project_conflict', 'The project changed. Refresh and try again.')

  return projectView(result)
}

export async function repairProject(
  scope: ProjectScope,
  id: string,
  input: { expectedRevision: number; rootPath: string },
) {
  const project = await requireProject(scope, id)
  const root = await inspectProjectRoot(
    scope,
    project.computer.deviceId,
    input.rootPath,
    project.computer.ownerId,
  )

  if (root.rootPath !== project.rootPath) {
    const [task, workspace] = await Promise.all([
      agentConversations().findOne(
        { userId: scope.ownerId, teamId: scope.teamId, 'workspace.projectId': id },
        { projection: { _id: 1 } },
      ),
      db()
        .collection('agent_project_workspaces')
        .findOne({ ...scope, projectId: id }, { projection: { _id: 1 } }),
    ])

    if (task || workspace)
      throw new AppError(
        409,
        'project_root_in_use',
        'Existing tasks use this folder. Restore it at its original location or register the new folder separately.',
      )
  }
  try {
    const result = await projects().findOneAndUpdate(
      { ...scoped(scope, id), revision: input.expectedRevision },
      {
        $set: {
          rootPath: root.rootPath,
          repositoryRoot: root.repositoryRoot,
          updatedAt: new Date(),
        },
        $inc: { revision: 1 },
      },
      { returnDocument: 'after' },
    )

    if (!result)
      throw new AppError(409, 'project_conflict', 'The project changed. Refresh and try again.')

    return projectView(result)
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw new AppError(
        409,
        'project_folder_registered',
        'This folder is already registered as a project.',
      )
    throw error
  }
}

/** Removing a registry entry does not delete files, worktrees or historical task bindings. */
export async function unregisterProject(scope: ProjectScope, id: string, expectedRevision: number) {
  const now = new Date()
  const result = await projects().findOneAndUpdate(
    { ...scoped(scope, id), revision: expectedRevision },
    { $set: { unregisteredAt: now, updatedAt: now }, $inc: { revision: 1 } },
    { returnDocument: 'after' },
  )

  if (!result)
    throw new AppError(409, 'project_conflict', 'The project changed. Refresh and try again.')

  return projectView(result)
}
