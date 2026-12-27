import { windowsRoot } from './project-path'
import { AppError } from '@/lib/errors'
import { agentConversations, escapeRegExp } from '../db/shared'
import { activeRunForSession } from '../run-admission'
import { acquireCheckoutLease } from './checkout-leases'
import { runtimeMatchesProjectComputer } from './computer'
import { operationStatus, runBackgroundProjectOperation, runProjectOperation } from './operations'
import { requireProjectWorkspace } from './workspace-store'
import { assertNativeTaskIdle } from './task-idle'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'

/** A checkout can have several Tasks, including legacy folder Tasks. Their
 * native background work cannot be inferred from the absence of a backend run. */
export async function assertSharedCheckoutIdle(checkout: TaskCheckout, exclusive = false) {
  const root = checkout.repositoryRoot ?? checkout.path
  const windows = windowsRoot(root)
  const anchor = windows ? root.slice(0, 3) : '/'
  const ancestors = [anchor]

  for (const part of root.slice(anchor.length).split('/').filter(Boolean)) {
    const parent = ancestors.at(-1)!
    ancestors.push(parent + (parent.endsWith('/') ? '' : '/') + part)
  }
  const tasks = await agentConversations()
    .find({
      'workspace.path': {
        $in: [
          new RegExp(
            '^' + escapeRegExp(root) + (root.endsWith('/') ? '' : '(?:/|$)'),
            windows ? 'i' : '',
          ),
          ...ancestors.map((path) =>
            windows ? new RegExp('^' + escapeRegExp(path) + '$', 'i') : path,
          ),
        ],
      },
      $or: [
        {
          'workspace.computer.ownerId': checkout.computer.ownerId,
          'workspace.computer.deviceId': checkout.computer.deviceId,
        },
        { 'workspace.computer': { $exists: false } },
      ],
    })
    .toArray()
  const matching = tasks.filter(
    (task) =>
      task.workspace?.computer || runtimeMatchesProjectComputer(task.runtimeId, checkout.computer),
  )

  if (exclusive && matching.some((task) => task.sessionId !== checkout.sessionId))
    throw new AppError(
      409,
      'project_checkout_shared',
      'Other tasks reference this checkout. Use a separate managed worktree.',
    )
  await Promise.all(
    matching.map(async (task) => {
      if (await activeRunForSession(task.userId, task.sessionId))
        throw new AppError(
          409,
          'project_checkout_busy',
          'A task is still working in this checkout.',
        )
      await assertNativeTaskIdle(task)
    }),
  )
}

export async function runCheckoutMutation(
  scope: ProjectScope,
  checkout: TaskCheckout,
  operationId: string,
  kind: string,
  fingerprint: string,
  command: string,
  preflight?: () => Promise<void>,
  background?: 'file_import',
) {
  const lease = await acquireCheckoutLease(scope, checkout, 'mutation', operationId)
  let dispatched = false
  let confirmed = false
  let priorUnknown = lease.recovered

  try {
    const prior = await operationStatus(scope, operationId).catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'project_operation_missing') return null
      throw error
    })

    priorUnknown ||= prior?.status === 'unknown'
    if (!prior || prior.status === 'pending') {
      if (
        checkout.projectId &&
        checkout.workspaceId &&
        (await requireProjectWorkspace(scope, checkout.projectId, checkout.workspaceId)).retention
      )
        throw new AppError(
          409,
          'project_workspace_retained',
          'Recreate the retained workspace before continuing.',
        )
      await assertSharedCheckoutIdle(checkout)
      await preflight?.()
    }
    await lease.assertHeld()
    dispatched = true
    const result = background
      ? await runBackgroundProjectOperation(
          scope,
          checkout.computer,
          operationId,
          background,
          fingerprint,
          command,
        )
      : await runProjectOperation(scope, checkout.computer, operationId, kind, fingerprint, command)

    if (!result)
      throw new AppError(409, 'project_attachment_pending', 'Attachment transfer is still running.')
    confirmed = true

    return result
  } catch (error) {
    if (
      error instanceof AppError &&
      ['project_operation_failed', 'project_operation_cancelled'].includes(error.code)
    )
      confirmed = true
    if (error instanceof AppError && error.code === 'project_operation_conflict' && !priorUnknown)
      confirmed = true
    throw error
  } finally {
    if (confirmed || (!dispatched && !priorUnknown)) await lease.release()
    else await lease.unknown()
  }
}
