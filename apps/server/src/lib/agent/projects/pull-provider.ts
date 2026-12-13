import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { pullHealth } from '../github-pull-health'
import { resourceCredentialAllowed } from '../session-resource-lookup'
import { githubRepository, gitCommit, pullBranch, remoteName } from './pull-context'
import { repositoryPath } from './contracts'
import type { PullCheckout } from './pull-context'
import type { AgentConversation } from '../db/shared'

const selectionFields = {
  repository: repositoryPath.optional(),
  headRemote: remoteName,
  baseRemote: remoteName,
  installationId: z.number().int().positive(),
}

export const pullSelectionInput = z.object(selectionFields).strict()
export const pullExpected = z
  .object({
    head: pullBranch,
    commit: gitCommit,
    headRepository: githubRepository,
    headRepositoryId: z.number().int().positive(),
    baseRepository: githubRepository,
    baseRepositoryId: z.number().int().positive(),
  })
  .strict()
export type PullTarget = z.infer<typeof pullExpected>
export const pullCreateInput = z
  .object({
    ...selectionFields,
    expected: pullExpected,
    operationId: z.string().uuid(),
    base: pullBranch,
    title: z.string().trim().min(1).max(256),
    body: z.string().max(32_000),
    draft: z.boolean(),
  })
  .strict()
export const pullNumberInput = z
  .object({ ...selectionFields, expected: pullExpected, number: z.number().int().positive() })
  .strict()
export const pullSettleInput = pullNumberInput.extend({ resourceId: z.string().uuid() }).strict()
export type PullSelection = z.infer<typeof pullSelectionInput>
export type PullCreate = z.infer<typeof pullCreateInput>
export type PullNumber = z.infer<typeof pullNumberInput>

export async function pullToken(task: AgentConversation, installationId: number) {
  if (
    !(await resourceCredentialAllowed(task, {
      provider: 'github',
      integrationId: String(installationId),
    }))
  )
    throw new AppError(
      403,
      'credential_not_selected',
      'Select an accessible GitHub integration for this Task first.',
    )
  try {
    return (await getInstallationToken(installationId)).token
  } catch {
    throw new AppError(
      409,
      'project_github_unavailable',
      'The selected GitHub integration is unavailable.',
    )
  }
}
function githubError(status: number) {
  return new AppError(
    status === 403 || status === 401 ? 403 : 409,
    'project_github_unavailable',
    `GitHub did not allow or complete this request (${status}). Check the selected integration.`,
  )
}
const headers = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'Content-Type': 'application/json',
})

export async function projectGithubRequest(token: string, path: string, init: RequestInit = {}) {
  return githubFetch(GITHUB_API + path, { ...init, headers: headers(token), redirect: 'error' })
}
export async function projectGithubJson<T>(
  token: string,
  path: string,
  schema: z.ZodType<T>,
  allow404 = false,
) {
  let response: Response

  try {
    response = await projectGithubRequest(token, path)
  } catch {
    throw new AppError(409, 'project_github_unavailable', 'GitHub could not be reached.')
  }
  if (allow404 && response.status === 404) return null
  if (!response.ok) throw githubError(response.status)
  try {
    return schema.parse(await response.json())
  } catch {
    throw new AppError(
      502,
      'project_github_invalid',
      'GitHub returned invalid pull request metadata.',
    )
  }
}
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

// CI/review status is observational, not a merge eligibility claim. Missing or
// truncated provider responses are labelled rather than interpreted as passing.
export async function optionalJson<T>(token: string, path: string, schema: z.ZodType<T>) {
  try {
    return await projectGithubJson(token, path, schema)
  } catch {
    return null
  }
}
const checkSchema = z.object({
  total_count: z.number().int().nonnegative(),
  check_runs: z.array(
    z.object({
      id: z.number().int().positive().safe().optional(),
      name: z.string().optional(),
      status: z.string(),
      conclusion: z.string().nullable(),
      output: z.object({ title: z.string().nullish(), summary: z.string().nullish() }).nullish(),
    }),
  ),
})
const statusSchema = z.object({
  state: z.string(),
  total_count: z.number().int().nonnegative(),
  statuses: z
    .array(
      z.object({
        id: z.number().int().positive().safe(),
        context: z.string(),
        description: z.string().nullish(),
        state: z.string(),
      }),
    )
    .optional(),
})
const reviewSchema = z.array(
  z.object({ user: z.object({ login: z.string() }).nullable(), state: z.string() }),
)

