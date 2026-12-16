import { useQuery } from '@tanstack/react-query'

import { request, withQuery } from '../workspace-request.ts'
import { queryKeys } from './query/keys.ts'
import { pushed, useAgentChanges } from '../components/channels/agentChanges.ts'
import type { AgentConversation } from '../api/agent-types.ts'
export type { WorkspaceSelection } from '../api/agent-types.ts'

export type Project = {
  id: string
  name: string
  icon?: string | null
  computer: { ownerId: string; deviceId: string }
  rootPath: string
  repositoryRoot: string | null
  settings: {
    defaultRuntimeId?: string
    defaultModel?: string
    workspaceMode?: 'root' | 'worktree'
    branchPrefix?: string
    actions?: {
      id: string
      name: string
      command: string
      runOnSetup?: boolean
      runOnSettle?: boolean
    }[]
    cleanupDays?: number | null
    repositoryFolders?: string[]
  }
  configSource?: { path: string; sha256: string }
  pinnedAt?: string | null
  archivedAt?: string | null
  unregisteredAt?: string | null
  revision: number
  createdAt: string
  updatedAt: string
}

const projectPath = (teamId: string, id?: string) =>
  withQuery(`/agent/projects${id ? '/' + encodeURIComponent(id) : ''}`, { teamId })

export function registerProject(teamId: string, deviceId: string, rootPath: string) {
  return request<Project>(projectPath(teamId), 'POST', { deviceId, rootPath }, 45_000)
}
export function getProject(teamId: string, projectId: string) {
  return request<Project>(projectPath(teamId, projectId))
}
export function previewProjectConfig(teamId: string, projectId: string) {
  return request<{ path: string; sha256: string; settings: Project['settings'] }>(
    withQuery(`/agent/projects/${projectId}/config`, { teamId }),
    'GET',
    undefined,
    45_000,
  )
}
export function importProjectConfig(teamId: string, project: Project, sha256: string) {
  return request<Project>(
    withQuery(`/agent/projects/${project.id}/config`, { teamId }),
    'POST',
    { expectedRevision: project.revision, sha256 },
    45_000,
  )
}

export type ProjectProvision = { operationId: string; deviceId: string; rootPath: string } & (
  { mode: 'create'; initGit: boolean } | { mode: 'clone'; source: string }
)
export type ProjectOperationView = {
  operationId: string
  status: 'pending' | 'unknown' | 'succeeded' | 'failed'
  hostState?: 'starting' | 'running' | 'cancelling' | 'unknown'
  progress?: { phase?: string; percent?: number; elapsedMs: number }
  cancelRequestedAt?: string
  cancelled?: boolean
}

export function discoverProjectRepositories(teamId: string, projectId: string) {
  return request<{ folders: string[]; truncated: boolean }>(
    withQuery(`/agent/projects/${encodeURIComponent(projectId)}/repositories`, { teamId }),
    'GET',
    undefined,
    45_000,
  )
}
export function projectFileIndex(teamId: string, projectId: string, signal?: AbortSignal) {
  return request<{ paths: string[]; truncated: boolean }>(
    withQuery(`/agent/projects/${encodeURIComponent(projectId)}/files`, { teamId }),
    'GET',
    undefined,
    45_000,
    signal,
  )
}
export function projectCheckoutOptions(teamId: string, projectId: string) {
  return request<{
    canWorktree: boolean
    refs: string[]
    repositories?: { relativePath: string; refs: string[] }[]
    worktrees: { path: string; branch?: string; head?: string; unavailable: boolean }[]
  }>(
    withQuery(`/agent/projects/${encodeURIComponent(projectId)}/checkouts`, { teamId }),
    'GET',
    undefined,
    45_000,
  )
}

export function provisionProject(teamId: string, input: ProjectProvision) {
  return request<Project | { pending: true; operation: ProjectOperationView }>(
    projectPath(teamId, 'provision'),
    'POST',
    input,
    45_000,
  )
}
export const cancelProjectProvision = (teamId: string, operationId: string) =>
  request<ProjectOperationView>(
    withQuery(`/agent/projects/operations/${encodeURIComponent(operationId)}/cancel`, { teamId }),
    'POST',
    undefined,
    45_000,
  )

export function browseProjectFolders(teamId: string, deviceId: string, path?: string) {
  return request<{ path: string; parent: string; folders: { name: string; path: string }[] }>(
    withQuery('/agent/projects/folders', { teamId, deviceId, path }),
    'GET',
    undefined,
    45_000,
  )
}

export function patchProject(
  teamId: string,
  project: Project,
  changes: {
    name?: string
    icon?: string | null
    pinned?: boolean
    archived?: boolean
    settings?: Project['settings']
  },
) {
  return request<Project>(projectPath(teamId, project.id), 'PATCH', {
    ...changes,
    expectedRevision: project.revision,
  })
}

export function repairProject(teamId: string, project: Project, rootPath: string) {
  return request<Project>(
    withQuery(`/agent/projects/${project.id}/repair`, { teamId }),
    'POST',
    {
      expectedRevision: project.revision,
      rootPath,
    },
    45_000,
  )
}

export function unregisterProject(teamId: string, project: Project) {
  return request<Project>(
    withQuery(`/agent/projects/${project.id}/unregister`, { teamId }),
    'POST',
    {
      expectedRevision: project.revision,
    },
  )
}

export function organizeProjectTask(
  teamId: string,
  sessionId: string,
  changes: {
    projectId?: string | null
    pinned?: boolean
    order?: number | null
    expectedRevision?: number
    settled?: boolean
    lastActiveAt?: string
    snoozedUntil?: string | null
  },
) {
  return request<Pick<AgentConversation, 'workspace' | 'projectOrganization'>>(
    withQuery(`/agent/conversations/${encodeURIComponent(sessionId)}/project-organization`, {
      teamId,
    }),
    'PATCH',
    changes,
    45_000,
  )
}

export function searchProjectTasks(
  teamId: string,
  projectId: string,
  search: string,
  cursor?: string,
) {
  return request<{
    conversations: AgentConversation[]
    nextCursor: string | null
    hasMore: boolean
  }>(
    withQuery('/agent/conversations', {
      teamId,
      projectId,
      search,
      limit: 30,
      cursor,
      scope: 'mine',
    }),
  )
}

export function useProjectRegistry(teamId: string) {
  useAgentChanges(teamId)

  return useQuery({
    queryKey: queryKeys.projects(teamId),
    queryFn: () => request<Project[]>(projectPath(teamId)),
    enabled: Boolean(teamId),
    refetchInterval: () => (pushed(teamId) ? 60_000 : 10_000),
    staleTime: 15_000,
  })
}
