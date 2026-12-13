import { workspaceBindingKey } from '../api/workspace-binding.ts'
import type { WorkspaceBinding } from '../api/workspace-binding.ts'
export { workspaceBindingKey }
export type { WorkspaceBinding }
import { request, withQuery } from '../workspace-request.ts'
import type { Project, ProjectOperationView } from './projectRegistry'
import type { AgentConversation } from '../api/agent-types'
import type { FileTransferGroup } from '../types/app-misc'

const pathFor = (
  teamId: string,
  sessionId: string,
  endpoint: string,
  query: Record<string, string | undefined> = {},
) =>
  withQuery(`/agent/conversations/${encodeURIComponent(sessionId)}/project-workspace/${endpoint}`, {
    teamId,
    ...query,
  })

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
  | { action: 'commit'; message: string }
  | { action: 'switch'; branch: string }
  | { action: 'push' | 'pull' | 'fetch' | 'publish' | 'refresh_default'; remote: string }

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

export type PullTarget = {
  head: string
  commit: string
  headRepository: string
  headRepositoryId: number
  baseRepository: string
  baseRepositoryId: number
}
export type PullSelection = {
  repository?: string
  headRemote: string
  baseRemote: string
  installationId: number
}
export type PullItem = {
  number: number
  title: string
  state: 'open' | 'closed' | 'merged'
  draft: boolean
  base: string
  headCommit: string
  url: string
  createdAt: string
  linkedResourceId?: string
}
export type PullLookup = {
  target: PullTarget
  defaultBranch: string
  remoteHead: string | null
  pushed: boolean
  baseWritable: boolean
  dirty: boolean
  truncated: boolean
  pulls: PullItem[]
}
export type PullContext = {
  head: string | null
  commit: string | null
  dirty: boolean
  truncated: boolean
  remotes: { name: string; fetch: string | null; push: string | null }[]
  installations: { id: number; label: string }[]
  operations: {
    operationId: string
    state: 'unknown' | 'confirmed'
    number?: number
    head: string
    base: string
    repository: string
    historical: boolean
    updatedAt: string
  }[]
}
export type PullNumber = PullSelection & { expected: PullTarget; number: number }
export type PullCreate = PullSelection & {
  expected: PullTarget
  operationId: string
  base: string
  title: string
  body: string
  draft: boolean
}
export type PullReview = PullItem & {
  health: 'checks_failed' | 'changes_requested' | 'conflict' | null
  ci: 'failed' | 'pending' | 'passed' | 'none' | 'unavailable'
  checkCount: number | null
  statusCount: number | null
  reviews: { user: string; state: string }[] | null
}
type PullResult = {
  operationId: string
  confirmation: 'created' | 'existing' | 'reconciled'
  headChanged: boolean
  pull: PullItem
  resource?: import('../api/session-resource-types').SessionResource
  linkPending: boolean
}
export const workspacePullContext = (teamId: string, sessionId: string, repository?: string) =>
  request<PullContext>(
    pathFor(teamId, sessionId, 'pulls', { repository }),
    'GET',
    undefined,
    45_000,
  )
export const lookupWorkspacePulls = (teamId: string, sessionId: string, input: PullSelection) =>
  request<PullLookup>(pathFor(teamId, sessionId, 'pulls/lookup'), 'POST', input, 120_000)
export const inspectWorkspacePull = (teamId: string, sessionId: string, input: PullNumber) =>
  request<PullReview>(pathFor(teamId, sessionId, 'pulls/inspect'), 'POST', input, 120_000)
export const linkWorkspacePull = (teamId: string, sessionId: string, input: PullNumber) =>
  request<{ resource: import('../api/session-resource-types').SessionResource; pull: PullItem }>(
    pathFor(teamId, sessionId, 'pulls/link'),
    'POST',
    input,
    120_000,
  )
export const createWorkspacePull = (teamId: string, sessionId: string, input: PullCreate) =>
  request<PullResult>(pathFor(teamId, sessionId, 'pulls/create'), 'POST', input, 120_000)
export const reconcileWorkspacePull = (teamId: string, sessionId: string, operationId: string) =>
  request<PullResult>(
    pathFor(teamId, sessionId, 'pulls/reconcile'),
    'POST',
    { operationId },
    120_000,
  )
export const settleWorkspacePull = (
  teamId: string,
  sessionId: string,
  input: PullNumber & { resourceId: string },
) =>
  request<Pick<AgentConversation, 'projectOrganization' | 'workspace'>>(
    pathFor(teamId, sessionId, 'pulls/settle'),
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
