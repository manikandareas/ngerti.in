import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { githubRepository, gitCommit, pullBranch } from './pull-context'
import type { PullCheckout } from './pull-context'

import type { PullSelection, PullTarget, PullCreate } from './pull-inputs'
import { projectGithubJson, projectGithubRequest } from './github-request'

const identity = z.object({ id: z.number().int().positive(), full_name: githubRepository })
const repositoryInfo = identity.extend({
  default_branch: pullBranch,
  archived: z.boolean().optional(),
  disabled: z.boolean().optional(),
  source: identity.optional(),
})
const branchInfo = z.object({ name: pullBranch, commit: z.object({ sha: gitCommit }) })
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export async function resolvePullTarget(local: PullCheckout, input: PullSelection, token: string) {
  if (!local.head || !local.commit)
    throw new AppError(
      409,
      'project_pr_branch_required',
      'Choose a committed branch before working with pull requests.',
    )
  const headName = local.remotes.find((row) => row.name === input.headRemote)?.push
  const baseName = local.remotes.find((row) => row.name === input.baseRemote)?.fetch

  if (!headName || !baseName)
    throw new AppError(
      409,
      'project_pr_remote_required',
      'Choose an unambiguous GitHub push remote and base remote from this checkout.',
    )
  const head = await projectGithubJson(token, `/repos/${headName}`, repositoryInfo)
  const base = sameName(headName, baseName)
    ? head
    : await projectGithubJson(token, `/repos/${baseName}`, repositoryInfo)

  if (!head || !base || !sameName(head.full_name, headName) || !sameName(base.full_name, baseName))
    throw new AppError(
      409,
      'project_pr_remote_changed',
      'The remote repository identity changed. Check the Git remote.',
    )
  if ((head.source?.id ?? head.id) !== (base.source?.id ?? base.id))
    throw new AppError(
      409,
      'project_pr_unrelated_repositories',
      'Choose repositories in the same GitHub repository network.',
    )
  const target: PullTarget = {
    head: local.head,
    commit: local.commit,
    headRepository: head.full_name,
    headRepositoryId: head.id,
    baseRepository: base.full_name,
    baseRepositoryId: base.id,
  }
  const remoteBranch = await readBranch(token, target.headRepository, target.head)

  return {
    target,
    defaultBranch: base.default_branch,
    remoteHead: remoteBranch?.commit.sha ?? null,
    pushed: remoteBranch?.commit.sha === target.commit,
    baseWritable: !base.archived && !base.disabled,
    dirty: local.dirty,
  }
}
export async function readBranch(token: string, repository: string, branch: string) {
  const result = await projectGithubJson(
    token,
    `/repos/${repository}/branches/${encodeURIComponent(branch)}`,
    branchInfo,
    true,
  )

  if (result && result.name !== branch)
    throw new AppError(409, 'project_pr_remote_changed', 'The remote branch changed.')

  return result
}
export function assertExpectedTarget(actual: PullTarget, expected: PullTarget) {
  if (
    actual.head !== expected.head ||
    actual.commit !== expected.commit ||
    actual.headRepositoryId !== expected.headRepositoryId ||
    actual.baseRepositoryId !== expected.baseRepositoryId ||
    !sameName(actual.headRepository, expected.headRepository) ||
    !sameName(actual.baseRepository, expected.baseRepository)
  )
    throw new AppError(
      409,
      'project_pr_target_changed',
      'The checkout or remote changed. Refresh the pull request details.',
    )
}
export const pullSchema = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  state: z.enum(['open', 'closed']),
  draft: z.boolean().optional(),
  updated_at: z.string().optional(),
  body: z.string().nullable().optional(),
  created_at: z.string(),
  merged_at: z.string().nullable().optional(),
  merged: z.boolean().optional(),
  mergeable_state: z.string().nullable().optional(),
  head: z.object({ ref: pullBranch, sha: gitCommit, repo: identity.nullable() }),
  base: z.object({ ref: pullBranch, repo: identity, sha: gitCommit.optional() }),
})
export type GithubPull = z.infer<typeof pullSchema>
export const isMerged = (pull: GithubPull) => Boolean(pull.merged || pull.merged_at)
export function pullMatches(pull: GithubPull, target: PullTarget, base?: string) {
  return (
    pull.head.repo?.id === target.headRepositoryId &&
    pull.base.repo.id === target.baseRepositoryId &&
    pull.head.ref === target.head &&
    (!base || pull.base.ref === base)
  )
}
export function pullView(pull: GithubPull, target: PullTarget) {
  return {
    number: pull.number,
    title: pull.title.slice(0, 300),
    state: isMerged(pull) ? 'merged' : pull.state,
    draft: !!pull.draft,
    base: pull.base.ref,
    headCommit: pull.head.sha,
    url: `https://github.com/${target.baseRepository}/pull/${pull.number}`,
    createdAt: pull.created_at,
  }
}
export async function readPulls(
  token: string,
  target: PullTarget,
  base?: string,
  state: 'all' | 'open' = 'all',
) {
  const pulls: GithubPull[] = []
  let truncated = false

  for (let page = 1; page <= 5; page++) {
    const query = new URLSearchParams({
      head: `${target.headRepository.split('/')[0]}:${target.head}`,
      state,
      sort: 'created',
      direction: 'desc',
      per_page: '100',
      page: String(page),
      ...(base ? { base } : {}),
    })
    const batch = await projectGithubJson(
      token,
      `/repos/${target.baseRepository}/pulls?${query}`,
      z.array(pullSchema),
    )

    if (!batch) break
    pulls.push(...batch.filter((pull) => pullMatches(pull, target, base)))
    if (batch.length < 100) break
    truncated = page === 5
  }

  return { pulls, truncated }
}
export async function readExactPull(
  token: string,
  target: PullTarget,
  number: number,
  base?: string,
) {
  const pull = await projectGithubJson(
    token,
    `/repos/${target.baseRepository}/pulls/${number}`,
    pullSchema,
  )

  if (!pull || !pullMatches(pull, target, base))
    throw new AppError(
      409,
      'project_pr_target_changed',
      'This pull request does not belong to the selected repository and branch.',
    )

  return pull
}
/** One explicit provider write. The caller persists the dispatch claim first. */
export async function submitPull(
  token: string,
  target: PullTarget,
  input: Pick<PullCreate, 'base' | 'title' | 'body' | 'draft'>,
) {
  const cross = target.headRepositoryId !== target.baseRepositoryId
  const response = await projectGithubRequest(token, `/repos/${target.baseRepository}/pulls`, {
    method: 'POST',
    body: JSON.stringify({
      title: input.title,
      body: input.body,
      base: input.base,
      head: cross ? `${target.headRepository.split('/')[0]}:${target.head}` : target.head,
      ...(cross
        ? { head_repo: target.headRepository.split('/')[1], maintainer_can_modify: false }
        : {}),
      draft: input.draft,
    }),
  })

  if (response.status !== 201) return { status: response.status, pull: null }
  const pull = pullSchema.parse(await response.json())

  if (!pullMatches(pull, target, input.base))
    throw new Error('Provider returned an unexpected pull request')

  return { status: 201, pull }
}

export {
  pullSelectionInput,
  pullExpected,
  pullCreateInput,
  pullNumberInput,
  pullSettleInput,
} from './pull-inputs'
export type { PullTarget, PullSelection, PullCreate, PullNumber } from './pull-inputs'
export { pullToken, projectGithubRequest, projectGithubJson, optionalJson } from './github-request'
export { pullReviewDetails } from './pull-review-details'
