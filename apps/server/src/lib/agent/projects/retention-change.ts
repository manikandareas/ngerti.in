import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { claimAgentRunForSession } from '../run-admission'
import { acquireCheckoutLease } from './checkout-leases'
import { projectWorkspaces } from './workspace-store'
import { operationStatus, runProjectOperation } from './operations'
import { releaseCheckout } from './release-checkout'
import { windowsRoot } from './project-path'
import { retentionCommand } from './retention-command'
import type { RetainedRepository } from './retention-command'
import type { ProjectScope } from './host'

import {
  retentionInput,
  context,
  assertEligibleTask,
  eligibleForAutomaticCleanup,
  inspect,
  hash,
} from './retention-inspection'

export async function changeWorkspaceRetention(
  scope: ProjectScope,
  sessionId: string,
  request: z.infer<typeof retentionInput>,
  automatic = false,
) {
  const original = await context(scope, sessionId)

  if (request.action === 'exclude') {
    const { workspace } = original

    if (workspace._id !== request.workspaceId || workspace.retention || automatic)
      throw new AppError(
        409,
        'project_retention_conflict',
        'Refresh this worktree before changing cleanup settings.',
      )
    const changed = await projectWorkspaces().updateOne(
      {
        _id: workspace._id,
        ...scope,
        projectId: workspace.projectId,
        retention: { $exists: false },
        cleanupRevision:
          request.expectedRevision === 0 ? { $exists: false } : request.expectedRevision,
      },
      {
        $set: { cleanupExcluded: request.excluded, updatedAt: new Date() },
        $inc: { cleanupRevision: 1 },
      },
    )

    if (!changed.modifiedCount)
      throw new AppError(
        409,
        'project_retention_conflict',
        'Cleanup settings changed. Refresh this worktree.',
      )

    return { state: 'ready' as const }
  }
  const release = await claimAgentRunForSession(scope.ownerId, sessionId, true)

  if (!release)
    throw new AppError(409, 'project_retention_busy', 'Wait for the current task operation.')
  try {
    const ctx = await context(scope, sessionId)
    const prior = ctx.workspace.retention
    const reconcile = request.action === 'reconcile'
    const removing = reconcile ? prior?.state === 'removing' : request.action === 'remove'
    const inProgress = prior?.state === 'removing' || prior?.state === 'recreating'

    if (
      (reconcile && !inProgress) ||
      (!reconcile && inProgress) ||
      (request.action === 'remove' && prior) ||
      (request.action === 'recreate' && !prior)
    )
      throw new AppError(
        409,
        'project_retention_conflict',
        'Refresh the workspace retention state.',
      )
    if (original.workspace._id !== ctx.workspace._id)
      throw new AppError(409, 'project_retention_conflict', 'The workspace binding changed.')
    const operationId = reconcile ? prior!.operationId : randomUUID()
    const lease = await acquireCheckoutLease(scope, ctx.checkout, 'mutation', operationId)
    const filter = { _id: ctx.workspace._id, ...scope, projectId: ctx.workspace.projectId }
    let dispatched = false
    let confirmed = false
    let persisted = false

    try {
      let repositories: RetainedRepository[]

      if (reconcile) repositories = prior!.repositories
      else {
        await assertEligibleTask(ctx.task, ctx.checkout, removing)
        if (
          automatic &&
          (ctx.workspace.cleanupExcluded ||
            ctx.project.unregisteredAt ||
            !eligibleForAutomaticCleanup(ctx.task, ctx.project.settings.cleanupDays, new Date()))
        )
          throw new AppError(
            409,
            'project_retention_active',
            'Automatic cleanup is no longer enabled or due.',
          )
        if (removing) {
          const preview = await inspect(scope, ctx)

          if (!preview.eligible) throw new AppError(409, 'project_retention_unsafe', preview.reason)
          if (
            request.action !== 'remove' ||
            request.preview !== hash([ctx.workspace._id, preview.repositories])
          )
            throw new AppError(
              409,
              'project_retention_conflict',
              'The workspace changed. Preview cleanup again.',
            )
          repositories = preview.repositories
        } else repositories = prior!.repositories
        const latest = await context(scope, sessionId)

        if (latest.workspace._id !== ctx.workspace._id)
          throw new AppError(409, 'project_retention_conflict', 'The workspace binding changed.')
        await assertEligibleTask(latest.task, ctx.checkout, removing)
        if (
          automatic &&
          (latest.workspace.cleanupExcluded ||
            latest.project.unregisteredAt ||
            !eligibleForAutomaticCleanup(
              latest.task,
              latest.project.settings.cleanupDays,
              new Date(),
            ))
        )
          throw new AppError(
            409,
            'project_retention_active',
            'Automatic cleanup is no longer enabled or due.',
          )
        // A live adapter may still be using the archived worktree as its
        // Windows current directory. Release it before recording a removal.
        if (removing && windowsRoot(ctx.checkout.path)) {
          await lease.assertHeld()
          await releaseCheckout(latest.task, ctx.checkout.path)
        }
        await lease.assertHeld()
        const claim = await projectWorkspaces().updateOne(
          {
            ...filter,
            ...(automatic ? { cleanupExcluded: { $ne: true as const } } : {}),
            ...(prior
              ? { 'retention.operationId': prior.operationId }
              : { retention: { $exists: false } }),
          },
          {
            $set: {
              retention: { state: removing ? 'removing' : 'recreating', operationId, repositories },
              updatedAt: new Date(),
            },
          },
        )

        if (!claim.modifiedCount)
          throw new AppError(409, 'project_retention_conflict', 'The workspace retention changed.')
        persisted = true
      }
      // On recovery, the receipt can only be read; a missing operation record is
      // an interrupted pre-dispatch claim, not permission to repeat the command.
      if (reconcile) {
        const operation = await operationStatus(scope, operationId).catch((e: unknown) => {
          if (e instanceof AppError && e.code === 'project_operation_missing') return null
          throw e
        })

        if (!operation || operation.status === 'pending') {
          await projectWorkspaces().updateOne(
            { ...filter, 'retention.operationId': operationId },
            { $set: { 'retention.state': 'partial' } },
          )
          confirmed = true

          return { state: 'partial' as const }
        }
      }
      await lease.assertHeld()
      dispatched = true
      const mode = removing ? 'remove' : 'recreate'

      await runProjectOperation(
        scope,
        ctx.checkout.computer,
        operationId,
        'workspace_retention',
        JSON.stringify([ctx.input, mode, repositories]),
        retentionCommand({ ...ctx.input, mode, repos: repositories }),
      )
      const updated = await projectWorkspaces().updateOne(
        { ...filter, 'retention.operationId': operationId },
        removing
          ? { $set: { 'retention.state': 'removed', updatedAt: new Date() } }
          : { $unset: { retention: '' }, $set: { updatedAt: new Date() } },
      )

      if (!updated.modifiedCount)
        throw new AppError(
          409,
          'project_retention_conflict',
          'The workspace receipt needs reconciliation.',
        )
      confirmed = true

      return { state: removing ? ('removed' as const) : ('ready' as const) }
    } catch (error) {
      if (error instanceof AppError && error.code === 'project_operation_failed') {
        await projectWorkspaces().updateOne(
          { ...filter, 'retention.operationId': operationId },
          { $set: { 'retention.state': 'partial', updatedAt: new Date() } },
        )
        confirmed = true
      }
      throw error
    } finally {
      if (confirmed || (!dispatched && !persisted && !reconcile)) await lease.release()
      else await lease.unknown()
    }
  } finally {
    release()
  }
}
