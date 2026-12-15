import { useQuery } from '@tanstack/react-query'

import { useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { t } from '../../i18n'
import { workspaceBindingQueryKey, workspaceDiff } from '../../lib/projectWorkspace'
import { pushed } from '../channels/agentChanges'
import { Button } from '../ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'
import { AppSelect } from '../ui/select'

import {
  ChevronDown,
  GitBranch,
  GitCompare,
  Github,
  FileDiff,
  Folder,
  GitCommit,
  GitPullRequest,
  Link,
  History,
} from './icons'

import type { CodeResource } from '../../app/workspace/code/codeTabs'
import type { WorkspaceBinding, WorkspaceGit } from '../../lib/projectWorkspace'

export function CodeRepositoryDetails({
  teamId,
  sessionId,
  binding,
  repository,
  repositories,
  onRepository,
  git,
  open,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  repository?: string
  repositories: { relativePath: string }[]
  onRepository: (value: string) => void
  git?: Extract<WorkspaceGit, { available: true }>
  open: (resource: CodeResource) => void
}) {
  const paneActive = useWorkspacePane()?.active ?? true
  const remote = Boolean(git?.remotes.length)
  const selection = { mode: 'working', repository } as const
  const summary = useQuery({
    queryKey: [...workspaceBindingQueryKey(teamId, sessionId, binding), 'diff', selection],
    queryFn: () => workspaceDiff(teamId, sessionId, selection),
    enabled: Boolean(git?.files.length),
    retry: false,
    staleTime: 5000,
    refetchInterval: paneActive ? () => (pushed(teamId) ? 30_000 : 12_000) : false,
  })
  const changes = git?.files.length ? summary.data : undefined
  const branch = git?.branch ?? t('Detached HEAD')

  return (
    <div className="grid min-w-0 py-2">
      {Boolean(repositories.length) && (
        <AppSelect
          variant="toolbar"
          className="min-w-0 px-1"
          triggerClassName="w-full"
          ariaLabel={t('Repository')}
          icon={<Folder />}
          value={repository ?? ''}
          onValueChange={onRepository}
          options={repositories.map((row) => ({
            value: row.relativePath,
            label: row.relativePath,
          }))}
        />
      )}
      {git && (
        <>
          <Menu>
            <MenuTrigger
              className="code-detail-row"
              title={branch}
              aria-label={`${t('Branch')} · ${branch}`}
            >
              <GitBranch />
              <span className="min-w-0 truncate">{branch}</span>
              <ChevronDown size={14} className="ml-auto" />
            </MenuTrigger>
            <MenuContent className="w-56" align="end">
              <MenuItem icon={<GitBranch />} onClick={() => open({ kind: 'git', repository })}>
                {t('Switch branch…')}
              </MenuItem>
              <MenuItem
                icon={<GitCompare />}
                onClick={() => open({ kind: 'diff', selection: { mode: 'branch', repository } })}
              >
                {t('Compare with base')}
              </MenuItem>
              <MenuItem
                icon={<History />}
                onClick={() => open({ kind: 'diff', selection: { mode: 'commit', repository } })}
              >
                {t('Commit history')}
              </MenuItem>
            </MenuContent>
          </Menu>
          <Menu>
            <MenuTrigger className="code-detail-row">
              <Github />
              <span className="truncate">
                {remote ? t('Commit, push & PR') : t('Commit changes')}
              </span>
              <ChevronDown size={14} className="ml-auto" />
            </MenuTrigger>
            <MenuContent className="w-56" align="end">
              <MenuItem icon={<GitCommit />} onClick={() => open({ kind: 'git', repository })}>
                {remote ? t('Commit and push') : t('Review and commit')}
              </MenuItem>
              {remote && (
                <>
                  <MenuItem
                    icon={<GitPullRequest />}
                    onClick={() => open({ kind: 'pulls', repository })}
                  >
                    {t('Pull requests')}
                  </MenuItem>
                  <MenuItem icon={<Link />} onClick={() => open({ kind: 'links', repository })}>
                    {t('Linked items')}
                  </MenuItem>
                </>
              )}
            </MenuContent>
          </Menu>
          <ChangesRow
            git={git}
            changes={changes}
            onClick={() => open({ kind: 'diff', selection })}
          />
        </>
      )}
    </div>
  )
}

function ChangesRow({
  git,
  changes,
  onClick,
}: {
  git: Extract<WorkspaceGit, { available: true }>
  changes?: Awaited<ReturnType<typeof workspaceDiff>>
  onClick: () => void
}) {
  const added = changes?.files.reduce((sum, row) => sum + (row.added ?? 0), 0)
  const removed = changes?.files.reduce((sum, row) => sum + (row.removed ?? 0), 0)
  const counts = changes?.files.some((row) => row.added !== undefined || row.removed !== undefined)
  const count = git.files.length
  const fileCount =
    count === 1 && !git.truncated
      ? t('1 file')
      : t('{count} files', { count: count.toLocaleString() + (git.truncated ? '+' : '') })

  return (
    <Button
      variant="plain"
      className="code-detail-row"
      onClick={onClick}
      title={count ? `${t('Changes vs HEAD')} · ${fileCount}` : t('No changes')}
    >
      <FileDiff />
      <span className="min-w-0 truncate">{count ? t('Changes vs HEAD') : t('No changes')}</span>
      {counts ? (
        <span className="ml-auto inline-flex shrink-0 gap-2 font-mono font-normal tabular-nums">
          <span className="text-status-success">+{added?.toLocaleString()}</span>
          <span className="text-status-danger">−{removed?.toLocaleString()}</span>
          {changes?.truncated && <span title={t('Partial results')}>…</span>}
        </span>
      ) : (
        Boolean(count) && (
          <span className="ml-auto text-xs tabular-nums text-tertiary">{fileCount}</span>
        )
      )}
    </Button>
  )
}
