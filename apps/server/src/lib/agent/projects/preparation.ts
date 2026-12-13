import { createHash, randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { agentConversations } from '../db/shared'
import { cancelBackgroundProjectOperation } from './operations'
import { releaseConfirmedMutationLease } from './checkout-leases'
import type { ProjectScope } from './host'

type Preparation = ProjectScope & {
  _id: string
  sessionId: string
  streamId: string
  state: 'preparing' | 'ready' | 'failed' | 'cancelled'
  cancelRequestedAt?: Date
  createdAt: Date
  updatedAt: Date
}
const rows = () => db().collection<Preparation>('agent_project_preparations')
const key = (ownerId: string, streamId: string) =>
  createHash('sha256')
    .update(JSON.stringify([ownerId, streamId]))
    .digest('hex')
const cancelled = () =>
  new AppError(
    409,
    'project_preparation_cancelled',
    'Workspace preparation was stopped. The prompt is saved for retry.',
  )

export async function projectPreparationIsPending(
  scope: ProjectScope,
  sessionId: string,
  streamId: string,
) {
  const row = await rows().findOne({
    _id: key(scope.ownerId, streamId),
    ...scope,
    sessionId,
    state: 'preparing',
    cancelRequestedAt: { $exists: false },
  })

  return Boolean(
    row &&
    (await agentConversations().findOne(
      {
        sessionId,
        userId: scope.ownerId,
        teamId: scope.teamId,
        'workspacePreparation.streamId': streamId,
        'workspace.state': { $ne: 'ready' },
      },
      { projection: { _id: 1 } },
    )),
  )
}

export async function beginProjectPreparation(
  scope: ProjectScope,
  sessionId: string,
  streamId: string,
) {
  if (streamId.length > 200)
    throw new AppError(400, 'invalid_request', 'Invalid preparation stream.')
  const filter = { _id: key(scope.ownerId, streamId), ...scope }
  const now = new Date()
  const row = await rows().findOneAndUpdate(
    filter,
    {
      $setOnInsert: {
        ...filter,
        sessionId,
        streamId,
        state: 'preparing',
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true, returnDocument: 'after' },
  )

  if (!row || row.sessionId !== sessionId)
    throw new AppError(
      409,
      'project_preparation_conflict',
      'The preparation stream already belongs to another task.',
    )
  if (row.cancelRequestedAt || row.state === 'cancelled') throw cancelled()
  const taskFilter = { sessionId, teamId: scope.teamId, userId: scope.ownerId }
  const token = randomUUID()
  const claimed = await agentConversations().updateOne(
    {
      ...taskFilter,
      'workspace.state': { $ne: 'ready' },
      'runtimeOperation.expiresAt': { $not: { $gt: now } },
      $or: [
        { workspacePreparation: { $exists: false } },
        { 'workspacePreparation.expiresAt': { $lte: now } },
      ],
    },
    {
      $set: { workspacePreparation: { streamId, token, expiresAt: new Date(Date.now() + 90_000) } },
    },
  )

  if (!claimed.modifiedCount) {
    const current = await agentConversations().findOne(taskFilter, {
      projection: { workspacePreparation: 1 },
    })

    if (current?.workspacePreparation?.streamId === streamId)
      throw new AppError(409, 'project_preparation_pending', 'The workspace is still preparing.')
    throw new AppError(
      409,
      'project_preparation_conflict',
      'The task is already preparing or its workspace changed. Refresh and retry.',
    )
  }
  const owned = { ...taskFilter, 'workspacePreparation.token': token }

  if (row.state === 'failed')
    await rows().updateOne(
      { ...filter, state: 'failed', cancelRequestedAt: { $exists: false } },
      { $set: { state: 'preparing', updatedAt: new Date() } },
    )
  const assertContinue = async () => {
    const latest = await rows().findOne(filter)

    if (!latest || latest.cancelRequestedAt || latest.state === 'cancelled') throw cancelled()
    const renewed = await agentConversations().updateOne(
      { ...owned, 'workspacePreparation.expiresAt': { $gt: new Date() } },
      { $set: { 'workspacePreparation.expiresAt': new Date(Date.now() + 90_000) } },
    )

    if (!renewed.matchedCount)
      throw new AppError(
        409,
        'project_preparation_conflict',
        'The preparation ownership changed. Retry after reconciliation.',
      )
  }

  return {
    assertContinue,
    async pending() {
      await assertContinue()
      // Retain the stream identity between polls, but release its short admission claim.
      await agentConversations().updateOne(owned, {
        $set: { 'workspacePreparation.expiresAt': new Date(0) },
      })
    },
    async ready() {
      await assertContinue()
      const result = await rows().updateOne(
        { ...filter, state: 'preparing', cancelRequestedAt: { $exists: false } },
        { $set: { state: 'ready', updatedAt: new Date() } },
      )

      if (!result.modifiedCount) {
        await assertContinue()
        const latest = await rows().findOne(filter)

        if (latest?.state !== 'ready')
          throw new AppError(409, 'project_preparation_conflict', 'Retry workspace preparation.')
      }
      await agentConversations().updateOne(owned, { $unset: { workspacePreparation: '' } })
    },
    async failed(error: unknown) {
      const latest = await rows().findOne(filter)
      const stopped =
        Boolean(latest?.cancelRequestedAt) ||
        (error instanceof AppError && error.code === 'project_preparation_cancelled')

      await rows().updateOne(
        { ...filter, state: 'preparing' },
        {
          $set: { state: stopped ? 'cancelled' : 'failed', updatedAt: new Date() },
        },
      )
      if (stopped) {
        const task = await agentConversations().findOne(owned, { projection: { workspace: 1 } })

        if (task?.workspace)
          await agentConversations().updateOne(owned, {
            $set: { workspace: { ...task.workspace, state: 'cancelled' } },
            $unset: { workspacePreparation: '' },
          })
        throw cancelled()
      }
      await agentConversations().updateOne(owned, { $unset: { workspacePreparation: '' } })
      throw error
    },
  }
}

export async function requestProjectPreparationCancellation(ownerId: string, streamId: string) {
  const result = await rows().findOneAndUpdate(
    { _id: key(ownerId, streamId), ownerId, state: 'preparing' },
    { $set: { cancelRequestedAt: new Date(), updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!result) return false
  const scope = { ownerId, teamId: result.teamId }
  const filter = {
    sessionId: result.sessionId,
    userId: ownerId,
    teamId: result.teamId,
    'workspacePreparation.streamId': streamId,
  }
  const stopToken = randomUUID()
  const idle = await agentConversations().findOneAndUpdate(
    {
      ...filter,
      'workspacePreparation.expiresAt': { $lte: new Date() },
      'workspace.state': { $ne: 'ready' },
    },
    {
      $set: {
        'workspacePreparation.token': stopToken,
        'workspacePreparation.expiresAt': new Date(Date.now() + 90_000),
      },
    },
    { returnDocument: 'after', projection: { workspace: 1, workspacePreparation: 1 } },
  )
  const task =
    idle ??
    (await agentConversations().findOne(filter, {
      projection: { workspace: 1, workspacePreparation: 1 },
    }))

  if (task?.workspace?.projectId && task.workspace.workspaceId) {
    const { projectWorkspaces } = await import('./workspaces')
    const workspaceFilter = {
      _id: task.workspace.workspaceId,
      ...scope,
      projectId: task.workspace.projectId,
    }
    const workspace = await projectWorkspaces().findOne(workspaceFilter)
    const operationId = workspace?.setupProgress?.operationId

    if (operationId) {
      const stopped = await cancelBackgroundProjectOperation(scope, operationId).catch(() => null)

      if (stopped?.status === 'failed' || stopped?.status === 'succeeded')
        await releaseConfirmedMutationLease(scope, operationId)
    }
    // When no polling request owns admission, finish the Task's stop intent here.
    const expired = await agentConversations().updateOne(
      {
        ...filter,
        'workspacePreparation.token': stopToken,
        'workspace.state': { $ne: 'ready' },
      },
      {
        $set: { 'workspace.state': 'cancelled' },
        $unset: { workspacePreparation: '' },
      },
    )

    if (expired.modifiedCount) {
      await projectWorkspaces().updateOne(
        { ...workspaceFilter, state: { $ne: 'ready' } },
        { $set: { state: 'failed', updatedAt: new Date() } },
      )
      await rows().updateOne(
        { _id: result._id, state: 'preparing' },
        { $set: { state: 'cancelled', updatedAt: new Date() } },
      )
    }
  }

  return true
}

export async function cancelTaskProjectPreparation(scope: ProjectScope, sessionId: string) {
  const task = await agentConversations().findOne(
    { sessionId, userId: scope.ownerId, teamId: scope.teamId },
    { projection: { workspacePreparation: 1 } },
  )

  if (!task?.workspacePreparation)
    throw new AppError(
      409,
      'project_preparation_missing',
      'This task has no pending workspace preparation.',
    )

  return {
    requested: await requestProjectPreparationCancellation(
      scope.ownerId,
      task.workspacePreparation.streamId,
    ),
  }
}
