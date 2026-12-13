import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { claimAgentRunForSession } from '../run-admission'
import { agentConversations } from '../db/shared'
import { requireTaskCheckout } from './task-binding'
import { assertTaskIdle } from './task-idle'
import { createProject, requireProject, projectView } from './store'
import { planProjectWorkspace, prepareProjectWorkspace } from './workspaces'
import type { ProjectScope } from './host'

export const promoteScratchInput = z
  .object({ name: z.string().trim().min(1).max(200).optional() })
  .strict()

export async function promoteScratchTask(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof promoteScratchInput>,
) {
  const { task, checkout } = await requireTaskCheckout(scope, sessionId)

  if (!task.workspace?.scratchId)
    throw new AppError(409, 'project_scratch_required', 'This task does not have a scratch folder.')
  if (task.workspace.projectId && task.workspace.workspaceId)
    return {
      project: projectView(await requireProject(scope, task.workspace.projectId)),
      workspace: task.workspace,
    }
  const release = await claimAgentRunForSession(scope.ownerId, sessionId, true)

  if (!release)
    throw new AppError(409, 'task_busy', 'Wait for the task to finish before promoting its folder.')
  try {
    await assertTaskIdle(task)
    const project = await createProject(scope, {
      deviceId: checkout.computer.deviceId,
      rootPath: checkout.path,
      name: input.name ?? (task.title?.trim().slice(0, 200) || 'Scratch project'),
    })
    const storedProject = await requireProject(scope, project.id)
    const planned = await planProjectWorkspace(storedProject, sessionId, { mode: 'root' })

    await prepareProjectWorkspace(scope, project.id, planned._id)
    const workspace = {
      ...task.workspace,
      projectId: project.id,
      workspaceId: planned._id,
      state: 'ready' as const,
    }
    const result = await agentConversations().updateOne(
      {
        sessionId,
        teamId: scope.teamId,
        userId: scope.ownerId,
        'workspace.scratchId': task.workspace.scratchId,
        'workspace.path': checkout.path,
        'workspace.state': 'ready',
      },
      {
        $set: { workspace },
        $push: { workspaceHistory: { workspace: task.workspace, movedAt: new Date() } },
      },
    )

    if (!result.matchedCount)
      throw new AppError(
        409,
        'project_binding_conflict',
        'The task workspace changed. Refresh and retry.',
      )

    return { project, workspace }
  } finally {
    release()
  }
}
