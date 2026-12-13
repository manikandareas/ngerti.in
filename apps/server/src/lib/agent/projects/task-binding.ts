import { AppError } from '@/lib/errors'
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { parseLocalRuntimeId } from '../devices/local-runtime/address'
import { runProjectOperation } from './operations'

import { agentConversations, getConversationBySessionId, upsertConversationShell } from '../db'
import { updateConversationSettings } from '../db/settings-history'
import { resolveProjectBinding } from './binding'
import { assertProjectRuntime } from './computer'
import { prepareProjectWorkspace } from './workspaces'
import {
  inspectProjectRoot,
  resolveProjectComputer,
  runProjectCommand,
  quoteProjectArgument as quote,
} from './host'
import type { WorkspaceSelection, ExpectedWorkspace } from './contracts'

import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'

type BindArgs = {
  scope: ProjectScope
  sessionId: string
  runtimeId: string
  firstMessage: string
  locale: string
  projectBot?: NonNullable<AgentConversation['projectBot']>
  existing: AgentConversation | null
}
function assertNewBinding(args: BindArgs) {
  const { existing, runtimeId } = args

  if (
    existing?.parentSessionId ||
    existing?.workspace ||
    existing?.avatar ||
    existing?.claudeCodePreview ||
    (existing?.messageCount ?? 0) > 1
  )
    throw new AppError(
      409,
      'project_binding_conflict',
      'This task already has an established workspace.',
    )
  if (existing?.runtimeId && existing.runtimeId !== runtimeId)
    throw new AppError(409, 'project_runtime_conflict', 'The task already selected another agent.')
}

/** Bind before queue admission, so waiting tasks cannot lose their checkout. */
export async function bindProjectTask(
  args: BindArgs & { projectId: string; selection?: WorkspaceSelection },
) {
  if (args.existing?.workspace?.projectId === args.projectId) {
    if (args.projectBot && args.projectBot.sessionId !== args.existing.projectBot?.sessionId)
      throw new AppError(409, 'project_bot_changed', 'This Task has a different owner.')
    assertProjectRuntime(args.existing.workspace, args.runtimeId)

    return args.existing
  }
  assertNewBinding(args)
  const workspace = await resolveProjectBinding(
    args.scope,
    args.projectId,
    args.runtimeId,
    args.sessionId,
    args.selection,
  )

  return persistBinding(args, workspace)
}

export async function bindScratchTask(args: BindArgs) {
  if (args.existing?.workspace?.scratchId && !args.existing.workspace.projectId) {
    assertProjectRuntime(args.existing.workspace, args.runtimeId)

    return args.existing
  }
  assertNewBinding(args)
  const ref = parseLocalRuntimeId(args.runtimeId)

  if (!ref)
    throw new AppError(
      409,
      'project_computer_required',
      'Choose a computer agent for a scratch folder.',
    )
  const computer = await resolveProjectComputer(args.scope, ref.deviceId, ref.userId)
  const scratchId = createHash('sha256')
    .update(JSON.stringify([args.scope.teamId, args.scope.ownerId, args.sessionId]))
    .digest('hex')

  return persistBinding(args, {
    kind: 'folder',
    path: '/',
    runtimeId: args.runtimeId,
    computer,
    scratchId,
    state: 'preparing',
  })
}

async function persistBinding(
  args: BindArgs,
  workspace: NonNullable<AgentConversation['workspace']>,
): Promise<AgentConversation> {
  const { scope, sessionId, runtimeId } = args

  const parent = args.projectBot
    ? { parentSessionId: args.projectBot.sessionId, projectBot: args.projectBot }
    : {}

  await upsertConversationShell({
    sessionId,
    userId: scope.ownerId,
    teamId: scope.teamId,
    title: '',
    firstMessage: args.firstMessage,
    locale: args.locale,
    ...parent,
    source: 'app',
    runtimeId,
    workspace,
  })
  // Transcript sync may have won the shell insert. Only an unused task can acquire a workspace.
  await updateConversationSettings(
    {
      sessionId,
      teamId: scope.teamId,
      userId: scope.ownerId,
      parentSessionId: { $exists: false },
      workspace: { $exists: false },
      claudeCodePreview: { $exists: false },
      avatar: { $exists: false },
      $or: [{ runtimeId }, { runtimeId: { $exists: false } }],
      messageCount: { $lte: 1 },
    },
    { $set: { workspace, runtimeId, ...parent } },
    { actorId: scope.ownerId, via: 'placement' },
  )
  const stored = await getConversationBySessionId(sessionId)

  if (
    stored?.userId !== scope.ownerId ||
    stored.teamId !== scope.teamId ||
    stored.projectBot?.sessionId !== args.projectBot?.sessionId ||
    stored.parentSessionId !== args.projectBot?.sessionId ||
    stored.workspace?.projectId !== workspace.projectId ||
    stored.workspace?.workspaceId !== workspace.workspaceId ||
    stored.workspace?.scratchId !== workspace.scratchId
  )
    throw new AppError(
      409,
      'project_binding_conflict',
      'This task already has an established workspace.',
    )
  assertProjectRuntime(stored.workspace, runtimeId)

  return stored
}

