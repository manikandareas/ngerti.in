import { createHash } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { sortedRepositoryFolders } from './repositories'
import { projectWorkspaces } from './workspace-store'
import type { Project } from './store'
import type { WorkspaceSelection } from './contracts'

import { scopeOf } from './workspace-options'

const identity = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')

/** Store the checkout intent before any host-side mutation. Each new task gets a distinct managed checkout. */
export async function planProjectWorkspace(
  project: Project,
  sessionId: string,
  requested?: WorkspaceSelection,
) {
  const scope = scopeOf(project)
  const folders = sortedRepositoryFolders(project.settings.repositoryFolders ?? [])
  let selection: WorkspaceSelection =
    requested ??
    (project.settings.workspaceMode === 'worktree' ? { mode: 'worktree' } : { mode: 'root' })

  if (selection.mode === 'existing') {
    if (selection.path === project.rootPath) selection = { mode: 'root' }
    else {
      const shared = await projectWorkspaces().findOne({
        ...scope,
        projectId: project._id,
        $or: [{ projectRootPath: project.rootPath }, { projectRootPath: { $exists: false } }],
        path: selection.path,
      })

      if (shared) {
        if (shared.retention)
          throw new AppError(
            409,
            'project_workspace_retained',
            'Recreate the retained workspace before sharing it.',
          )
        if (shared.state !== 'ready')
          throw new AppError(
            409,
            'project_workspace_not_ready',
            'Choose a workspace that has finished preparing.',
          )

        return shared
      }
      if (folders.length)
        throw new AppError(
          409,
          'project_layout_missing',
          'Choose a registered multi-repository workspace.',
        )
    }
  }
  const _id =
    selection.mode === 'root'
      ? folders.length
        ? identity([project._id, 'root', folders])
        : project._id
      : identity([
          project._id,
          selection.mode,
          selection.mode === 'worktree' ? sessionId : selection.path,
        ])
  const now = new Date()
  const row = await projectWorkspaces()
    .findOneAndUpdate(
      { _id, ...scope, projectId: project._id },
      {
        $setOnInsert: {
          _id,
          ...scope,
          projectId: project._id,
          projectRootPath: project.rootPath,
          computer: project.computer,
          selection,
          ...(folders.length ? { repositoryFolders: folders } : {}),
          managed: selection.mode === 'worktree',
          ...(selection.mode === 'worktree'
            ? {
                setupActions: (project.settings.actions ?? [])
                  .filter((action) => action.runOnSetup)
                  .map((action) => ({ ...action, attempt: 0 })),
              }
            : {}),
          state: 'preparing',
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true, returnDocument: 'after' },
    )
    .catch(async (error: unknown) => {
      if ((error as { code?: number }).code !== 11000) throw error

      return projectWorkspaces().findOne({ _id, ...scope, projectId: project._id })
    })

  if (!row || JSON.stringify(row.selection) !== JSON.stringify(selection))
    throw new AppError(
      409,
      'project_workspace_conflict',
      'This workspace already has a different checkout selection.',
    )

  return row
}
