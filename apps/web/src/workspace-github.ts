import { request, withQuery } from './workspace-request.ts'
import { startWorkspaceGithubInstall } from './workspace-team-oauth.ts'

import type { GithubPRDetail } from './types/github-pr-detail'
import type {
  GithubInstallation,
  GithubPR,
  GithubRepository,
  GithubWorkflowRun,
} from './types/onprem-git'

const installations = (teamId: string) =>
  `/teams/${encodeURIComponent(teamId)}/github-installations`
const installation = (teamId: string, id: number) => `${installations(teamId)}/${id}`
const repoPath = (teamId: string, id: number, owner: string, repo: string) =>
  `${installation(teamId, id)}/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`

export const workspaceGithub = {
  // Transport adaptation of electron/atlas/github.ts.
  atlasListGithubInstallations: async (teamId) => {
    const data = await request<{ installations?: GithubInstallation[] } | GithubInstallation[]>(
      installations(teamId),
    )

    return Array.isArray(data) ? data : data.installations ?? []
  },
  atlasStartGithubInstall: startWorkspaceGithubInstall,
  atlasUnbindGithubInstallation: async (teamId, id) => {
    await request(installation(teamId, id), 'DELETE')
  },
  atlasListGithubRepositories: async (teamId, id) =>
    (await request<{ repositories: GithubRepository[] }>(`${installation(teamId, id)}/repositories`))
      .repositories ?? [],
  atlasListGithubPulls: async (teamId, id, owner, repo, state?: 'open' | 'closed' | 'all') => {
    const data = await request<GithubPR[] | {
      pulls?: GithubPR[]
      pullRequests?: GithubPR[]
      prs?: GithubPR[]
    }>(withQuery(`${repoPath(teamId, id, owner, repo)}/pulls`, { state: state ?? 'open' }))

    return Array.isArray(data) ? data : data.pulls ?? data.pullRequests ?? data.prs ?? []
  },
  atlasGetGithubPull: (teamId, id, owner, repo, number) =>
    request<GithubPRDetail>(`${repoPath(teamId, id, owner, repo)}/pulls/${number}`),
  atlasListGithubActionRuns: (teamId, id, owner, repo, page?: number) =>
    request<{ runs: GithubWorkflowRun[]; totalCount: number }>(
      withQuery(`${repoPath(teamId, id, owner, repo)}/actions/runs`, { page: page ?? 1 }),
    ),
} satisfies Pick<
  Window['api'],
  | 'atlasListGithubInstallations'
  | 'atlasStartGithubInstall'
  | 'atlasUnbindGithubInstallation'
  | 'atlasListGithubRepositories'
  | 'atlasListGithubPulls'
  | 'atlasGetGithubPull'
  | 'atlasListGithubActionRuns'
>
