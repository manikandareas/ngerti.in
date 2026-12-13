import { AppError } from '@/lib/errors'
import { agentConversations } from '../db'
import { assertProjectRuntime } from './computer'
import { prepareProjectWorkspace } from './workspaces'
import { inspectProjectRoot } from './host'
import type { ExpectedWorkspace } from './contracts'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'

export type TaskCheckout = {
  path: string
  repositoryRoot: string | null
  repositories?: import('./repositories').WorkspaceRepository[]
  // A selected repository uses its own Git cwd but retains the workspace identity.
  selectedRepository?: string
  workspacePath?: string
  computer: import('./host').ProjectComputer
  projectId?: string
  workspaceId?: string
  runtimeId: string
  sessionId: string
}

/** Recheck persisted checkout identity before each native prompt or product workspace action. */
async function validateBoundWorkspace(
  scope: ProjectScope,
  task: Pick<AgentConversation, 'workspace' | 'sessionId'>,
  runtimeId: string | undefined,
): Promise<TaskCheckout | undefined> {
  const workspace = task.workspace

  if (!workspace?.computer) return
  assertProjectRuntime(workspace, runtimeId)
  if (!runtimeId || (workspace.state && workspace.state !== 'ready'))
    throw new AppError(409, 'project_workspace_not_ready', 'This task workspace is not ready.')
  const actual =
    workspace.workspaceId && workspace.projectId
      ? await prepareProjectWorkspace(scope, workspace.projectId, workspace.workspaceId).then(
          (ready) => ({
            rootPath: ready.path,
            repositoryRoot: ready.repositoryRoot ?? null,
            repositories: ready.repositories,
          }),
        )
      : await inspectProjectRoot(
          scope,
          workspace.computer.deviceId,
          workspace.path,
          workspace.computer.ownerId,
        )

  if (actual.rootPath !== workspace.path)
    throw new AppError(
      409,
      'project_workspace_changed',
      'The task checkout changed. Repair the workspace before continuing.',
    )

  return {
    path: workspace.path,
    repositoryRoot: actual.repositoryRoot,
    ...('repositories' in actual && actual.repositories
      ? { repositories: actual.repositories }
      : {}),
    computer: workspace.computer,
    projectId: workspace.projectId,
    workspaceId: workspace.workspaceId,
    runtimeId,
    sessionId: task.sessionId,
  }
}

export async function validateTaskWorkspace(
  scope: ProjectScope,
  sessionId: string,
  runtimeId: string | undefined,
) {
  const task = await agentConversations().findOne(
    {
      sessionId,
      teamId: scope.teamId,
      userId: scope.ownerId,
      'workspace.computer': { $exists: true },
    },
    {
      projection: {
        workspace: 1,
        sessionId: 1,
        projectBot: 1,
        parentSessionId: 1,
        providerConnectionId: 1,
      },
    },
  )

  if (task?.projectBot) {
    const { assertTaskBot } = await import('./task-bots')

    await assertTaskBot(scope, task)
  }

  return task ? validateBoundWorkspace(scope, task, runtimeId) : undefined
}

export function assertExpectedWorkspace(checkout: ExpectedWorkspace, expected?: ExpectedWorkspace) {
  if (
    expected &&
    (checkout.path !== expected.path ||
      checkout.workspaceId !== expected.workspaceId ||
      checkout.computer.ownerId !== expected.computer.ownerId ||
      checkout.computer.deviceId !== expected.computer.deviceId)
  )
    throw new AppError(
      409,
      'project_workspace_changed',
      'The task workspace changed. Open the current checkout again.',
    )
}

export async function requireTaskCheckout(scope: ProjectScope, sessionId: string) {
  const task = await agentConversations().findOne({
    sessionId,
    teamId: scope.teamId,
    userId: scope.ownerId,
  })
  const checkout = task && (await validateBoundWorkspace(scope, task, task.runtimeId))

  if (!checkout)
    throw new AppError(
      404,
      'project_workspace_missing',
      'This task has no registered computer workspace.',
    )

  return { task, checkout }
}
