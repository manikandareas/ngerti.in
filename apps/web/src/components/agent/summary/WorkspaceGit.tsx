import { GitBranch, GitCommitHorizontal } from 'lucide-react'

import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { t } from '../../../i18n'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import { AppSelect } from '../../ui/select'
import { Textarea } from '../../ui/textarea'

import { SummaryRow } from './ChatSummaryRows'
import { useWorkspaceGit } from './useWorkspaceGit'

import type { GitPanelProps } from './useWorkspaceGit'

export function WorkspaceGitPanel(props: GitPanelProps) {
  const { onReviewCommit } = props
  const {
    query,
    message,
    setMessage,
    branch,
    setBranch,
    remote,
    setRemote,
    busy,
    pending,
    confirm,
    revision,
    setConfirm,
    run,
  } = useWorkspaceGit(props)

  if (query.isPending) return <p className="text-xs text-secondary">{t('Reading Git status…')}</p>
  if (query.isError)
    return <p className="text-xs text-secondary">{atlasErrorInfo(query.error).message}</p>
  if (!query.data.available)
    return (
      <p className="text-xs text-secondary">{t('This workspace is not a Git repository root.')}</p>
    )
  const git = query.data
  const staged = git.files.filter((file) => file.index !== ' ' && file.index !== '?')
  const branches = git.refs
    .filter((ref) => ref.startsWith('refs/heads/'))
    .map((ref) => ref.slice(11))
  const selectedRemote = git.remotes.includes(remote) ? remote : (git.remotes[0] ?? '')
  const defaultBranch = git.defaultBranches?.find((item) => item.remote === selectedRemote)?.branch
  const disabled = busy || Boolean(pending) || !revision
  const conflicts = git.files.filter((file) =>
    ['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'].includes(file.index + file.worktree),
  )
  const publish = !git.branch.includes('...')

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 text-[13px]">
      <div className="flex items-center gap-2 text-secondary">
        <GitBranch className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate" title={git.branch}>
          {git.branch || t('Unknown branch')}
        </span>
      </div>
      {!revision && <p role="alert">{t('Update the server to change Git state safely.')}</p>}
      {conflicts.length > 0 && (
        <p role="alert" className="text-status-danger">
          {t('Resolve conflicts and stage the files before committing.')}{' '}
          {conflicts.map((file) => file.path).join(', ')}
        </p>
      )}
      {pending && (
        <div className="rounded border border-line-control p-2 text-secondary">
          {t('Check the previous Git operation before starting another.')}
          <Button
            variant="secondary"
            size="sm"
            className="mt-1 w-full"
            disabled={busy}
            onClick={() => void run(pending.action, pending.operationId, pending.revision)}
          >
            {t('Check Git operation')}
          </Button>
        </div>
      )}
      <div className="max-h-56 overflow-y-auto">
        {git.files.map((file) => {
          const filePaths = [file.path, ...(file.oldPath ? [file.oldPath] : [])]

          return (
            <div key={file.path} className="flex min-w-0 items-center gap-1 py-1">
              <Badge
                variant={file.index === '?' ? 'success' : 'subtle'}
                aria-label={t('Index and worktree status')}
                className="w-6 justify-center font-mono"
              >
                {file.index === '?' ? (
                  <span title={t('Untracked')}>U</span>
                ) : (
                  (file.index + file.worktree).trim()
                )}
              </Badge>
              <span
                className="flex-1 truncate text-main"
                title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
              >
                {file.path}
              </span>
              {(file.worktree !== ' ' || file.index === '?') && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  onClick={() => void run({ action: 'stage', paths: filePaths })}
                >
                  {t('Stage')}
                </Button>
              )}
              {file.index !== ' ' && file.index !== '?' && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  onClick={() => void run({ action: 'unstage', paths: filePaths })}
                >
                  {t('Unstage')}
                </Button>
              )}
            </div>
          )
        })}
        {!git.files.length && <p className="py-1 text-tertiary">{t('Working tree is clean')}</p>}
        {git.truncated && <p className="text-tertiary">{t('Status list is truncated')}</p>}
      </div>
      <Textarea
        aria-label={t('Commit message')}

        value={message}
        onChange={(event) => setMessage(event.target.value)}
        placeholder={t('Commit message')}
      />
      <Button
        size="sm"
        disabled={
          disabled ||
          Boolean(conflicts.length) ||
          !staged.length ||
          !message.trim() ||
          git.truncated
        }
        onClick={() => void run({ action: 'commit', message })}
      >
        {t('Commit staged files')}
      </Button>
      <div className="grid min-w-0 grid-cols-1 gap-2 border-t border-line-control pt-3">
        <AppSelect
          size="sm"
          className="min-w-0"
          ariaLabel={t('Switch branch')}
          value={branch}
          onValueChange={(next) => setBranch(next)}
          options={[
            { value: '', label: t('Choose branch') },
            ...branches.map((value) => ({ value, label: value })),
          ]}
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || !branch || Boolean(git.files.length)}
          onClick={() => setConfirm({ action: 'switch', branch })}
        >
          {t('Switch checkout branch')}
        </Button>
        {git.remotes.length > 0 && (
          <>
            <AppSelect
              size="sm"
              className="min-w-0"
              ariaLabel={t('Git remote')}
              value={selectedRemote}
              onValueChange={(next) => setRemote(next)}
              options={git.remotes.map((value) => ({ value, label: value }))}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-secondary" title={defaultBranch}>
                {defaultBranch
                  ? t('Default · {branch}', { branch: defaultBranch })
                  : t('Default branch unknown')}
              </span>
              <Button
                variant="plain"
                type="button"
                className="shrink-0 text-xs hover:underline disabled:opacity-60"
                disabled={disabled || !selectedRemote}
                title={t(
                  'Fetch the remote default branch without changing local files or switching branches.',
                )}
                onClick={() => void run({ action: 'refresh_default', remote: selectedRemote })}
              >
                {t('Refresh default branch')}
              </Button>
            </div>
            <div className="flex flex-wrap gap-1">
              <Button
                variant="secondary"
                size="sm"
                disabled={disabled || !selectedRemote}
                onClick={() => void run({ action: 'fetch', remote: selectedRemote })}
              >
                {t('Fetch')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="flex-1"
                disabled={disabled || !selectedRemote || Boolean(git.files.length)}
                onClick={() => setConfirm({ action: 'pull', remote: selectedRemote })}
              >
                {t('Pull (fast-forward)')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="flex-1"
                disabled={disabled || !selectedRemote}
                onClick={() =>
                  setConfirm({ action: publish ? 'publish' : 'push', remote: selectedRemote })
                }
              >
                {publish ? t('Publish branch') : t('Push branch')}
              </Button>
            </div>
          </>
        )}
      </div>
      <div className="border-t border-line-control pt-2">
        <p className="mb-1 font-medium text-secondary">{t('Recent commits')}</p>
        <div className="grid max-h-44 grid-cols-1 overflow-y-auto">
          {git.history.map((commit) => (
            <SummaryRow
              key={commit.commit}
              icon={<GitCommitHorizontal className="size-3.5" />}
              label={commit.title || commit.commit.slice(0, 7)}
              note={commit.commit.slice(0, 7)}
              title={commit.title}
              onClick={() => onReviewCommit(commit.commit)}
            />
          ))}
        </div>
      </div>
      {confirm && (
        <AppAlertDialog
          open
          title={
            confirm.action === 'publish'
              ? t('Publish this branch and set its upstream?')
              : confirm.action === 'push'
                ? t('Push this branch?')
                : confirm.action === 'pull'
                  ? t('Pull this branch?')
                  : t('Switch checkout branch?')
          }
          description={
            confirm.action === 'push' || confirm.action === 'publish' ? (
              <>
                {confirm.remote} · {git.branch} · {git.history[0]?.commit.slice(0, 9)}
                <br />
                {t('This updates the selected remote branch. It does not force-push.')}
              </>
            ) : confirm.action === 'pull' ? (
              t('Only a clean fast-forward is allowed. No merge commit or rebase is created.')
            ) : (
              t(
                'Other tasks using this checkout will see the selected branch. Active work and dirty files block the switch.',
              )
            )
          }
          onConfirm={() => {
            const { revision: reviewed, ...action } = confirm

            return run(action, undefined, reviewed)
          }}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  )
}
