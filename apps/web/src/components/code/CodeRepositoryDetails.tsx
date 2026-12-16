import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { useCodeHost } from '../../app/workspace/code/CodeContext'
import { useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { t } from '../../i18n'
import { gitPushTarget, parseGitBranch } from '../../lib/gitBranchLabel'
import { workspaceBindingQueryKey, workspaceDiff } from '../../lib/projectWorkspace'
import { pushed } from '../channels/agentChanges'
import { Button } from '../ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'
import { AppSelect } from '../ui/select'

import { BranchPicker } from './CodeBranchPicker'
import { CodeCommitDialog } from './CodeCommitDialog'
import { ChevronDown, CloudUpload, Github, FileDiff, Folder, GitCommit } from './icons'
import { useGitAction } from './useGitAction'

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
  const { busy, run } = useGitAction(teamId, sessionId, binding, repository)
  const [commit, setCommit] = useState<{ push: boolean } | null>(null)
  const target = git ? gitPushTarget(git.branch, git.remotes) : null
  const tracking = parseGitBranch(git?.branch ?? '')
  const project = useCodeHost()?.project
  const folder =
    repository && repository !== '.'
      ? repository
      : (project?.name ?? binding.path.split('/').pop() ?? binding.path)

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
          <BranchPicker
            git={git}
            busy={busy}
            onSwitch={(next) => void run({ action: 'switch', branch: next }, git.revision)}
          />
          <div className="code-detail-split">
            <Button
              variant="plain"
              className="code-detail-row flex-1"
              disabled={!git.files.length || busy}
              title={git.files.length ? undefined : t('No changes to commit')}
              onClick={() => setCommit({ push: Boolean(target) })}
            >
              <CloudUpload />
              <span className="truncate">{target ? t('Commit & push') : t('Commit')}</span>
            </Button>
            <Menu>
              <MenuTrigger className="code-detail-icon" aria-label={t('More Git actions')}>
                <ChevronDown size={14} />
              </MenuTrigger>
              <MenuContent className="w-48" align="end">
                <MenuItem
                  icon={<GitCommit />}
                  disabled={!git.files.length}
                  onClick={() => setCommit({ push: false })}
                >
                  {t('Commit')}
                </MenuItem>
                <MenuItem
                  icon={<CloudUpload />}
                  disabled={!target || busy || (target.action === 'push' && !tracking.ahead)}
                  onClick={() =>
                    target &&
                    void run(
                      { action: target.action, remote: target.remote },
                      git.revision,
                      t('Pushed'),
                    )
                  }
                >
                  {t('Push')}
                </MenuItem>
                <MenuItem
                  icon={<Github />}
                  disabled={!remote}
                  onClick={() => open({ kind: 'pulls', repository })}
                >
                  {t('Create PR')}
                </MenuItem>
              </MenuContent>
            </Menu>
          </div>
          {commit && (
            <CodeCommitDialog
              {...{ teamId, sessionId, binding, repository, git }}
              folder={folder}
              changes={changes?.files}
              push={commit.push}
              onClose={() => setCommit(null)}
            />
          )}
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
