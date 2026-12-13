import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { actionOperationId, shellCommand } from './action-command'
import { runCheckoutMutation } from './checkout-mutation'
import { assertNoProjectTerminals } from './terminal-activity'
import { requireTaskCheckout, assertExpectedWorkspace } from './task-binding'
import { assertProjectActionTrust } from './project-config'
import { requireProject } from './store'
import { repositoryPath, expectedWorkspaceInput } from './contracts'
import { selectCheckoutRepository } from './repositories'
import type { ProjectAction } from './contracts'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'

export const runProjectActionInput = z
  .object({
    expectedProjectRevision: z.number().int().positive().optional(),
    actionId: z.string().min(1).max(320),
    operationId: z.string().uuid(),
    repository: repositoryPath.optional(),
    expectedWorkspace: expectedWorkspaceInput.optional(),
  })
  .strict()

export async function runSettleActions(
  scope: ProjectScope,
  checkout: TaskCheckout,
  settlementId: string,
  actions: ProjectAction[],
) {
  for (const action of actions) {
    await runCheckoutMutation(
      scope,
      checkout,
      actionOperationId(settlementId, action),
      'project_settle',
      JSON.stringify([checkout.path, action.command]),
      shellCommand(checkout.path, action.command),
      async () => {
        await assertProjectActionTrust(scope, checkout.projectId!, [action])
        await assertNoProjectTerminals(checkout)
      },
    )
  }
}

export async function runProjectAction(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof runProjectActionInput>,
) {
  const { checkout: workspace } = await requireTaskCheckout(scope, sessionId)

  assertExpectedWorkspace(workspace, input.expectedWorkspace)
  const checkout = input.repository
    ? selectCheckoutRepository(workspace, input.repository)
    : workspace

  if (!checkout.projectId)
    throw new AppError(404, 'project_action_missing', 'This task has no project actions.')
  const project = await requireProject(scope, checkout.projectId)

  if (
    input.expectedProjectRevision !== undefined &&
    input.expectedProjectRevision !== project.revision
  )
    throw new AppError(
      409,
      'project_config_changed',
      'Project settings changed. Check the updated command first.',
    )
  const action = project.settings.actions?.find((action) => action.id === input.actionId)

  if (!action) throw new AppError(404, 'project_action_missing', 'Project action not found.')
  try {
    const result = await runCheckoutMutation(
      scope,
      checkout,
      input.operationId,
      'project_action',
      JSON.stringify([checkout.path, action.id, action.command]),
      shellCommand(checkout.path, action.command),
      async () => {
        await assertProjectActionTrust(scope, checkout.projectId!, [action])
        const current = (await requireTaskCheckout(scope, sessionId)).checkout

        assertExpectedWorkspace(current, input.expectedWorkspace ?? workspace)
        assertExpectedWorkspace(
          input.repository ? selectCheckoutRepository(current, input.repository) : current,
          checkout,
        )
      },
    )

    return {
      status: 'succeeded' as const,
      exitCode: 0,
      output: result.output.slice(0, 16_000),
      truncated: result.output.length > 16_000,
    }
  } catch (error) {
    if (error instanceof AppError && error.code === 'project_operation_failed') {
      const details = error.details as { exitCode?: number; output?: string } | undefined

      return {
        status: 'failed' as const,
        exitCode: details?.exitCode ?? 1,
        output: details?.output ?? '',
        truncated: (details?.output?.length ?? 0) >= 16_000,
      }
    }
    throw error
  }
}
