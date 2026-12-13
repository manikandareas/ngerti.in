import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { atlasErrorInfo } from '../../../host/atlas/error'
import { t } from '../../i18n'
import {
  applyAttempt,
  previewAttempt,
  comparisonKey,
  startAttempt,
} from '../../lib/projectAttempts'
import { queryKeys } from '../../lib/query/keys'
import { useAgentSessions } from '../sidebar/agentSessions'
import { AppAlertDialog } from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'
import type { AttemptChild, ApplyPreview, Attempts } from '../../lib/projectAttempts'
import type { AttemptsProps } from './CodeAttempts'

type Review = { child: AttemptChild; repository?: string; preview: ApplyPreview }
const states = {
  started: t('Accepted'),
  queued: t('Queued'),
  ready: t('Ready to start'),
  failed: t('Preparation failed'),
  preparing: t('Preparing'),
  unconfirmed: t('Check the existing run'),
  unavailable: t('Unavailable'),
}

function attemptStatus(child: AttemptChild) {
  if (child.outcome === 'stopped') return t('Stopped')
  if (child.outcome === 'failed') return t('Run failed')
  if (child.result) return t('Response available')
  if (child.outcome === 'completed') return t('Completed')

  return states[child.state]
}

export function Results({
  teamId,
  projectId,
  sessionId,
  open,
  side,
  group,
}: AttemptsProps & { group: Attempts }) {
  const client = useQueryClient()
  const sessions = useAgentSessions(teamId, false)
  const [retry, setRetry] = useState<AttemptChild>()
  const [review, setReview] = useState<Review>()
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const refresh = () => {
    void client.invalidateQueries({ queryKey: comparisonKey(teamId, projectId) })
    void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
  }
  const run = async (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (reason) {
      setError(atlasErrorInfo(reason).message)
    } finally {
      setBusy(false)
      refresh()
    }
  }
  const inspect = (child: AttemptChild, repository?: string) =>
    run(async () => {
      setReview(undefined)
      const preview = await previewAttempt(teamId, projectId, group.id, child.sessionId, repository)

      setReview({ preview, child, repository })
    })
  const apply = (item: Review) =>
    run(async () => {
      if (!item.preview.operationId) return
      await applyAttempt(
        teamId,
        projectId,
        group.id,
        item.child.sessionId,
        item.preview.operationId,
        item.repository,
      )
      setReview(undefined)
      setNotice(t('Applied to the project folder. Staging was preserved.'))
      void client.invalidateQueries({ queryKey: ['project-workspace', teamId] })
      toast.success(t('Changes applied'))
    })

  return (
    <>
      <p className="line-clamp-4 whitespace-pre-wrap break-words">{group.prompt}</p>
      <div className="flex flex-wrap gap-2">
        {group.bases.map((base) => (
          <code title={base.commit} key={base.repository ?? ''}>
            {base.repository} @ {base.commit.slice(0, 10)}
          </code>
        ))}
      </div>
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr))]">
        {group.children.map((child) => {
          const task = sessions.data?.find((row) => row.sessionId === child.sessionId)
          const status = task?.inputRequests?.length
            ? t('Needs input')
            : task?.activeRun
              ? t('Working')
              : attemptStatus(child)

          return (
            <section
              key={child.sessionId}
              className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-line-control p-3"
            >
              <b className="break-words text-sm text-main">{child.model}</b>
              <span className="truncate" title={child.providerConnectionId ?? child.runtimeId}>
                {task?.runtimeLabel ?? child.agentRuntime} ·{' '}
                {child.providerConnectionId
                  ? t('API key') + ' · ' + child.providerConnectionId.slice(-6)
                  : t('Signed-in account')}
              </span>
              <span>
                {status} {child.settings.effort && ' · ' + child.settings.effort}
              </span>
              {child.checkout && (
                <span className="truncate text-tertiary" title={child.checkout}>
                  {child.checkout}
                </span>
              )}
              {child.result && (
                <p className="max-h-60 overflow-auto whitespace-pre-wrap break-words py-2 text-main">
                  {child.result}
                </p>
              )}
              <div className="mt-auto flex flex-wrap gap-1 pt-1">
                {child.exists && child.sessionId !== sessionId && (
                  <>
                    <Button variant="secondary" size="sm" onClick={() => open(child.sessionId)}>
                      {t('Open task')}
                    </Button>
                    {!!side && (
                      <Button variant="ghost" size="sm" onClick={() => side(child.sessionId)}>
                        {t('Open beside')}
                      </Button>
                    )}
                  </>
                )}
                {child.retryable && (
                  <Button size="sm" disabled={busy} onClick={() => setRetry(child)}>
                    {child.state === 'ready' ? t('Start') : t('Retry this attempt')}
                  </Button>
                )}
                {child.exists &&
                  !task?.activeRun &&
                  child.result &&
                  group.bases.map((base) => (
                    <Button
                      variant="secondary"
                      size="sm"
                      key={base.repository ?? ''}
                      disabled={busy}
                      onClick={() => void inspect(child, base.repository)}
                    >
                      {t('Review changes')} {base.repository}
                    </Button>
                  ))}
              </div>
            </section>
          )
        })}
      </div>
      {busy && <p role="status">{t('Checking workspace…')}</p>}
      {error && (
        <p role="alert" className="text-status-danger">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {retry && (
        <AppAlertDialog
          open
          title={t('Run this attempt?')}
          confirmLabel={t('Start attempt')}
          description={
            <span className="grid gap-2 break-words">
              <strong>
                {retry.model} · {retry.agentRuntime}
              </strong>
              {group.prompt}
              <span>
                {t('Only this attempt will run. Its selected connection may incur charges.')}
              </span>
            </span>
          }
          onClose={() => setRetry(undefined)}
          onConfirm={() =>
            run(async () => {
              await startAttempt(teamId, projectId, group.id, retry.sessionId)
            })
          }
        />
      )}
      {review && (
        <div className="grid min-w-0 grid-cols-1 gap-2 rounded-md border border-line-control p-2">
          <strong>
            {review.child.model} → {review.repository ?? t('Project folder')}
          </strong>
          <span className="break-all">{review.preview.path}</span>
          {review.preview.patch ? (
            <pre className="max-h-96 overflow-auto rounded-md bg-state-selected p-2 text-main">
              {review.preview.patch}
            </pre>
          ) : (
            t('No changes to apply.')
          )}
          <div className="flex flex-wrap justify-end gap-1">
            <Button variant="ghost" size="sm" onClick={() => setReview(undefined)}>
              {t('Dismiss')}
            </Button>
            {review.preview.operationId && (
              <Button size="sm" disabled={busy} onClick={() => setConfirm(true)}>
                {t('Apply reviewed changes')}
              </Button>
            )}
          </div>
        </div>
      )}
      {review && confirm && (
        <AppAlertDialog
          open
          title={t('Apply this patch to the project?')}
          confirmLabel={t('Apply changes')}
          description={
            <span className="grid gap-2 break-all">
              {review.child.model} → {review.preview.path}
              <span>
                {t('Only the reviewed files will change. Your branch and staging stay in place.')}
              </span>
            </span>
          }
          onClose={() => setConfirm(false)}
          onConfirm={() => apply(review)}
        />
      )}
    </>
  )
}
