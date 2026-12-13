import { createHash } from 'node:crypto'
import { z } from 'zod'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { githubItemInput, requireLinkedGithub } from './github-links'
import { gitCommit } from './pull-context'
import { projectGithubJson, projectGithubRequest } from './pull-provider'
import type { ProjectScope } from './host'
import { id, comments, workflow, reviewThreads, changed, readLinkedPull } from './github-inspect'

const content = z.string().trim().min(1).max(12000)

export const githubWriteInput = githubItemInput
  .extend({
    operationId: z.string().uuid(),
    head: gitCommit,
    base: z.string().min(1).max(512),
    baseCommit: gitCommit,
    action: z.discriminatedUnion('kind', [
      z.object({ kind: z.enum(['comment', 'request_changes', 'approve']), text: content }).strict(),
      z
        .object({
          kind: z.literal('reply'),
          commentId: z.string().regex(/^[1-9]\d{0,19}$/),
          text: content,
        })
        .strict(),
      z
        .object({ kind: z.literal('retry'), runId: id, attempt: z.number().int().positive() })
        .strict(),
      z.object({ kind: z.enum(['update', 'merge', 'close']) }).strict(),
    ]),
  })
  .strict()
type Write = z.infer<typeof githubWriteInput>
type Receipt = ProjectScope & {
  _id: string
  sessionId: string
  fingerprint: string
  status: 'unknown' | 'confirmed' | 'refused'
  createdAt: Date
}
const receipts = () => db().collection<Receipt>('agent_project_github_actions')
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const uncertain = () =>
  new AppError(
    409,
    'project_github_unknown',
    'GitHub has not confirmed this action. Check the item on GitHub before making another change.',
  )

export async function publishGithub(scope: ProjectScope, sessionId: string, input: Write) {
  const _id = digest([scope.teamId, scope.ownerId, sessionId, input.operationId])
  const fingerprint = digest(input)
  const { action, head } = input
  const source = await requireLinkedGithub(scope, sessionId, {
    repository: input.repository,
    resourceId: input.resourceId,
  })
  const { resource, capabilities, number, remote, token } = source
  const prior = await receipts().findOne({ _id, ...scope, sessionId })

  if (prior) {
    if (prior.fingerprint !== fingerprint) throw changed()
    if (prior.status === 'confirmed') return { ok: true }
    if (prior.status === 'refused')
      throw new AppError(
        409,
        'project_github_refused',
        'GitHub rejected this action. Refresh before trying again.',
      )
    throw uncertain()
  }
  if (resource.kind === 'issue') throw changed()
  const permission =
    action.kind === 'retry'
      ? capabilities.retry
      : action.kind === 'merge'
        ? capabilities.merge
        : action.kind === 'update'
          ? capabilities.update
          : capabilities.review

  if (!permission)
    throw new AppError(
      403,
      'project_github_permission',
      'The selected installation does not have permission for this action.',
    )
  const pull = '/repos/' + remote + '/pulls/' + String(number)
  let endpoint = pull,
    method = 'POST',
    body: Record<string, unknown> = {}

  switch (action.kind) {
    case 'comment':
    case 'approve':
    case 'request_changes':
      endpoint += '/reviews'
      body = { commit_id: head, event: action.kind.toUpperCase(), body: action.text }
      break
    case 'reply': {
      const threads = await reviewThreads(token, remote, number, head)

      if (
        !threads?.threads.some(
          (item) =>
            !item.isResolved && !item.isOutdated && item.comments[0]?.id === action.commentId,
        )
      )
        throw changed()
      endpoint += '/comments/' + action.commentId + '/replies'
      body = { body: action.text }
      break
    }
    case 'retry': {
      const run = '/repos/' + remote + '/actions/runs/' + String(action.runId)
      const actual = await projectGithubJson(token, run, workflow)

      if (
        !actual ||
        actual.head_sha !== head ||
        actual.id !== action.runId ||
        actual.run_attempt !== action.attempt ||
        actual.conclusion !== 'failure'
      )
        throw changed()
      endpoint = run + '/rerun-failed-jobs'
      break
    }
    case 'close':
      method = 'PATCH'
      body = { state: 'closed' }
      break
    case 'update':
      endpoint += '/update-branch'
      method = 'PUT'
      body = { expected_head_sha: head }
      break
    case 'merge':
      endpoint += '/merge'
      method = 'PUT'
      body = { sha: head }
      break
  }
  const actual = await readLinkedPull(source)

  if (
    actual.head.sha !== head ||
    actual.base.ref !== input.base ||
    actual.base.sha !== input.baseCommit ||
    actual.state !== 'open' ||
    actual.merged ||
    actual.merged_at ||
    (actual.draft && action.kind === 'merge')
  )
    throw changed()
  const fresh = await requireLinkedGithub(scope, sessionId, {
    repository: input.repository,
    resourceId: input.resourceId,
  })

  if (
    fresh.resource.key !== resource.key ||
    fresh.checkout.path !== source.checkout.path ||
    fresh.checkout.workspaceId !== source.checkout.workspaceId ||
    JSON.stringify(fresh.capabilities) !== JSON.stringify(capabilities)
  )
    throw changed()
  // Claim before the only remote write. Never retransmit after a lost acknowledgement.
  try {
    await receipts().insertOne({
      _id,
      ...scope,
      sessionId,
      fingerprint,
      status: 'unknown',
      createdAt: new Date(),
    })
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw uncertain()
    throw error
  }
  let response: Response

  try {
    response = await projectGithubRequest(fresh.token, endpoint, {
      method,
      body: JSON.stringify(body),
    })
  } catch {
    throw uncertain()
  }
  if (!response.ok) {
    if (response.status >= 500 || response.status === 408) throw uncertain()
    await receipts().updateOne({ _id }, { $set: { status: 'refused' } })
    throw new AppError(
      409,
      'project_github_refused',
      'GitHub rejected the action. Refresh the revision and check your permissions.',
    )
  }
  if (
    action.kind === 'merge' &&
    !z.object({ merged: z.literal(true) }).safeParse(await response.json().catch(() => null))
      .success
  )
    throw uncertain()
  await receipts().updateOne({ _id }, { $set: { status: 'confirmed' } })

  return { ok: true }
}

export { inspectGithub } from './github-inspect'
