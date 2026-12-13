import { request, withQuery } from '../workspace-request'
import type { SessionResource } from '../api/session-resource-types'
import type { PullReview } from './projectWorkspace'

export type LinkTarget = { repository?: string; resourceId: string }
export type WatchMode = 'off' | 'notify' | 'wake'
export type GithubLink = SessionResource & { integrationId: string }
type Capabilities = {
  pulls: boolean
  issues: boolean
  review: boolean
  checks: boolean
  statuses?: boolean
  actions: boolean
  retry: boolean
  merge: boolean
  update: boolean
  watch: boolean
  webhooks: string[]
}
export type LinkList = {
  installations: { id: number; label: string }[]
  remotes: string[]
  resources: GithubLink[]
}
export type LinkChoice = {
  repository?: string
  installationId: number
  remote: string
  kind: 'pull' | 'issue'
}
export type LinkResult = {
  number: number
  title: string
  head?: string
  url: string
  kind: LinkChoice['kind']
}
type Common = {
  url: string
  title: string
  description?: string
  remote: string
  number: number
  state: string
  capabilities: Capabilities
  comments: { id: number; author?: string; text: string; createdAt: string }[] | null
}
export type IssueDetails = Common & { kind: 'issue' }
export type PrDetails = Common &
  Pick<PullReview, 'ci' | 'health' | 'reviews'> & {
    kind: 'pull'
    head: string
    base: string
    baseCommit?: string
    branch: string
    draft?: boolean
    files:
      | {
          filename: string
          status: string
          additions: number
          deletions: number
          patch?: string
          partial: boolean
        }[]
      | null
    threads: {
      truncated: boolean
      threads: {
        isResolved: boolean
        isOutdated: boolean
        line: number | null
        path: string
        comments: { id: string; body: string; author?: string }[]
      }[]
    } | null
    checksPartial?: boolean
    checks: { id: number; name: string; status: string; summary?: string; url: string }[] | null
    runs: { id: number; name: string; status: string; attempt: number; url: string }[] | null
  }
export type GithubAction =
  | { kind: 'comment' | 'request_changes' | 'approve'; text: string }
  | { kind: 'reply'; text: string; commentId: string }
  | { kind: 'retry'; runId: number; attempt: number }
  | { kind: 'update' | 'merge' | 'close' }
export type GithubWrite = LinkTarget & {
  operationId: string
  head: string
  base: string
  baseCommit: string
  action: GithubAction
}
const path = (teamId: string, sessionId: string, suffix = '', repository?: string) =>
  withQuery(
    '/agent/conversations/' + encodeURIComponent(sessionId) + '/project-workspace/links' + suffix,
    { teamId, repository },
  )

export const workspaceLinks = (team: string, session: string, repo?: string) =>
  request<LinkList>(path(team, session, '', repo), 'GET', undefined, 45_000)
export const githubPicker = (team: string, session: string, body: LinkChoice) =>
  request<{ capabilities: Capabilities; items: LinkResult[]; truncated: boolean }>(
    path(team, session, '/browse'),
    'POST',
    body,
    45_000,
  )
export const linkGithubItem = (
  team: string,
  session: string,
  body: LinkChoice & { number: number },
) => request<{ id: string }>(path(team, session, '/link'), 'POST', body, 60_000)
export const configureGithubItem = (
  team: string,
  session: string,
  body: LinkTarget & {
    mode: WatchMode | 'unlink' | 'seen'
    revision: string | null
    relatedTo?: string | null
  },
) => request<{ ok: true }>(path(team, session, '/configure'), 'POST', body, 60_000)
export const githubDetails = (
  team: string,
  session: string,
  body: LinkTarget,
  signal?: AbortSignal,
) =>
  request<PrDetails | IssueDetails>(path(team, session, '/inspect'), 'POST', body, 90_000, signal)
export const githubAction = (team: string, session: string, body: GithubWrite) =>
  request<{ ok: true }>(path(team, session, '/publish'), 'POST', body, 90_000)
