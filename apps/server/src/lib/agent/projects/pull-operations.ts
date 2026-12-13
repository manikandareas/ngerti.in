import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { readExactPull, readPulls, submitPull } from './pull-provider'
import type { GithubPull, PullCreate, PullTarget } from './pull-provider'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'

export type PullBinding = Pick<
  TaskCheckout,
  'projectId' | 'workspaceId' | 'selectedRepository' | 'workspacePath' | 'path' | 'computer'
>
export function pullBinding(checkout: TaskCheckout): PullBinding {
  return {
    ...(checkout.projectId ? { projectId: checkout.projectId } : {}),
    ...(checkout.workspaceId ? { workspaceId: checkout.workspaceId } : {}),
    ...(checkout.selectedRepository ? { selectedRepository: checkout.selectedRepository } : {}),
    ...(checkout.workspacePath ? { workspacePath: checkout.workspacePath } : {}),
    path: checkout.path,
    computer: checkout.computer,
  }
}
export function samePullBinding(one: PullBinding, two: PullBinding) {
  return (
    (one.projectId ?? null) === (two.projectId ?? null) &&
    (one.workspaceId ?? null) === (two.workspaceId ?? null) &&
    (one.selectedRepository ?? null) === (two.selectedRepository ?? null) &&
    (one.workspacePath ?? one.path) === (two.workspacePath ?? two.path) &&
    one.path === two.path &&
    one.computer.ownerId === two.computer.ownerId &&
    one.computer.deviceId === two.computer.deviceId
  )
}
type PullOperation = ProjectScope & {
  _id: string
  operationId: string
  sessionId: string
  binding: PullBinding
  target: PullTarget
  installationId: number
  fingerprint: string
  base: string
  state: 'pending' | 'unknown' | 'confirmed' | 'failed'
  number?: number
  confirmation?: 'created' | 'existing' | 'reconciled'
  linkedResourceId?: string
  dispatchedAt?: Date
  createdAt: Date
  updatedAt: Date
}
const operations = () => db().collection<PullOperation>('agent_project_pull_operations')
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const operationKey = (scope: ProjectScope, id: string) => hash([scope.teamId, scope.ownerId, id])
// Keep the body private to the user's request; only its fingerprint is persisted.
const fingerprint = (input: PullCreate) =>
  hash([
    input.repository,
    input.headRemote,
    input.baseRemote,
    input.installationId,
    input.expected.head,
    input.expected.commit,
    input.expected.headRepository,
    input.expected.headRepositoryId,
    input.expected.baseRepository,
    input.expected.baseRepositoryId,
    input.base,
    input.title,
    input.body,
    input.draft,
  ])

