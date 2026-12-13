import { z } from 'zod'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { AppError } from '@/lib/errors'
import { codeQueue } from '../code-queue-store'
import { agentConversations } from '../db/shared'
import { hasActiveAgentRunForSession } from '../run-admission'
import { runtimeMatchesProjectComputer } from './computer'
import { projectId, workspaceSelection } from './contracts'
import { requireProject } from './store'
import { requireTaskCheckout } from './task-binding'
import type { ProjectScope } from './host'
import type { AgentChatBody } from '@/routes/agent/types'

const taskId = z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/)
const common = { operationId: z.string().uuid(), prompt: z.string().trim().min(1).max(100_000) }

export const codeSendInput = z.discriminatedUnion('target', [
  z
    .object({
      ...common,
      target: z.literal('project'),
      projectId,
      projectRevision: z.number().int().positive(),
      selection: workspaceSelection,
      runtimeId: z.string().min(1).max(500),
      providerConnectionId: z.string().min(1).max(256).optional(),
    })
    .strict(),
  z
    .object({
      ...common,
      target: z.literal('task'),
      sessionId: taskId,
      workspaceId: z.string().min(1).max(128),
    })
    .strict(),
])

export const codeTaskQuery = z.object({
  projectId: projectId.optional(),
  sessionId: taskId.optional(),
})

// This read surface never returns a transcript, queue text or tool output.
export async function codeTasks(scope: ProjectScope, query: z.infer<typeof codeTaskQuery>) {
  const { ownerId: userId, teamId } = scope
  const rows = await agentConversations()
    .find(
      {
        userId,
        teamId,
        archivedAt: { $exists: false },
        'workspace.projectId': query.projectId ?? { $exists: true },
        ...(query.sessionId ? { sessionId: query.sessionId } : {}),
      },
      {
        projection: {
          _id: 0,
          sessionId: 1,
          title: 1,
          lastActiveAt: 1,
          runtimeId: 1,
          'workspace.projectId': 1,
          'workspace.workspaceId': 1,
          'workspace.state': 1,
          'workspace.computer.deviceId': 1,
        },
      },
    )
    .sort({ lastActiveAt: -1 })
    .limit(query.sessionId ? 1 : 100)
    .toArray()

  if (!query.sessionId) return rows
  const task = rows[0]

  if (!task) throw new AppError(404, 'project_task_unavailable', 'Choose a current Code task.')
  const [queue, running] = await Promise.all([
    codeQueue(userId, task.sessionId),
    hasActiveAgentRunForSession(userId, task.sessionId),
  ])

  return [
    {
      ...task,
      running,
      queued: queue?.items.length ?? 0,
      held: Boolean(queue?.hold),
      revision: queue?.revision ?? 0,
      ...(queue?.hold ? { reason: queue.hold.reason } : {}),
    },
  ]
}

export async function prepareCodeCommand(
  scope: ProjectScope,
  input: z.infer<typeof codeSendInput>,
): Promise<AgentChatBody> {
  const { teamId, ownerId } = scope
  const { operationId, prompt } = input
  const common = {
    teamId,
    streamId: operationId,
    clientCapabilities: { serverQueue: true },
    // The stream ID is reserved for the assistant reply in the transcript.
    messages: [
      {
        id: 'cli-' + operationId,
        role: 'user' as const,
        parts: [{ type: 'text' as const, text: prompt }],
      },
    ],
  }

  if (input.target === 'task') {
    const { task, checkout } = await requireTaskCheckout(scope, input.sessionId)

    if (
      !checkout.projectId ||
      task.archivedAt ||
      !task.runtimeId ||
      checkout.workspaceId !== input.workspaceId
    )
      throw new AppError(
        409,
        'project_binding_conflict',
        'Refresh the current task and its checkout.',
      )

    return {
      ...common,
      id: input.sessionId,
      baseIndex: task.messageCount,
      runtimeId: task.runtimeId,
    }
  }
  const project = await requireProject(scope, input.projectId)

  if (project.archivedAt || project.unregisteredAt || project.revision !== input.projectRevision)
    throw new AppError(
      409,
      'project_binding_conflict',
      'Review the current project before sending.',
    )
  const runtime = await requireRuntimeInstance(teamId, input.runtimeId, ownerId)

  if (
    !runtimeMatchesProjectComputer(runtime, project.computer) ||
    runtime.status !== 'active' ||
    runtime.notReady
  )
    throw new AppError(
      409,
      'project_computer_mismatch',
      'Choose an available agent on this project computer.',
    )

  return {
    ...common,
    id: operationId,
    launchIntent: 'code',
    runtimeId: input.runtimeId,
    agentRuntime: runtime.provider,
    permissionMode: 'auto',
    providerConnectionId: input.providerConnectionId,
    workspace: {
      kind: 'folder',
      projectId: input.projectId,
      projectRevision: input.projectRevision,
      path: project.rootPath,
      selection: input.selection,
    },
  }
}
