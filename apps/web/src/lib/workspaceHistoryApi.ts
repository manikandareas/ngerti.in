import { request } from '../workspace-request.ts'
import type { AgentConversation } from '../api/agent-types'

import type { GitChange } from './workspaceGitApi.ts'
import { pathFor } from './workspacePath.ts'

export type RestoreSource =
  | { source: 'run'; runId: string; stage: 'start' | 'end'; repository?: string }
  | { source: 'backup'; restoreId: string; repository?: string }
export const previewWorkspaceRestore = (teamId: string, sessionId: string, source: RestoreSource) =>
  request<{ restoreId: string; files: GitChange[]; truncated: boolean; stagingChanges: boolean }>(
    pathFor(teamId, sessionId, 'restore-preview'),
    'POST',
    source,
    45_000,
  )
export const restoreWorkspaceCheckpoint = (teamId: string, sessionId: string, restoreId: string) =>
  request<{ ok: true; restoreId: string }>(
    pathFor(teamId, sessionId, 'restore'),
    'POST',
    { restoreId },
    45_000,
  )
export const workspaceRestores = (teamId: string, sessionId: string) =>
  request<
    {
      id: string
      createdAt: string
      status: 'pending' | 'unknown' | 'succeeded' | 'failed'
      repository?: string
      workspaceId?: string
      workspacePath?: string
    }[]
  >(pathFor(teamId, sessionId, 'restores'))

export type HistoryMode = 'conversation' | 'files' | 'fresh' | 'restart'
export type HistoryOperation = {
  operationId: string
  mode: HistoryMode
  turns: number
  state: 'preview' | 'applying' | 'compensating' | 'recovery' | 'complete' | 'cancelled'
  createdAt: string
  changedAt?: string
  repositories: { repository?: string; files: string[]; stagingChanges: boolean }[]
}
export const workspaceHistory = (teamId: string, sessionId: string) =>
  request<{ pending: HistoryOperation | null; recent: HistoryOperation[] }>(
    pathFor(teamId, sessionId, 'history'),
  )
export const previewHistory = (
  teamId: string,
  sessionId: string,
  mode: HistoryMode,
  messageId?: string,
) =>
  request<HistoryOperation>(
    pathFor(teamId, sessionId, 'history-preview'),
    'POST',
    { mode, messageId },
    120_000,
  )
export const applyHistory = (teamId: string, sessionId: string, operationId: string) =>
  request<HistoryOperation>(
    pathFor(teamId, sessionId, 'history-apply'),
    'POST',
    { operationId },
    180_000,
  )
export type ProjectForkSelection = { mode: 'same' } | import('./projectRegistry').WorkspaceSelection
export const createWorkspaceFork = (
  teamId: string,
  sessionId: string,
  input: {
    forkSessionId: string
    kind: 'fork' | 'side-chat'
    selectionOnly?: boolean
    selection: ProjectForkSelection
    beforeMessageId?: string
    retrySetup?: boolean
  },
) =>
  request<{ sessionId: string; workspace: AgentConversation['workspace']; context: 'portable' }>(
    pathFor(teamId, sessionId, 'fork'),
    'POST',
    input,
    120_000,
  )

type RetentionRepository = { relativePath: string; branch: string; commit: string; path: string }
export type WorkspaceRetention = {
  workspaceId?: string
  cleanupExcluded?: boolean
  cleanupRevision?: number
  cleanupDays?: number | null
  managed: boolean
  state: 'ready' | 'removing' | 'removed' | 'recreating' | 'partial'
  repositories: RetentionRepository[]
  canPreview: boolean
}
export type RetentionPreview =
  | { eligible: true; preview: string; repositories: RetentionRepository[] }
  | { eligible: false; reason: string }
export const workspaceRetention = (teamId: string, sessionId: string) =>
  request<WorkspaceRetention>(pathFor(teamId, sessionId, 'retention'))
export const previewRetention = (teamId: string, sessionId: string) =>
  request<RetentionPreview>(
    pathFor(teamId, sessionId, 'retention-preview'),
    'GET',
    undefined,
    45_000,
  )
export const changeRetention = (
  teamId: string,
  sessionId: string,
  input:
    | { action: 'remove'; preview: string }
    | { action: 'recreate' | 'reconcile' }
    | { action: 'exclude'; workspaceId: string; expectedRevision: number; excluded: boolean },
) =>
  request<{ state: WorkspaceRetention['state'] }>(
    pathFor(teamId, sessionId, 'retention'),
    'POST',
    input,
    60_000,
  )
