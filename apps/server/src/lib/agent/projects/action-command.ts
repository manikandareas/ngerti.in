import { hostCommand } from './native-command'
import { createHash } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { quoteProjectArgument as quote } from './host'
import { operationStatus, runBackgroundProjectOperation } from './operations'
import { acquireCheckoutLease } from './checkout-leases'
import type { ProjectAction } from './contracts'
import type { ProjectComputer, ProjectScope } from './host'

export const actionOperationId = (identity: string, action: ProjectAction, attempt = 0) =>
  createHash('sha256')
    .update(JSON.stringify([identity, action.id, action.command, attempt]))
    .digest('hex')

export const shellCommand = (path: string, command: string) =>
  hostCommand(
    path,
    'cd -- ' + quote(path) + ' || exit 1; sh -c ' + quote(command) + ' 2>&1',
    'action',
    { command },
  )

export async function runSetupActions(
  scope: ProjectScope,
  computer: ProjectComputer,
  path: string,
  projectId: string,
  workspaceId: string,
  actions: (ProjectAction & { attempt: number })[],
  progress: (state: {
    completed: number
    total: number
    current?: string
    operationId?: string
  }) => Promise<void>,
  options: {
    assertContinue?: () => Promise<void>
    yieldIfPending?: boolean
    startAt?: number
  } = {},
) {
  for (let index = options.startAt ?? 0; index < actions.length; index++) {
    const action = actions[index]!
    const operationId = actionOperationId(workspaceId, action, action.attempt)

    await progress({ completed: index, total: actions.length, current: action.name, operationId })
    // A setup belongs to the checkout before a native Task has attached. Use
    // its stable workspace identity for a recoverable, overlapping mutation lease.
    const lease = await acquireCheckoutLease(
      scope,
      {
        path,
        repositoryRoot: null,
        computer,
        projectId,
        workspaceId,
        sessionId: workspaceId,
        runtimeId: '',
      },
      'mutation',
      operationId,
    )

    try {
      await lease.assertHeld()
      const result = await runBackgroundProjectOperation(
        scope,
        computer,
        operationId,
        'project_setup',
        JSON.stringify([path, action.command]),
        shellCommand(path, action.command),
        { waitMs: options.yieldIfPending ? 900 : 75_000, assertContinue: options.assertContinue },
      )

      if (!result)
        throw new AppError(409, 'project_preparation_pending', 'Workspace setup is still running.')
    } finally {
      const status = await operationStatus(scope, operationId).catch((error: unknown) =>
        error instanceof AppError && error.code === 'project_operation_missing' ? null : undefined,
      )

      if (
        (status === null && !lease.recovered) ||
        status?.status === 'succeeded' ||
        status?.status === 'failed'
      )
        await lease.release()
      else await lease.unknown()
    }
  }
  await progress({ completed: actions.length, total: actions.length })
}
