import { AppError } from '@/lib/errors'

import { runtimeMatchesProjectComputer } from './computer'
import { planProjectWorkspace } from './workspaces'
import { requireProject } from './store'

import type { WorkspaceSelection } from './contracts'
import type { ProjectScope } from './host'
import type { AgentConversation } from '../db/shared'

export async function resolveProjectBinding(
  scope: ProjectScope,
  projectId: string,
  runtimeId: string,
  sessionId: string,
  selection?: WorkspaceSelection,
): Promise<NonNullable<AgentConversation['workspace']>> {
  const project = await requireProject(scope, projectId)

  if (project.archivedAt || project.unregisteredAt)
    throw new AppError(409, 'project_archived', 'Restore this project before starting a new task.')
  if (!runtimeMatchesProjectComputer(runtimeId, project.computer))
    throw new AppError(409, 'project_computer_mismatch', 'Choose an agent on the project computer.')
  const planned = await planProjectWorkspace(project, sessionId, selection)

  return {
    kind: 'folder',
    path: planned.path ?? project.rootPath,
    runtimeId,
    projectId,
    computer: project.computer,
    workspaceId: planned._id,
    state: 'preparing',
  }
}
