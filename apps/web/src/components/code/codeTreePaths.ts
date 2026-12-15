import type { GitChange, WorkspaceGit } from '../../lib/projectWorkspace'
import type { GitStatus, GitStatusEntry } from '@pierre/trees'

// Pierre identifies directories with a trailing slash. Workspace API paths omit it.
export function parentsOf(path: string) {
  const result: string[] = []

  for (let index = path.indexOf('/'); index !== -1; index = path.indexOf('/', index + 1))
    result.push(path.slice(0, index + 1))

  return result
}

export function treeStatus(status: string): GitStatus {
  if (status.includes('?')) return 'untracked'
  if (status.includes('R')) return 'renamed'
  if (status.includes('D')) return 'deleted'
  if (status.includes('A')) return 'added'

  return 'modified'
}

export function gitEntries(
  files: Extract<WorkspaceGit, { available: true }>['files'] | GitChange[],
  repository?: string,
): GitStatusEntry[] {
  const prefix = repository && repository !== '.' ? `${repository}/` : ''

  return files.map((file) => ({
    path: prefix + file.path,
    status: treeStatus('status' in file ? file.status : file.index + file.worktree),
  }))
}
