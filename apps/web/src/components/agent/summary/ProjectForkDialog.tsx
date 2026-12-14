import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { t } from '../../../i18n'
import { projectCheckoutOptions } from '../../../lib/projectRegistry'
import { createWorkspaceFork } from '../../../lib/projectWorkspace'
import { queryKeys } from '../../../lib/query/keys'
import { applyChange } from '../../channels/agentChanges'
import { Modal } from '../../Modal'
import { Button } from '../../ui/button'
import { AppSelect } from '../../ui/select'
import { RepositoryBaseRefs } from '../panel/ProjectCheckoutControl'

import type { ProjectForkSelection } from '../../../lib/projectWorkspace'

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
          <AppSelect
            size="sm"
            className="min-w-0"
            ariaLabel={t('Fork workspace')}
            disabled={attempted || query.isPending}
            value={selected.mode}
            onValueChange={(next) => {
              const mode = next as 'same' | 'worktree' | 'existing'

              setSelection(mode === 'existing' ? { mode, path: existing[0].path } : { mode })
            }}
            options={[
              { value: 'same', label: t('Same checkout') },
              { value: 'worktree', label: t('New worktree'), disabled: !query.data?.canWorktree },
              { value: 'existing', label: t('Existing checkout'), disabled: !existing.length },
            ]}
          />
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
              <AppSelect
                size="sm"
                className="min-w-0"
                ariaLabel={t('Fork base reference')}
                disabled={attempted}
                value={selected.baseRef ?? ''}
                onValueChange={(next) =>
                  setSelection({ mode: 'worktree', baseRef: next || undefined })
                }
                options={[
                  { value: '', label: t('Source checkout commit') },
                  ...(query.data?.refs ?? []).map((ref) => ({
                    value: ref,
                    label: ref.replace(/^refs\/(heads|remotes|tags)\//, ''),
                  })),
                ]}
              />
              <span className="text-xs text-tertiary">
                {t('Uncommitted files are not copied to a new worktree.')}
              </span>
            </label>
          )
        )}
        {selected.mode === 'existing' && (
          <AppSelect
            size="sm"
            className="min-w-0"
            ariaLabel={t('Fork existing checkout')}
            disabled={attempted}
            value={selected.path}
            onValueChange={(next) => setSelection({ mode: 'existing', path: next })}
            options={existing.map((row) => ({
              value: row.path,
              label: row.branch?.replace(/^refs\/heads\//, '') || row.path,
            }))}
          />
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