export async function getPullOperation(scope: ProjectScope, sessionId: string, id: string) {
  return operations().findOne({ _id: operationKey(scope, id), ...scope, sessionId })
}
export function assertSamePullOperation(row: PullOperation, input: PullCreate) {
  if (row.fingerprint !== fingerprint(input))
    throw new AppError(
      409,
      'project_pr_operation_conflict',
      'This pull request operation already has different parameters.',
    )
}
export async function preparePullOperation(
  scope: ProjectScope,
  sessionId: string,
  binding: PullBinding,
  target: PullTarget,
  input: PullCreate,
) {
  const now = new Date()
  const filter = { _id: operationKey(scope, input.operationId), ...scope, sessionId }
  let row: PullOperation | null

  try {
    row = await operations().findOneAndUpdate(
      filter,
      {
        $setOnInsert: {
          ...filter,
          operationId: input.operationId,
          binding,
          target,
          installationId: input.installationId,
          fingerprint: fingerprint(input),
          base: input.base,
          state: 'pending',
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true, returnDocument: 'after' },
    )
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw new AppError(
        409,
        'project_pr_operation_conflict',
        'This operation ID already belongs to another Task.',
      )
    throw error
  }
  if (!row) throw new Error('Pull request operation missing')
  assertSamePullOperation(row, input)
  if (!samePullBinding(row.binding, binding))
    throw new AppError(
      409,
      'project_pr_target_changed',
      'The Task checkout changed. Refresh the pull request details.',
    )

  return row
}
const unknown = () =>
  new AppError(
    409,
    'project_pr_unknown',
    'GitHub has not confirmed the result. Check the same operation; it will not create another pull request.',
  )
const failed = () =>
  new AppError(
    409,
    'project_pr_failed',
    'GitHub did not create the pull request. Refresh and correct the request before starting a new operation.',
  )

async function confirm(
  row: PullOperation,
  pull: GithubPull,
  confirmation: NonNullable<PullOperation['confirmation']>,
) {
  const filter = {
    _id: row._id,
    ownerId: row.ownerId,
    teamId: row.teamId,
    sessionId: row.sessionId,
  }
  const changed = await operations().findOneAndUpdate(
    { ...filter, state: { $in: ['pending', 'unknown'] } },
    { $set: { state: 'confirmed', number: pull.number, confirmation, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )
  const stored = changed ?? (await operations().findOne(filter))

  if (stored?.state !== 'confirmed' || stored.number !== pull.number) throw unknown()

  return { row: stored, pull }
}
export async function reconcilePullOperation(row: PullOperation, token: string) {
  if (row.state === 'failed') throw failed()
  if (row.state === 'confirmed' && row.number) {
    return { row, pull: await readExactPull(token, row.target, row.number) }
  }
  if (row.state !== 'unknown')
    throw new AppError(
      409,
      'project_pr_not_dispatched',
      'This operation has not been sent. Confirm the original request to continue.',
    )
  // A lost response is never another POST. It may confirm a matching PR, but
  // does not attribute authorship of an externally created matching PR to us.
  try {
    const { pulls, truncated } = await readPulls(token, row.target, row.base)
    const opened = pulls.filter((pull) => pull.state === 'open')
    const recent = pulls.filter(
      (pull) =>
        row.dispatchedAt && Date.parse(pull.created_at) >= row.dispatchedAt.getTime() - 5_000,
    )
    const matches = opened.length ? opened : recent

    if (!truncated && matches.length === 1) return await confirm(row, matches[0]!, 'reconciled')
  } catch (error) {
    if (error instanceof AppError && error.code === 'credential_not_selected') throw error
  }
  throw unknown()
}
/** The durable claim precedes the only remote write. A retry of an unknown
 * effect is read-only even if the API or the backend disappeared mid-response. */
export async function dispatchPullOperation(
  row: PullOperation,
  input: PullCreate,
  token: string,
  beforeDispatch: () => Promise<string | void>,
) {
  assertSamePullOperation(row, input)
  if (row.state !== 'pending') return reconcilePullOperation(row, token)
  const lookup = await readPulls(token, row.target, row.base, 'open')

  if (lookup.truncated || lookup.pulls.length > 1)
    throw new AppError(
      409,
      'project_pr_ambiguous',
      'More than one matching pull request was returned. Review it on GitHub.',
    )
  if (lookup.pulls[0]) return confirm(row, lookup.pulls[0], 'existing')
  const freshToken = (await beforeDispatch()) ?? token
  const filter = {
    _id: row._id,
    ownerId: row.ownerId,
    teamId: row.teamId,
    sessionId: row.sessionId,
  }
  let claimed: PullOperation | null

  try {
    claimed = await operations().findOneAndUpdate(
      { ...filter, state: 'pending' },
      { $set: { state: 'unknown', dispatchedAt: new Date(), updatedAt: new Date() } },
      { returnDocument: 'after' },
    )
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      throw new AppError(
        409,
        'project_pr_reconcile_required',
        'A previous pull request for this branch and base is unconfirmed. Reconcile it before creating another.',
      )
    throw error
  }
  if (!claimed) {
    const current = await operations().findOne(filter)

    if (!current) throw unknown()

    return reconcilePullOperation(current, token)
  }
  let response: Awaited<ReturnType<typeof submitPull>>

  try {
    response = await submitPull(freshToken, row.target, input)
  } catch {
    throw unknown()
  }
  if (response.pull) return confirm(claimed, response.pull, 'created')
  // Only definite provider rejection can be terminal. A duplicate response may
  // indicate another actor created the exact PR while we were confirming it.
  if (response.status === 422) {
    try {
      const matching = await readPulls(token, row.target, row.base, 'open')

      if (!matching.truncated && matching.pulls.length === 1)
        return await confirm(claimed, matching.pulls[0]!, 'existing')
      if (matching.truncated || matching.pulls.length > 1) throw unknown()
    } catch {
      throw unknown()
    }
  }
  if ([400, 401, 403, 404, 409, 422, 429].includes(response.status)) {
    await operations().updateOne(
      { ...filter, state: 'unknown' },
      { $set: { state: 'failed', updatedAt: new Date() } },
    )
    const current = await operations().findOne(filter)

    if (current?.state === 'confirmed') return reconcilePullOperation(current, token)
    throw failed()
  }
  throw unknown()
}
export async function listPullOperations(
  scope: ProjectScope,
  sessionId: string,
  binding: PullBinding,
) {
  const rows = await operations()
    .find({
      ...scope,
      sessionId,
      state: { $in: ['unknown', 'confirmed'] },
      linkedResourceId: { $exists: false },
    })
    .sort({ updatedAt: -1 })
    .limit(20)
    .toArray()

  return rows.map((row) => ({
    historical: !samePullBinding(row.binding, binding),
    operationId: row.operationId,
    state: row.state,
    number: row.number,
    head: row.target.head,
    base: row.base,
    repository: row.target.baseRepository,
    updatedAt: row.updatedAt,
  }))
}

export async function markPullLinked(
  scope: ProjectScope,
  sessionId: string,
  operationId: string,
  resourceId: string,
) {
  await operations().updateOne(
    { _id: operationKey(scope, operationId), ...scope, sessionId, state: 'confirmed' },
    { $set: { linkedResourceId: resourceId, updatedAt: new Date() } },
  )
}
