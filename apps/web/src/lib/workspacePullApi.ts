import { request } from '../workspace-request.ts'
import type { AgentConversation } from '../api/agent-types'

import { pathFor } from './workspacePath.ts'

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
