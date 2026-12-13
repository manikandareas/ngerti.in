import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { atlasErrorInfo } from '../../../host/atlas/error'
import { useCodeHost } from '../../app/workspace/code/CodeContext'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import {
  applyHistory,
  previewHistory,
  workspaceHistory,
  workspaceQueryKey,
} from '../../lib/projectWorkspace'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'
import { unsavedCodeFiles } from './unsavedCodeFiles'
import type { HistoryMode, HistoryOperation } from '../../lib/projectWorkspace'

type Props = { teamId: string; sessionId: string }
const label = (mode: HistoryMode) =>
  ({
    conversation: t('Rewind conversation'),
    files: t('Rewind conversation and files'),
    fresh: t('New session'),
    restart: t('Restart with history'),
  })[mode]

export function CodeHistory({ teamId, sessionId }: Props) {
  const query = useQuery({
    queryKey: [...workspaceQueryKey(teamId, sessionId), 'history'],
    queryFn: () => workspaceHistory(teamId, sessionId),
    retry: false,
  })

  return (
    <div className="grid min-w-0 gap-3 text-xs">
      <h3 className="text-sm font-medium text-main">{t('Session history')}</h3>
      <p>
        {t(
          'Keep this task, its connection, checkout and readable history. Start with an empty context or carry recent messages into a new session.',
        )}
      </p>
      {query.isError ? (
        <p role="alert">{atlasErrorInfo(query.error).message}</p>
      ) : query.data ? (
        <HistoryActions
          key={query.data.pending?.operationId ?? 'session'}
          teamId={teamId}
          sessionId={sessionId}
          pending={query.data.pending}
        />
      ) : null}
      {query.data?.recent.map((row) => (
        <div key={row.operationId} className="grid gap-1 border-t border-line-control py-2">
          <span className="text-main">
            {label(row.mode)} · {row.state === 'complete' ? t('Completed') : t('Rolled back')}
          </span>
          <span>{new Date(row.changedAt ?? row.createdAt).toLocaleString()}</span>
          <HistoryScope row={row} />
        </div>
      ))}
    </div>
  )
}

function HistoryScope({ row }: { row: HistoryOperation }) {
  return (
    <div className="grid min-w-0 gap-1">
      {row.mode !== 'restart' && (
        <p>
          {row.turns} {t('turns excluded from future context')}
        </p>
      )}
      {row.repositories.map((repo) => (
        <details open={row.state === 'preview'} key={repo.repository ?? '.'}>
          <summary className="cursor-pointer truncate text-main">
            {repo.repository ?? t('Repository')} · {repo.files.length} {t('files')}
            {repo.stagingChanges ? ' · ' + t('Staging changes') : ''}
          </summary>
          <div className="max-h-44 overflow-auto">
            {repo.files.map((path) => (
              <div key={path} className="break-all py-0.5 font-mono">
                {path}
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  )
}

export function HistoryActions({
  teamId,
  sessionId,
  messageId,
  text,
  pending,
  onDone,
}: Props & {
  messageId?: string
  text?: string
  pending?: HistoryOperation | null
  onDone?: () => void
}) {
  const code = useCodeHost()
  const client = useQueryClient()
  const [review, setReview] = useState<HistoryOperation | undefined>(pending ?? undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])
  const preview = async (mode: HistoryMode) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setReview(await previewHistory(teamId, sessionId, mode, messageId))
    } catch (reason) {
      setError(atlasErrorInfo(reason).message)
    } finally {
      setBusy(false)
    }
  }
  const apply = async () => {
    if (!review || busy) return
    if (
      review.mode === 'files' &&
      !pending &&
      !uncertain &&
      [...unsavedCodeFiles.keys()].some((key) => key.includes(sessionId))
    ) {
      setError(t('Save or discard unsaved edits in this task first.'))

      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await applyHistory(teamId, sessionId, review.operationId)

      if (result.state === 'complete') {
        if (mounted.current && text && code?.attachToDraft?.(text))
          toast.success(t('Rewound. Review your edited message before sending.'))
        else toast.success(t('Session updated'))
      } else toast.success(t('Files recovered. The conversation was kept.'))
      setReview(undefined)
      setUncertain(false)
      onDone?.()
    } catch (reason) {
      const info = atlasErrorInfo(reason)

      setError(info.message)
      setUncertain(
        !info.code ||
          [
            'project_history_recovery',
            'project_operation_unknown',
            'project_computer_unavailable',
            'timeout',
          ].includes(info.code),
      )
    } finally {
      setBusy(false)
      void client.invalidateQueries({ queryKey: workspaceQueryKey(teamId, sessionId) })
      void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
    }
  }

  return (
    <div className="grid w-full min-w-0 gap-2 rounded-lg bg-surface px-2 py-2 text-left text-xs text-secondary">
      {review ? (
        <>
          <strong className="text-main">{label(review.mode)}</strong>
          {pending && (
            <p role="status">
              {t('Sending is paused. Check the previous operation before continuing.')}
            </p>
          )}
          <HistoryScope row={review} />
          <p>
            {review.mode === 'files'
              ? t(
                  'Restores the listed paths and index entries. Check for edits made by other people or tools during the same turns.',
                )
              : t('Files and staging stay unchanged.')}
          </p>
          <p>
            {t(
              'Commits, published changes and external messages remain. Earlier turns stay readable.',
            )}
          </p>
          {messageId && <p>{t('The replacement goes to your draft for review.')}</p>}
          <div className="flex flex-wrap justify-end gap-1">
            {!pending && !uncertain && (
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setReview(undefined)
                  setError('')
                }}
              >
                {t('Back')}
              </Button>
            )}
            <Button type="button" size="sm" disabled={busy} onClick={() => void apply()}>
              {pending || uncertain ? t('Check recovery') : t('Confirm')}
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {(messageId ? (['conversation', 'files'] as const) : (['fresh', 'restart'] as const)).map(
            (mode) => (
              <Button
                key={mode}
                size="sm"
                variant="secondary"
                type="button"
                disabled={busy}
                onClick={() => void preview(mode)}
              >
                {label(mode)}
              </Button>
            ),
          )}
        </div>
      )}
      {busy && <p role="status">{t('Checking the task and its checkout…')}</p>}
      {error && (
        <p role="alert" className="break-words text-status-danger">
          {error}
        </p>
      )}
    </div>
  )
}
