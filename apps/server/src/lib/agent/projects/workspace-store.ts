import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { ProjectAction, WorkspaceSelection } from './contracts'
import type { ProjectScope, ProjectComputer } from './host'
import type { WorkspaceRepository } from './repositories'
import type { RetainedRepository } from './retention-command'

export type ProjectWorkspace = ProjectScope & {
  _id: string
  projectId: string
  projectRootPath?: string
  computer: ProjectComputer
  selection: WorkspaceSelection
  state: 'preparing' | 'ready' | 'failed'
  managed: boolean
  path?: string
  repositoryRoot?: string | null
  branch?: string
  baseCommit?: string
  repositoryFolders?: string[]
  repositories?: WorkspaceRepository[]
  layoutAttempt?: number
  setupActions?: (ProjectAction & { attempt: number })[]
  setupProgress?: { completed: number; total: number; current?: string; operationId?: string }
  cleanupExcluded?: boolean
  cleanupRevision?: number
  retentionCheckedAt?: Date
  retention?: {
    state: 'removing' | 'removed' | 'recreating' | 'partial'
    operationId: string
    repositories: RetainedRepository[]
  }
  createdAt: Date
  updatedAt: Date
}

export const projectWorkspaces = () => db().collection<ProjectWorkspace>('agent_project_workspaces')

export async function requireProjectWorkspace(
  scope: ProjectScope,
  projectId: string,
  workspaceId: string,
) {
  const row = await projectWorkspaces().findOne({ _id: workspaceId, ...scope, projectId })

  if (!row) throw new AppError(404, 'project_workspace_missing', 'Workspace not found.')

  return row
}
