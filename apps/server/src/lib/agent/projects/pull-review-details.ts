import { z } from 'zod'
import { pullHealth } from '../github-pull-health'

import type { PullTarget } from './pull-inputs'
import type { GithubPull } from './pull-provider'
import { optionalJson } from './github-request'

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
