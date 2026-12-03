import { useQuery, useQueryClient } from '@tanstack/react-query'
import { GitBranch, GitCommitHorizontal } from 'lucide-react'
import { useState } from 'react'
import { t } from '../../../i18n'
import { atlasErrorInfo } from '../../../../electron/atlas/error.ts'
import {
  mutateWorkspaceGit,
  workspaceGit,
  workspaceBindingQueryKey,
} from '../../../lib/projectWorkspace'
import { Button } from '../../ui/button'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { toast } from '../../ui/toast'
import { SummaryRow } from './ChatSummaryRows'
import type { GitAction, WorkspaceBinding } from '../../../lib/projectWorkspace'

const inputClass =
  'w-full min-w-0 rounded-md border border-line-control bg-surface px-2 py-1.5 text-xs'

export function WorkspaceGitPanel({
  teamId,
  sessionId,
  binding,
  onReviewCommit,
  repository,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  repository?: string
  onReviewCommit: (commit: string) => void
}) {
  const client = useQueryClient()
  const base = workspaceBindingQueryKey(teamId, sessionId, binding)
  const query = useQuery({
    queryKey: [...base, 'git', repository],
    queryFn: () => workspaceGit(teamId, sessionId, repository),
    refetchInterval: 7_000,
    retry: false,
  })
  const [message, setMessage] = useState('')
  const [branch, setBranch] = useState('')
  const [remote, setRemote] = useState('')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{ action: GitAction; operationId: string } | null>(null)
  const [confirm, setConfirm] = useState<GitAction | null>(null)
  const run = async (action: GitAction, operationId: string = crypto.randomUUID()) => {
    setBusy(true)
    setPending({ action, operationId })
    try {
      await mutateWorkspaceGit(teamId, sessionId, action, operationId, repository, binding)
      setPending(null)
      if (action.action === 'commit') setMessage('')
      toast.success(t('Git updated'))
    } catch (error) {
      const info = atlasErrorInfo(error)
      toast.error(info.message)
      if (
        [
          'project_operation_failed',
          'project_checkout_dirty',
          'project_checkout_busy',
          'task_busy',
          'project_git_unavailable',
          'project_workspace_changed',
          'validation_error',
        ].includes(info.code ?? '')
      )
        setPending(null)
    } finally {
      setBusy(false)
      void client.invalidateQueries({ queryKey: base })
    }
  }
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
  const selectedRemote = remote || git.remotes[0] || ''
  const disabled = busy || Boolean(pending)
  return (
    <div className="grid gap-2 text-xs">
      <div className="flex items-center gap-2 text-secondary">
        <GitBranch className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate" title={git.branch}>
          {git.branch || t('Unknown branch')}
        </span>
      </div>
      {pending && (
        <div className="rounded border border-line-control p-2 text-secondary">
          {t('Check the previous Git operation before starting another.')}
          <Button
            size="sm"
            className="mt-1 w-full"
            disabled={busy}
            onClick={() => void run(pending.action, pending.operationId)}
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
              <span
                className="w-6 shrink-0 font-mono text-tertiary"
                aria-label={t('Index and worktree status')}
              >
                {file.index}
                {file.worktree}
              </span>
              <span
                className="flex-1 truncate text-main"
                title={file.oldPath ? file.oldPath + ' → ' + file.path : file.path}
              >
                {file.path}
              </span>
              {(file.worktree !== ' ' || file.index === '?') && (
                <Button
                  size="sm"
                  disabled={disabled}
                  onClick={() => void run({ action: 'stage', paths: filePaths })}
                >
                  {t('Stage')}
                </Button>
              )}
              {file.index !== ' ' && file.index !== '?' && (
                <Button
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
      <textarea
        aria-label={t('Commit message')}
        className={inputClass + ' min-h-12'}
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        placeholder={t('Commit message')}
      />
      <Button
        size="sm"
        disabled={disabled || !staged.length || !message.trim()}
        onClick={() => void run({ action: 'commit', message })}
      >
        {t('Commit staged files')}
      </Button>
      <div className="grid gap-1 border-t border-line-control pt-2">
        <select
          aria-label={t('Switch branch')}
          className={inputClass}
          value={branch}
          onChange={(event) => setBranch(event.target.value)}
        >
          <option value="">{t('Choose branch')}</option>
          {branches.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <Button
          size="sm"
          disabled={disabled || !branch || Boolean(git.files.length)}
          onClick={() => setConfirm({ action: 'switch', branch })}
        >
          {t('Switch checkout branch')}
        </Button>
        {git.remotes.length > 0 && (
          <>
            <select
              aria-label={t('Git remote')}
              className={inputClass}
              value={selectedRemote}
              onChange={(event) => setRemote(event.target.value)}
            >
              {git.remotes.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <div className="flex gap-1">
              <Button
                size="sm"
                className="flex-1"
                disabled={disabled || !selectedRemote || Boolean(git.files.length)}
                onClick={() => setConfirm({ action: 'pull', remote: selectedRemote })}
              >
                {t('Pull (fast-forward)')}
              </Button>
              <Button
                size="sm"
                className="flex-1"
                disabled={disabled || !selectedRemote}
                onClick={() => setConfirm({ action: 'push', remote: selectedRemote })}
              >
                {t('Push branch')}
              </Button>
            </div>
          </>
        )}
      </div>
      <div className="border-t border-line-control pt-2">
        <p className="mb-1 font-medium text-secondary">{t('Recent commits')}</p>
        <div className="max-h-44 overflow-y-auto">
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
            confirm.action === 'push'
              ? t('Push this branch?')
              : confirm.action === 'pull'
                ? t('Pull this branch?')
                : t('Switch checkout branch?')
          }
          description={
            confirm.action === 'push'
              ? t('This updates the selected remote branch. It does not force-push.')
              : confirm.action === 'pull'
                ? t('Only a clean fast-forward is allowed. No merge commit or rebase is created.')
                : t(
                    'Other tasks using this checkout will see the selected branch. Active work and dirty files block the switch.',
                  )
          }
          onConfirm={() => run(confirm)}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  )
}
