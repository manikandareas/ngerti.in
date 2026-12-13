import { byCodeUnit } from '../sort-order'
import { beforeEach, expect, test } from 'bun:test'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { pullReviewDetails } from './pull-provider'
import type { GithubPull, PullTarget } from './pull-provider'

const repo = { id: 1, full_name: 'sample/project' }
const sha = '1'.repeat(40)
const target: PullTarget = {
  head: 'change',
  commit: sha,
  headRepository: repo.full_name,
  headRepositoryId: repo.id,
  baseRepository: repo.full_name,
  baseRepositoryId: repo.id,
}
const pull: GithubPull = {
  number: 4,
  title: 'Sample',
  created_at: '2026-01-01T00:00:00Z',
  state: 'open',
  head: { sha, ref: target.head, repo },
  base: { ref: 'main', repo },
}
const requests: string[] = []

beforeEach(() => {
  requests.length = 0
})
useGithubHttp({
  githubFetch: async (url) => {
    const { pathname } = new URL(url)
    const action = pathname.split('/').at(-1)!

    requests.push(action)
    if (action === 'reviews') return Response.json([])
    if (action === 'check-runs')
      return Response.json({
        total_count: 1,
        check_runs: [{ id: 5, name: 'Syntax', status: 'completed', conclusion: 'success' }],
      })
    if (action === 'status')
      return Response.json({
        total_count: 1,
        state: 'failure',
        statuses: [
          {
            id: 5,
            context: 'qa/rows',
            state: 'failure',
            description: 'Expected two rows',
            target_url: 'https://untrusted.example/ci',
          },
        ],
      })

    return new Response(null, { status: 404 })
  },
})

test('a failing commit status is visible alongside a passing check, from one read per source', async () => {
  const details = await pullReviewDetails('test', target, pull, { checks: true, statuses: true })

  expect(details.ci).toBe('failed')
  expect(details.checksPartial).toBe(false)
  expect(requests.toSorted(byCodeUnit)).toEqual(['check-runs', 'reviews', 'status'])
  expect(details.checks?.map((row) => [row.name, row.status])).toEqual([
    ['Syntax', 'success'],
    ['qa/rows', 'failure'],
  ])
  expect(details.checks?.[1]?.summary).toBe('Expected two rows')
  expect(details.checks?.[1]?.url).toBe('https://github.com/sample/project/commit/' + sha)
})

test('a missing status grant does not fetch restricted checks or imply success', async () => {
  const details = await pullReviewDetails('test', target, pull, { checks: true, statuses: false })

  expect(requests).not.toContain('status')
  expect(details.ci).toBe('unavailable')
  expect(details.checksPartial).toBe(true)
  expect(details.checks).toHaveLength(1)
})
