import { request, withQuery } from '../workspace-request'
import type { AgentProvider } from '../types/runtime'
import type { AgentCredentialSelection } from '../api'
import type { WorkspaceSelection } from '../api/agent-types'
import type { SessionConfigPick } from '../api/session-config-types'
import type { PermissionMode } from './permissionMode'

export type Choice = {
  agentRuntime: AgentProvider
  runtimeId: string
  providerConnectionId?: string
  initialSessionConfig: SessionConfigPick
}
export type AttemptBase = { repository?: string; commit: string }
export type AttemptChild = {
  sessionId: string
  model: string
  agentRuntime: AgentProvider
  runtimeId: string
  providerConnectionId?: string
  settings: SessionConfigPick
  state: 'ready' | 'preparing' | 'failed' | 'started' | 'queued' | 'unconfirmed' | 'unavailable'
  exists: boolean
  checkout?: string
  outcome?: 'completed' | 'failed' | 'stopped'
  result?: string
  retryable: boolean
  error?: string
}
export type Attempts = {
  id: string
  createdAt: string
  prompt: string
  bases: AttemptBase[]
  children: AttemptChild[]
}
export type CompareDraft = { projectRevision: number; selection: WorkspaceSelection }
export type Comparison = CompareDraft & {
  operationId: string
  prompt: string
  bases: AttemptBase[]
  choices: Choice[]
  permissionMode: PermissionMode
  credentialAccess: AgentCredentialSelection
}
export type ApplyPreview = { patch: string; path: string; operationId?: string }

const path = (
  teamId: string,
  projectId: string,
  extra = '',
  groupId?: string,
  sessionId?: string,
) =>
  withQuery('/agent/projects/' + encodeURIComponent(projectId) + '/attempts' + extra, {
    teamId,
    groupId,
    sessionId,
  })

export const comparisonKey = (team: string, project: string) =>
  ['project-attempts', team, project] as const
export const listAttempts = (team: string, project: string, group?: string, sessionId?: string) =>
  request<Attempts[]>(path(team, project, '', group, sessionId), 'GET', undefined, 40_000)
export const comparisonBase = (team: string, project: string, input: CompareDraft) =>
  request<AttemptBase[]>(path(team, project, '/base'), 'POST', input, 60_000)
export const createAttempts = (team: string, project: string, input: Comparison) =>
  request<Attempts>(path(team, project), 'POST', input, 75_000)
const send = (team: string, project: string, id: string, action: string, sessionId: string) =>
  path(
    team,
    project,
    '/' + encodeURIComponent(id) + '/' + action + '/' + encodeURIComponent(sessionId),
  )

export const startAttempt = (team: string, project: string, id: string, sessionId: string) =>
  request<{ status: string }>(send(team, project, id, 'start', sessionId), 'POST', {}, 120_000)
export const previewAttempt = (
  team: string,
  project: string,
  id: string,
  sessionId: string,
  repository?: string,
) =>
  request<ApplyPreview>(
    send(team, project, id, 'preview', sessionId),
    'POST',
    { repository },
    75_000,
  )
export const applyAttempt = (
  team: string,
  project: string,
  id: string,
  sessionId: string,
  operationId: string,
  repository?: string,
) =>
  request<{ ok: true }>(
    send(team, project, id, 'apply', sessionId),
    'POST',
    { operationId, repository },
    90_000,
  )
