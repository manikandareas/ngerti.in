import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { t } from '../../../i18n'
import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { projectCheckoutOptions } from '../../../lib/projectRegistry'
import { createWorkspaceFork } from '../../../lib/projectWorkspace'
import { queryKeys } from '../../../lib/query/keys'
import { applyChange } from '../../channels/agentChanges'
import { Modal } from '../../Modal'
import { Button } from '../../ui/button'
import { RepositoryBaseRefs } from '../panel/ProjectCheckoutControl'
import type { ProjectForkSelection } from '../../../lib/projectWorkspace'

const selectClass = 'w-full rounded-md border border-line-control bg-surface px-2 py-1.5 text-sm'

export function ProjectForkDialog({
  teamId,
  sessionId,
  projectId,
  path,
  kind,
  quote,
  onClose,
  onOpen,
}: {
  teamId: string
  sessionId: string
  projectId: string
  path: string
  kind: 'fork' | 'side-chat'
  quote?: string
  onClose: () => void
  onOpen: (sessionId: string) => void
}) {
  const client = useQueryClient()
  const [forkSessionId] = useState(() => crypto.randomUUID())
  const [selection, setSelection] = useState<ProjectForkSelection>({
    mode: kind === 'side-chat' ? 'worktree' : 'same',
  })
  const [busy, setBusy] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [error, setError] = useState('')
  const query = useQuery({
    queryKey: ['project-checkouts', teamId, projectId],
    queryFn: () => projectCheckoutOptions(teamId, projectId),
    retry: false,
  })
  const existing =
    query.data?.worktrees.filter((row) => !row.unavailable && row.path !== path) ?? []
  const selected =
    selection.mode === 'worktree' && query.data && !query.data.canWorktree
      ? { mode: 'same' as const }
      : selection
  const create = async () => {
    setBusy(true)
    setAttempted(true)
    setError('')
    try {
      const result = await createWorkspaceFork(teamId, sessionId, {
        forkSessionId,
        kind,
        selection: selected,
        ...(quote ? { selectionOnly: true } : {}),
        retrySetup: attempted,
      })

      await client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
      applyChange(client, { teamId, sessionId })
      applyChange(client, { teamId, sessionId: result.sessionId })
      onClose()
      onOpen(result.sessionId)
    } catch (err) {
      setError(atlasErrorInfo(err).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      title={kind === 'side-chat' ? t('Open side chat') : t('Fork task')}
      onClose={() => {
        if (!busy) onClose()
      }}
      width={480}
    >
      <div className="grid gap-3 p-4 text-sm">
        <p className="text-secondary">
          {quote
            ? t('Only the selected text is added to the new draft. You can edit it before sending.')
            : t(
                'Start a separate task with recent conversation text. Native sessions, approvals, attachments and tools are not copied. The original task and its history stay unchanged.',
              )}
        </p>
        {quote && (
          <blockquote className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words border-l border-line-control pl-2 text-xs">
            {quote}
          </blockquote>
        )}
        <label className="grid gap-1">
          {t('Workspace')}
          <select
            className={selectClass}
            aria-label={t('Fork workspace')}
            disabled={attempted || query.isPending}
            value={selected.mode}
            onChange={(event) => {
              const mode = event.target.value as 'same' | 'worktree' | 'existing'

              setSelection(mode === 'existing' ? { mode, path: existing[0]!.path } : { mode })
            }}
          >
            <option value="same">{t('Same checkout')}</option>
            <option value="worktree" disabled={!query.data?.canWorktree}>
              {t('New worktree')}
            </option>
            <option value="existing" disabled={!existing.length}>
              {t('Existing checkout')}
            </option>
          </select>
        </label>
        {selected.mode === 'worktree' && query.data?.repositories?.length ? (
          <RepositoryBaseRefs
            repositories={query.data.repositories}
            baseRefs={selected.baseRefs}
            disabled={attempted}
            defaultLabel={t('Source checkout commit')}
            onChange={(baseRefs) => setSelection({ mode: 'worktree', baseRefs })}
          />
        ) : (
          selected.mode === 'worktree' && (
            <label className="grid gap-1">
              {t('Base reference')}
              <select
                aria-label={t('Fork base reference')}
                className={selectClass}
                disabled={attempted}
                value={selected.baseRef ?? ''}
                onChange={(event) =>
                  setSelection({ mode: 'worktree', baseRef: event.target.value || undefined })
                }
              >
                <option value="">{t('Source checkout commit')}</option>
                {query.data?.refs.map((ref) => (
                  <option key={ref} value={ref}>
                    {ref.replace(/^refs\/(heads|remotes|tags)\//, '')}
                  </option>
                ))}
              </select>
              <span className="text-xs text-tertiary">
                {t('Uncommitted files are not copied to a new worktree.')}
              </span>
            </label>
          )
        )}
        {selected.mode === 'existing' && (
          <select
            aria-label={t('Fork existing checkout')}
            className={selectClass}
            disabled={attempted}
            value={selected.path}
            onChange={(event) => setSelection({ mode: 'existing', path: event.target.value })}
          >
            {existing.map((row) => (
              <option key={row.path} value={row.path}>
                {row.branch?.replace(/^refs\/heads\//, '') || row.path}
              </option>
            ))}
          </select>
        )}
        {selected.mode !== 'worktree' && (
          <p className="text-xs text-secondary">
            {t('Tasks sharing a checkout cannot edit it concurrently.')}
          </p>
        )}
        {query.isError && <p className="text-secondary">{t('Checkout information unavailable')}</p>}
        {error && (
          <p role="alert" className="text-status-danger">
            {error}
          </p>
        )}
        <Button disabled={busy || query.isPending || query.isError} onClick={() => void create()}>
          {busy
            ? t('Preparing task…')
            : attempted
              ? t('Retry fork')
              : kind === 'side-chat'
                ? t('Create side chat')
                : t('Create fork')}
        </Button>
      </div>
    </Modal>
  )
}
