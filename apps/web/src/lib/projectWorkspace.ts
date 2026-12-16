import { workspaceBindingKey } from '../api/workspace-binding.ts'
import type { WorkspaceBinding } from '../api/workspace-binding.ts'
import { request } from '../workspace-request.ts'
import type { ProjectOperationView } from './projectRegistry'
import type { AgentConversation } from '../api/agent-types'
import type { FileTransferGroup } from '../types/app-misc'

import { pathFor } from './workspacePath.ts'

export { workspaceBindingKey }
export type { WorkspaceBinding }

export const workspaceQueryKey = (teamId: string, sessionId: string) =>
  ['project-workspace', teamId, sessionId] as const
export const workspaceBindingQueryKey = (
  teamId: string,
  sessionId: string,
  binding: WorkspaceBinding,
) => [...workspaceQueryKey(teamId, sessionId), 'binding', workspaceBindingKey(binding)] as const
type Kind = 'file' | 'directory'
export type WorkspaceFile = {
  size: number
  revision: string
  binary: boolean
  preview?: { mime: string; data: string }
  editable: boolean
  text: string | null
}

export type WorkspaceStatus = {
  revision: number
  host: {
    state: 'connected' | 'access' | 'offline'
    version?: string
    exec: boolean
    browser: boolean
    terminal: boolean | null
    attachments?: boolean | null
  }
  pick: { model?: string; effort?: string; fast?: string }
  runtimeId?: string
  billing: 'agent' | 'provider'
  inherited: boolean
  contextWindow?: { used: number; size: number; at: string }
  usage?: AgentConversation['tokenUsage']
}
export function workspaceStatus(teamId: string, sessionId: string, binding: WorkspaceBinding) {
  return request<WorkspaceStatus>(pathFor(teamId, sessionId, 'status'), 'POST', binding)
}

export function workspaceTools(teamId: string, sessionId: string, binding: WorkspaceBinding) {
  return request<{ tools: string[]; connectors: string[] }>(
    pathFor(teamId, sessionId, 'tools'),
    'POST',
    binding,
  )
}

export function workspaceEditor(
  teamId: string,
  sessionId: string,
  expectedWorkspace: WorkspaceBinding,
  application?: string,
  path?: string,
) {
  return request<{ available: string[] }>(
    pathFor(teamId, sessionId, 'editor'),
    'POST',
    application
      ? { action: 'open', expectedWorkspace, application, path }
      : { action: 'applications', expectedWorkspace },
    45_000,
  )
}

export const workspaceFiles = (
  teamId: string,
  sessionId: string,
  path: string,
  binding: WorkspaceBinding,
) =>
  request<{ entries: { name: string; kind: Kind }[]; truncated: boolean }>(
    pathFor(teamId, sessionId, 'files', { path, expectedWorkspace: JSON.stringify(binding) }),
    'GET',
    undefined,
    45_000,
  )
export const workspaceSearch = (
  teamId: string,
  sessionId: string,
  query: string,
  binding: WorkspaceBinding,
  content = false,
  signal?: AbortSignal,
) =>
  request<{
    entries: { path: string; kind: Kind; line?: number; column?: number; snippet?: string }[]
    truncated: boolean
  }>(
    pathFor(teamId, sessionId, 'search', {
      query,
      content: content ? '1' : undefined,
      expectedWorkspace: JSON.stringify(binding),
    }),
    'GET',
    undefined,
    45_000,
    signal,
  )
export const workspaceIndex = (
  teamId: string,
  sessionId: string,
  binding: WorkspaceBinding,
  signal?: AbortSignal,
) =>
  request<{ paths: string[]; truncated: boolean }>(
    pathFor(teamId, sessionId, 'index', { expectedWorkspace: JSON.stringify(binding) }),
    'GET',
    undefined,
    45_000,
    signal,
  )
export const workspaceFile = (
  teamId: string,
  sessionId: string,
  path: string,
  binding: WorkspaceBinding,
  preview = false,
) =>
  request<WorkspaceFile>(
    pathFor(teamId, sessionId, 'file', {
      path,
      preview: preview ? '1' : undefined,
      expectedWorkspace: JSON.stringify(binding),
    }),
    'GET',
    undefined,
    45_000,
  )
export const saveWorkspaceFile = (
  teamId: string,
  sessionId: string,
  input: {
    operationId: string
    path: string
    text: string
    expectedRevision: string | null
    expectedWorkspace: WorkspaceBinding
  },
) =>
  request<{ revision: string; size: number }>(
    pathFor(teamId, sessionId, 'file'),
    'POST',
    input,
    45_000,
  )
export type AttachmentWorkspace = WorkspaceBinding
export const workspaceAttachment = (
  teamId: string,
  sessionId: string,
  messageId: string,
  groupId: string,
) =>
  request<FileTransferGroup>(
    pathFor(teamId, sessionId, 'attachment', { messageId, groupId }),
    'GET',
    undefined,
    45_000,
  )
export const importWorkspaceAttachment = (
  teamId: string,
  sessionId: string,
  input: {
    messageId: string
    groupId: string
    fileId: string
    operationId: string
    path: string
    expectedWorkspace: AttachmentWorkspace
  },
) =>
  request<{ revision: string; size: number } | { pending: true; operation: ProjectOperationView }>(
    pathFor(teamId, sessionId, 'attachment'),
    'POST',
    input,
    45_000,
  )

export {
  workspaceRepositories,
  workspaceGit,
  workspaceRuns,
  workspaceDiff,
  workspacePatch,
  mutateWorkspaceGit,
  workspacePendingOperation,
  reconcileWorkspaceOperation,
  runWorkspaceAction,
  workspacePreparation,
  retryWorkspacePreparation,
  cancelWorkspacePreparation,
  promoteWorkspaceScratch,
} from './workspaceGitApi.ts'
export type {
  WorkspaceGit,
  WorkspaceRun,
  DiffSelection,
  GitChange,
  GitAction,
  PatchOptions,
} from './workspaceGitApi.ts'
export {
  previewWorkspaceRestore,
  restoreWorkspaceCheckpoint,
  workspaceRestores,
  workspaceHistory,
  previewHistory,
  applyHistory,
  createWorkspaceFork,
  workspaceRetention,
  previewRetention,
  changeRetention,
} from './workspaceHistoryApi.ts'
export type {
  RestoreSource,
  HistoryMode,
  HistoryOperation,
  ProjectForkSelection,
  WorkspaceRetention,
  RetentionPreview,
} from './workspaceHistoryApi.ts'
export {
  workspacePullContext,
  lookupWorkspacePulls,
  inspectWorkspacePull,
  linkWorkspacePull,
  createWorkspacePull,
  reconcileWorkspacePull,
  settleWorkspacePull,
} from './workspacePullApi.ts'
export type {
  PullTarget,
  PullSelection,
  PullItem,
  PullLookup,
  PullContext,
  PullNumber,
  PullCreate,
  PullReview,
} from './workspacePullApi.ts'
