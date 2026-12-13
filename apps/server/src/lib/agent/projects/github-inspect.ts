import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { githubItemInput, requireLinkedGithub } from './github-links'
import { gitCommit } from './pull-context'
import {
  optionalJson,
  projectGithubJson,
  projectGithubRequest,
  pullSchema,
  pullReviewDetails,
} from './pull-provider'
import type { ProjectScope } from './host'

export const id = z.number().int().positive().safe()
const user = z.object({ login: z.string() }).nullable()
const commentSchema = z.object({ id, user, body: z.string().nullable(), created_at: z.string() })

export const comments = z.array(commentSchema)
const files = z.array(
  z.object({
    filename: z.string(),
    status: z.string(),
    additions: z.number(),
    deletions: z.number(),
    patch: z.string().optional(),
  }),
)

export const workflow = z.object({
  id,
  name: z.string().nullable(),
  head_sha: gitCommit,
  conclusion: z.string().nullable(),
  status: z.string(),
  run_attempt: z.number().int().positive(),
})
const thread = z.object({
  isResolved: z.boolean(),
  isOutdated: z.boolean(),
  path: z.string(),
  line: z.number().nullable(),
  comments: z.object({
    nodes: z.array(
      z.object({
        fullDatabaseId: z.union([id, z.string().regex(/^\d+$/)]),
        body: z.string(),
        author: user,
      }),
    ),
  }),
})

export async function reviewThreads(
  token: string,
  repository: string,
  number: number,
  head: string,
) {
  const [owner, name] = repository.split('/')
  const query = `query($owner:String!,$name:String!,$number:Int!){
  repository(owner:$owner,name:$name){pullRequest(number:$number){headRefOid reviewThreads(first:50){
   pageInfo{hasNextPage} nodes{isResolved isOutdated path line comments(first:10){nodes{fullDatabaseId body author{login}}}}
  }}}
 }`

  try {
    const response = await projectGithubRequest(token, '/graphql', {
      method: 'POST',
      body: JSON.stringify({ query, variables: { owner, name, number } }),
    })

    if (!response.ok) return null
    const data = z
      .object({
        data: z.object({
          repository: z.object({
            pullRequest: z.object({
              headRefOid: gitCommit,
              reviewThreads: z.object({
                nodes: z.array(thread),
                pageInfo: z.object({ hasNextPage: z.boolean() }),
              }),
            }),
          }),
        }),
      })
      .parse(await response.json())
    const pr = data.data.repository.pullRequest

    if (pr.headRefOid !== head) return null

    return {
      truncated: pr.reviewThreads.pageInfo.hasNextPage,
      threads: pr.reviewThreads.nodes.map((item) => ({
        ...item,
        comments: item.comments.nodes.map((row) => ({
          id: String(row.fullDatabaseId),
          author: row.author?.login,
          body: row.body.slice(0, 3000),
        })),
      })),
    }
  } catch {
    return null
  }
}
type Item = z.infer<typeof githubItemInput>
type Source = Awaited<ReturnType<typeof requireLinkedGithub>>
export const changed = () =>
  new AppError(
    409,
    'project_pr_target_changed',
    'The linked item or its head changed. Refresh before continuing.',
  )

export async function readLinkedPull({ token, number, remote, resource }: Source) {
  const pull = await projectGithubJson(
    token,
    '/repos/' + remote + '/pulls/' + String(number),
    pullSchema,
  )

  if (
    !pull ||
    pull.number !== number ||
    String(pull.base.repo.id) + '/' + String(number) !== resource.resourceId ||
    pull.base.repo.full_name.toLowerCase() !== remote.toLowerCase()
  )
    throw changed()

  return pull
}

export async function inspectGithub(scope: ProjectScope, sessionId: string, input: Item) {
  const source = await requireLinkedGithub(scope, sessionId, input)
  const { remote, token, resource, number, capabilities } = source
  const prefix = '/repos/' + remote
  const discussion = async () =>
    (
      await optionalJson(
        token,
        prefix + '/issues/' + String(number) + '/comments?per_page=50',
        comments,
      )
    )?.map((row) => ({
      id: row.id,
      author: row.user?.login,
      text: row.body?.slice(0, 4000) ?? '',
      createdAt: row.created_at,
    })) ?? null
  const base = { url: resource.url, remote, number, capabilities }

  if (resource.kind === 'issue') {
    const issue = await projectGithubJson(
      token,
      prefix + '/issues/' + String(number),
      z.object({
        number: id,
        title: z.string(),
        body: z.string().nullable(),
        state: z.string(),
        pull_request: z.unknown().optional(),
      }),
    )
    const repo = await projectGithubJson(token, prefix, z.object({ id }))

    if (
      !issue ||
      issue.pull_request ||
      String(repo?.id) + '/' + String(number) !== resource.resourceId ||
      issue.number !== number
    )
      throw changed()

    return {
      ...base,
      kind: 'issue' as const,
      title: issue.title,
      description: issue.body?.slice(0, 16000),
      state: issue.state,
      comments: await discussion(),
    }
  }
  const pull = await readLinkedPull(source)
  const head = pull.head.sha
  const target = {
    head: pull.head.ref,
    commit: head,
    headRepository: pull.head.repo?.full_name ?? remote,
    headRepositoryId: pull.head.repo?.id ?? 0,
    baseRepository: remote,
    baseRepositoryId: pull.base.repo.id,
  }
  const [summary, paths, threads, runs, conversation] = await Promise.all([
    pullReviewDetails(token, target, pull, capabilities),
    optionalJson(token, prefix + '/pulls/' + String(number) + '/files?per_page=100', files),
    reviewThreads(token, remote, number, head),
    capabilities.actions
      ? optionalJson(
          token,
          prefix + '/actions/runs?head_sha=' + head + '&per_page=50',
          z.object({ workflow_runs: z.array(workflow) }),
        )
      : null,
    discussion(),
  ])
  // GitHub may have advanced between the file page and the checks.
  const current = await readLinkedPull(source)

  if (
    current.head.sha !== head ||
    current.base.ref !== pull.base.ref ||
    current.base.sha !== pull.base.sha
  )
    throw changed()
  let budget = 256 * 1024

  return {
    ...base,
    ...summary,
    kind: 'pull' as const,
    head,
    base: pull.base.ref,
    baseCommit: pull.base.sha,
    branch: pull.head.ref,
    draft: pull.draft,
    title: pull.title,
    description: pull.body?.slice(0, 16000),
    state: pull.merged || pull.merged_at ? 'merged' : pull.state,
    comments: conversation,
    threads,
    files:
      paths?.map((file) => {
        const patch = file.patch?.slice(0, Math.max(0, Math.min(16000, budget)))

        budget -= patch?.length ?? 0

        return { ...file, patch, partial: !file.patch || patch !== file.patch }
      }) ?? null,
    runs:
      runs?.workflow_runs
        .filter((row) => row.head_sha === head)
        .map((row) => ({
          id: row.id,
          name: row.name ?? 'Workflow',
          status: row.conclusion ?? row.status,
          attempt: row.run_attempt,
          url: 'https://github.com/' + remote + '/actions/runs/' + String(row.id),
        })) ?? null,
  }
}