/** The task exists and its first prompt is durable before this performs host operations. */
export async function prepareProjectTask(
  scope: ProjectScope,
  task: AgentConversation,
  assertContinue?: () => Promise<void>,
  yieldIfPending = false,
) {
  let workspace = task.workspace

  if (!workspace || workspace.state === 'ready' || (!workspace.workspaceId && !workspace.scratchId))
    return task
  const filter = {
    sessionId: task.sessionId,
    teamId: scope.teamId,
    userId: scope.ownerId,
    ...(workspace.workspaceId
      ? { 'workspace.workspaceId': workspace.workspaceId }
      : { 'workspace.scratchId': workspace.scratchId }),
    'workspace.state': { $ne: 'ready' },
  }

  await agentConversations().updateOne(filter, {
    $set: { workspace: { ...workspace, state: 'preparing' } },
  })
  try {
    await assertContinue?.()
    let path: string

    if (workspace.projectId && workspace.workspaceId) {
      const ready = await prepareProjectWorkspace(
        scope,
        workspace.projectId,
        workspace.workspaceId,
        assertContinue,
        yieldIfPending,
      )

      path = ready.path!
    } else if (workspace.scratchId && workspace.computer) {
      const computer = workspace.computer
      const scratchId = workspace.scratchId

      if (workspace.path === '/') {
        const home = await runProjectCommand(scope, computer, 'cd -- "$HOME" && pwd -P')
        const root = home.stdout.trimEnd()

        if (home.exitCode || !root.startsWith('/') || /[\u0000-\u001f\u007f]/u.test(root))
          throw new AppError(
            409,
            'project_computer_unavailable',
            'The computer home is unavailable.',
          )
        workspace = {
          ...workspace,
          path: posix.join(root, '.ngertiin/task-scratch', scratchId),
        }
        await agentConversations().updateOne(filter, {
          $set: { workspace: { ...workspace, state: 'preparing' } },
        })
      }
      await assertContinue?.()
      await runProjectOperation(
        scope,
        computer,
        scratchId,
        'scratch',
        workspace.path,
        'mkdir -p -- ' +
          quote(posix.dirname(workspace.path)) +
          ' && [ ! -e ' +
          quote(workspace.path) +
          ' ] && [ ! -L ' +
          quote(workspace.path) +
          ' ] && mkdir -- ' +
          quote(workspace.path),
      )
      const root = await inspectProjectRoot(
        scope,
        computer.deviceId,
        workspace.path,
        computer.ownerId,
      )

      if (root.rootPath !== workspace.path)
        throw new AppError(409, 'project_workspace_changed', 'The scratch folder changed.')
      path = root.rootPath
    } else
      throw new AppError(409, 'project_workspace_missing', 'Workspace preparation is unavailable.')
    await assertContinue?.()
    await agentConversations().updateOne(filter, {
      $set: { workspace: { ...workspace, state: 'ready', path } },
    })
  } catch (error) {
    if (!(
      error instanceof AppError &&
      ['project_preparation_conflict', 'project_preparation_pending'].includes(error.code)
    ))
      await agentConversations().updateOne(filter, {
        $set: { workspace: { ...workspace, state: 'failed' } },
      })
    throw error
  }
  const stored = await getConversationBySessionId(task.sessionId)

  if (
    !stored ||
    stored.userId !== scope.ownerId ||
    stored.teamId !== scope.teamId ||
    stored.workspace?.workspaceId !== workspace.workspaceId ||
    stored.workspace?.scratchId !== workspace.scratchId ||
    stored.workspace?.state !== 'ready'
  )
    throw new AppError(
      409,
      'project_binding_conflict',
      'The task workspace changed while preparing.',
    )

  return stored
}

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
