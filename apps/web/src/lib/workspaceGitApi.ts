import type { WorkspaceBinding } from '../api/workspace-binding.ts'
import { request, withQuery } from '../workspace-request.ts'
import type { Project, ProjectOperationView } from './projectRegistry'
import type { AgentConversation } from '../api/agent-types'

import { pathFor } from './workspacePath.ts'

export type WorkspaceGit =
  | { available: false }
  | {
      available: true
      revision: string
      branch: string
      refs: string[]
      remotes: string[]
      defaultBranches?: { remote: string; branch: string }[]
      baseCommit?: string
      truncated: boolean
      files: { path: string; oldPath?: string; index: string; worktree: string }[]
      history: { commit: string; time: string; title: string }[]
    }
export type WorkspaceRun = {
  id: string
  streamId: string
  path: string
  workspaceId?: string
  state: 'capturing' | 'awaiting_end' | 'pending' | 'ready' | 'partial' | 'unavailable' | 'failed'
  reason?: string
  origin?: 'runtime' | 'interactive'
  baselineKind?: 'before_prompt' | 'observed'
  endKind?: 'observed' | 'recovered_observed'
  createdAt: string
  updatedAt: string
  repositories?: {
    relativePath: string
    state: 'awaiting_end' | 'ready' | 'failed' | 'pending' | 'unavailable'
    reason?: string
  }[]
  attribution: 'observed_changes'
  baseline?: { commit: string; head: string | null; indexTree: string | null; capturedAt: string }
  end?: { commit: string; head: string | null; indexTree: string | null; capturedAt: string }
}
export type DiffSelection = {
  mode: 'working' | 'staged' | 'unstaged' | 'run' | 'branch' | 'commit'
  runId?: string
  baseRef?: string
  commit?: string
  path?: string
  repository?: string
}
export type GitChange = {
  path: string
  status: string
  oldPath?: string
  added?: number
  removed?: number
  binary?: boolean
}
export type GitAction =
  | { action: 'stage' | 'unstage'; paths: string[] }
  | { action: 'commit'; message: string; paths?: string[]; all?: true; newBranch?: string }
  | { action: 'switch'; branch: string }
  | { action: 'push' | 'pull' | 'fetch' | 'publish' | 'refresh_default'; remote: string }
export const workspaceRepositories = (teamId: string, sessionId: string) =>
  request<{
    repositories: { relativePath: string; path: string; branch?: string; baseCommit?: string }[]
    shared?: boolean
  }>(pathFor(teamId, sessionId, 'repositories'), 'GET', undefined, 45_000)
export const workspaceGit = (teamId: string, sessionId: string, repository?: string) =>
  request<WorkspaceGit>(pathFor(teamId, sessionId, 'git', { repository }), 'GET', undefined, 45_000)
export const workspaceRuns = (teamId: string, sessionId: string, runId?: string) =>
  request<WorkspaceRun[]>(pathFor(teamId, sessionId, 'runs', { runId }))
export const workspaceDiff = (teamId: string, sessionId: string, selection: DiffSelection) =>
  request<{ files: GitChange[]; truncated: boolean }>(
    pathFor(teamId, sessionId, 'diff', selection),
    'GET',
    undefined,
    45_000,
  )
export type PatchOptions = { context?: '3' | '12' | '40' | '100'; whitespace?: 'ignore' }
export const workspacePatch = (
  teamId: string,
  sessionId: string,
  selection: DiffSelection & PatchOptions,
  signal?: AbortSignal,
) =>
  request<{ revision: string; patch: string; truncated: boolean }>(
    pathFor(teamId, sessionId, 'diff', selection),
    'GET',
    undefined,
    45_000,
    signal,
  )
export const mutateWorkspaceGit = (
  teamId: string,
  sessionId: string,
  action: GitAction,
  operationId: string,
  repository: string | undefined,
  expectedWorkspace: WorkspaceBinding,
  expectedRevision: string,
) =>
  request<{ ok: boolean; operationId: string }>(
    pathFor(teamId, sessionId, 'git'),
    'POST',
    { ...action, operationId, repository, expectedWorkspace, expectedRevision },
    45_000,
  )
export const workspacePendingOperation = (teamId: string, sessionId: string) =>
  request<{
    operationId: string
    state: 'held' | 'settling' | 'unknown'
    expiresAt: string
  } | null>(pathFor(teamId, sessionId, 'operation'))
export const reconcileWorkspaceOperation = (teamId: string, operationId: string) =>
  request<{ operationId: string; status: 'pending' | 'unknown' | 'succeeded' | 'failed' }>(
    withQuery(`/agent/projects/operations/${encodeURIComponent(operationId)}/reconcile`, {
      teamId,
    }),
    'POST',
    undefined,
    45_000,
  )

export const runWorkspaceAction = (
  teamId: string,
  sessionId: string,
  actionId: string,
  operationId: string,
  repository: string | undefined,
  expectedWorkspace: WorkspaceBinding,
  expectedProjectRevision?: number,
) =>
  request<{ status: 'succeeded' | 'failed'; exitCode: number; output: string; truncated: boolean }>(
    pathFor(teamId, sessionId, 'action'),
    'POST',
    { actionId, operationId, repository, expectedWorkspace, expectedProjectRevision },
    45_000,
  )
export const workspacePreparation = (teamId: string, sessionId: string) =>
  request<{
    state?: 'preparing' | 'ready' | 'failed' | 'cancelled'
    path?: string
    setupProgress?: { completed: number; total: number; current?: string }
    setupOperation?: ProjectOperationView | null
  } | null>(pathFor(teamId, sessionId, 'preparation'))
export const retryWorkspacePreparation = (teamId: string, sessionId: string) =>
  request<{ retried: number }>(
    pathFor(teamId, sessionId, 'retry-preparation'),
    'POST',
    undefined,
    45_000,
  )
export const cancelWorkspacePreparation = (teamId: string, sessionId: string) =>
  request<{ requested: boolean }>(
    pathFor(teamId, sessionId, 'cancel-preparation'),
    'POST',
    undefined,
    45_000,
  )
export const promoteWorkspaceScratch = (teamId: string, sessionId: string, name?: string) =>
  request<{ project: Project; workspace: AgentConversation['workspace'] }>(
    pathFor(teamId, sessionId, 'promote'),
    'POST',
    name ? { name } : {},
    45_000,
  )
