import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { agentConversations } from '../db/shared'
import { codeLaunchReceipts } from './code-launch'
import { retryFailedSetup } from './workspaces'
import type { AgentChatBody, AgentCredentialSelection } from '@/routes/agent/types'
import type { ProjectScope } from './host'
import {
  attemptCreateInput,
  groups,
  stale,
  activeProject,
  attemptBase,
  verifyChoice,
} from './attempt-selection'

// Save the user's exact choices once. A lost response never authorizes a new
// group or a fresh checkout for an already accepted choice.
export async function createAttempts(
  scope: ProjectScope,
  projectId: string,
  input: z.infer<typeof attemptCreateInput>,
  credentialAccess: AgentCredentialSelection,
) {
  const _id = input.operationId
  const signature = createHash('sha256')
    .update(JSON.stringify([projectId, input]))
    .digest('hex')
  const previous = await groups().findOne({ _id, ...scope, projectId })

  if (previous) {
    if (previous.signature !== signature) throw stale()

    return _id
  }
  const project = await activeProject(scope, projectId, input.projectRevision)
  const identities = input.choices.map((row) =>
    JSON.stringify([row.runtimeId, row.providerConnectionId, row.initialSessionConfig]),
  )

  if (new Set(identities).size !== identities.length)
    throw new AppError(
      400,
      'project_model_duplicate',
      'Choose different models, settings or connections.',
    )
  const bases = await attemptBase(scope, projectId, input)

  if (JSON.stringify(input.bases) !== JSON.stringify(bases)) throw stale()
  await Promise.all(input.choices.map((row) => verifyChoice(scope, project, row)))
  const children = input.choices.map((pick) => ({
    ...pick,
    sessionId: randomUUID(),
    streamId: randomUUID(),
    messageId: randomUUID(),
  }))

  try {
    await groups().insertOne({
      _id,
      ...scope,
      projectId,
      signature,
      projectRevision: project.revision,
      rootPath: project.rootPath,
      createdAt: new Date(),
      prompt: input.prompt,
      permissionMode: input.permissionMode,
      credentialAccess,
      bases,
      children,
    })
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err
    if (!(await groups().findOne({ _id, ...scope, projectId, signature }))) throw stale()
  }

  return _id
}
export async function requireAttemptGroup(scope: ProjectScope, projectId: string, id: string) {
  const group = await groups().findOne({ ...scope, projectId, _id: id })

  if (!group)
    throw new AppError(404, 'project_attempt_missing', 'This comparison is no longer available.')

  return group
}

export async function launchAttempt(
  scope: ProjectScope,
  projectId: string,
  id: string,
  sessionId: string,
  dispatch: (body: AgentChatBody) => Promise<Response>,
) {
  const group = await requireAttemptGroup(scope, projectId, id)
  const attempt = group.children.find((row) => row.sessionId === sessionId)

  if (!attempt) throw stale()
  const claim = new Date()
  const filter = { ...scope, projectId, _id: id }
  const claimed = await groups().updateOne(
    {
      ...filter,
      children: {
        $elemMatch: {
          sessionId,
          $or: [
            { preparing: { $exists: false } },
            { preparing: { $lt: new Date(Date.now() - 5 * 60_000) } },
          ],
        },
      },
    },
    { $set: { 'children.$.preparing': claim }, $unset: { 'children.$.error': '' } },
  )

  if (!claimed.modifiedCount) return { status: 'preparing' }
  let error: string | undefined

  try {
    const [receipt] = await codeLaunchReceipts(scope.ownerId, scope.teamId, [sessionId])

    if (receipt?.accepted) return { status: receipt.accepted }
    if (receipt?.dispatch)
      throw new AppError(
        409,
        'code_launch_unconfirmed',
        'Check the existing task. Its first run has not been confirmed.',
      )
    const project = await activeProject(scope, projectId, group.projectRevision)

    if (project.rootPath !== group.rootPath) throw stale()
    await verifyChoice(scope, project, attempt)
    const task = await agentConversations().findOne({
      sessionId,
      userId: scope.ownerId,
      teamId: scope.teamId,
    })

    if (task) {
      if (
        task.workspace?.projectId !== projectId ||
        task.archivedAt ||
        task.runtimeId !== attempt.runtimeId ||
        task.projectRecoveryId ||
        task.workspace?.state === 'cancelled' ||
        task.projectOrganization?.settledAt ||
        task.messageCount > 1
      )
        throw stale()
      if (task.workspace.state === 'failed') await retryFailedSetup(scope, sessionId)
    }
    const selection = group.bases[0]?.repository
      ? {
          mode: 'worktree' as const,
          baseRefs: Object.fromEntries(group.bases.map((row) => [row.repository!, row.commit])),
        }
      : { mode: 'worktree' as const, baseRef: group.bases[0]!.commit }
    const response = await dispatch({
      teamId: scope.teamId,
      id: sessionId,
      streamId: attempt.streamId,
      clientCapabilities: { serverQueue: true },
      workspace: {
        kind: 'folder',
        projectId,
        path: project.rootPath,
        projectRevision: group.projectRevision,
        selection,
      },
      launchIntent: 'code',
      permissionMode: group.permissionMode,
      credentialAccess: group.credentialAccess,
      agentRuntime: attempt.agentRuntime,
      runtimeId: attempt.runtimeId,
      providerConnectionId: attempt.providerConnectionId,
      initialSessionConfig: attempt.initialSessionConfig,
      messages: [
        { id: attempt.messageId, role: 'user', parts: [{ type: 'text', text: group.prompt }] },
      ],
    })

    if (!response.ok) throw stale()
    const [result] = await codeLaunchReceipts(scope.ownerId, scope.teamId, [sessionId])

    return { status: result?.accepted ?? 'preparing' }
  } catch (reason) {
    error = reason instanceof AppError ? reason.code : 'project_attempt_failed'
    throw reason
  } finally {
    await groups().updateOne(
      { ...filter, children: { $elemMatch: { sessionId, preparing: claim } } },
      {
        $unset: { 'children.$.preparing': '' },
        ...(error ? { $set: { 'children.$.error': error } } : {}),
      },
    )
  }
}

export {
  attemptBaseInput,
  attemptCreateInput,
  comparisonRepositories,
  attemptBase,
} from './attempt-selection'

export { listAttemptGroups } from './attempt-results'