export async function pullReviewDetails(
  token: string,
  target: PullTarget,
  pull: GithubPull,
  detail?: { checks: boolean; statuses: boolean },
) {
  const prefix = `/repos/${target.baseRepository}`
  const sha = pull.head.sha
  const [checks, status, reviews] = await Promise.all([
    detail && !detail.checks
      ? null
      : optionalJson(
          token,
          `${prefix}/commits/${sha}/check-runs?filter=latest&per_page=100`,
          checkSchema,
        ),
    detail && !detail.statuses
      ? null
      : optionalJson(token, `${prefix}/commits/${sha}/status?per_page=100`, statusSchema),
    (async () => {
      const rows: z.infer<typeof reviewSchema> = []

      for (let page = 1; page <= 20; page++) {
        const result = await optionalJson(
          token,
          `${prefix}/pulls/${pull.number}/reviews?per_page=100&page=${page}`,
          reviewSchema,
        )

        if (!result) return null
        rows.push(...result)
        if (result.length < 100) return rows
      }

      return null
    })(),
  ])
  const decisions = new Map<string, string>()

  for (const review of reviews ?? [])
    if (review.user && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state))
      decisions.set(review.user.login, review.state)
  const reviewRows = reviews
    ? [...decisions]
        .filter(([, state]) => state !== 'DISMISSED')
        .map(([user, state]) => ({ user, state }))
    : null
  const observedHealth = pullHealth({
    checkConclusions: checks?.check_runs.map((run) => run.conclusion) ?? [],
    statusState: status?.total_count ? status.state : undefined,
    mergeableState: pull.mergeable_state,
    reviews: reviewRows ?? [],
  })
  const health = pull.state === 'open' ? observedHealth : null
  const complete = !!checks && !!status && checks.total_count <= checks.check_runs.length
  const failed = observedHealth === 'checks_failed'
  const pending =
    !!checks?.check_runs.some((run) => run.status !== 'completed' || run.conclusion === null) ||
    Boolean(status?.total_count && status.state === 'pending')
  const passed =
    !!checks?.check_runs.every((run) =>
      ['success', 'skipped', 'neutral'].includes(run.conclusion ?? ''),
    ) &&
    !!status &&
    (!status.total_count || status.state === 'success')
  const ci = failed
    ? 'failed'
    : pending
      ? 'pending'
      : !complete
        ? 'unavailable'
        : checks.total_count + status.total_count === 0
          ? 'none'
          : passed
            ? 'passed'
            : 'unavailable'

  // Commit statuses and check runs are independent. Render the same observations
  // used for the headline, and never follow a status publisher's arbitrary URL.
  const url = `https://github.com/${target.baseRepository}`
  const rows =
    detail && (checks || status)
      ? [
          ...(checks?.check_runs.flatMap((row) =>
            row.id && row.name
              ? [
                  {
                    id: row.id,
                    name: row.name,
                    status: row.conclusion ?? row.status,
                    summary: (row.output?.summary ?? row.output?.title)?.slice(0, 1600),
                    url: `${url}/runs/${row.id}`,
                  },
                ]
              : [],
          ) ?? []),
          ...(status?.statuses?.map((row) => ({
            id: row.id,
            name: row.context,
            status: row.state,
            summary: row.description?.slice(0, 1600),
            url: `${url}/commit/${sha}`,
          })) ?? []),
        ]
      : null

  return {
    health,
    ci,
    ...(detail
      ? {
          checks: rows,
          checksPartial: Boolean(
            rows && (!checks || !status || rows.length < checks.total_count + status.total_count),
          ),
        }
      : {}),
    checkCount: checks?.total_count ?? null,
    statusCount: status?.total_count ?? null,
    reviews: reviewRows,
  }
}
