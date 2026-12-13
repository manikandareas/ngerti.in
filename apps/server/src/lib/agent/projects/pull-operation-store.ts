import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import type { PullCreate, PullTarget } from './pull-provider'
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
export type PullOperation = ProjectScope & {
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
export const operations = () => db().collection<PullOperation>('agent_project_pull_operations')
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
