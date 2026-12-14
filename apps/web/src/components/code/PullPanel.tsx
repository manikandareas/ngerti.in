import { writeAccountStorage } from '../../app/accountStorage'
import { t } from '../../i18n'
import { AppAlertDialog } from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'

import { summary, copy, external, names, usePullAction } from './githubReview'

import type { ReviewProps as Props } from './githubReview'
import type { PrDetails } from '../../lib/projectGithub'

export function PullPanel(props: Props & { pr: PrDetails; updating: boolean }) {
  const { pr, onLink } = props
  const {
    key,
    reply,
    setReply,
    text,
    confirm,
    setConfirm,
    message,
    uncertain,
    setUncertain,
    change,
    caps,
    enabled,
    review,
    prepare,
    submit,
    waiting,
    target,
  } = usePullAction(props)

  return (
    <>
      <div className="grid min-w-0 gap-1">
        <p className="break-all">
          {pr.branch} <code title={pr.head}>{pr.head.slice(0, 10)}</code> → {pr.base}{' '}
          <code>{pr.baseCommit?.slice(0, 10)}</code>
        </p>
        <span>
          CI · {pr.ci} {pr.health && ` · ${pr.health.replaceAll('_', ' ')}`}
        </span>
        {pr.reviews?.map((row, i) => (
          <span key={i}>
            {row.user} · {row.state.toLowerCase().replaceAll('_', ' ')}
          </span>
        )) ?? t('Reviews unavailable')}
      </div>
      <details>
        <summary className={summary}>
          {t('Files')} · {pr.files?.length ?? '–'}
        </summary>
        {pr.files?.map((row) => (
          <details key={row.filename} className="min-w-0 border-t border-line-control py-1">
            <summary className="cursor-pointer break-all py-1">
              {row.filename} · +{row.additions} −{row.deletions} · {row.status}
            </summary>
            {row.patch && (
              <pre className="max-h-80 overflow-auto bg-state-selected p-2">{row.patch}</pre>
            )}
            {row.partial && <span>{t('Full patch available on GitHub')}</span>}
          </details>
        )) ?? t('Files unavailable')}
      </details>
      <details open={Boolean(pr.health)}>
        <summary className={summary}>{t('Checks and logs')}</summary>
        {pr.checks?.map((row) => (
          <div key={`${row.url}/${row.id}`} className="grid gap-1 py-1">
            <Button variant="plain" className={external} onClick={() => onLink(row.url)}>
              {row.name} · {row.status} ↗
            </Button>
            {row.summary && <p className={copy}>{row.summary}</p>}
          </div>
        )) ?? <p>{t('Checks unavailable')}</p>}
        {pr.checksPartial && <p>{t('Some check results are unavailable.')}</p>}
        {pr.runs?.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center justify-between gap-1 py-1">
            <Button variant="plain" className={external} onClick={() => onLink(row.url)}>
              {row.name} · {row.status} · {t('Logs')} ↗
            </Button>
            {caps.retry && row.status === 'failure' && (
              <Button
                variant="secondary"
                size="sm"
                disabled={!enabled}
                onClick={() => prepare({ kind: 'retry', runId: row.id, attempt: row.attempt })}
              >
                {names.retry}
              </Button>
            )}
          </div>
        )) ?? <p>{t('Workflow runs unavailable')}</p>}
      </details>
      <details open={Boolean(waiting?.length)}>
        <summary className={summary}>
          {t('Unresolved threads')} · {waiting?.length ?? '–'}
        </summary>
        {pr.threads?.threads.map((row, i) => (
          <div key={i} className="grid min-w-0 gap-1 border-t border-line-control py-2">
            <strong className="break-all">
              {row.path}
              {row.line ? `:${String(row.line)}` : ''}{' '}
              {row.isResolved ? t('Resolved') : row.isOutdated ? t('Outdated') : ''}
            </strong>
            {row.comments.map((c) => (
              <p key={c.id} className={copy}>
                <b>{c.author}</b> {c.body}
              </p>
            ))}
            {review && !row.isResolved && !row.isOutdated && row.comments[0]?.id && (
              <Button
                variant="secondary"
                size="sm"
                className="justify-self-start"
                onClick={() => setReply(row.comments[0].id)}
              >
                {names.reply}
              </Button>
            )}
          </div>
        )) ?? t('Review threads unavailable')}
        {pr.threads?.truncated && <span>{t('More threads on GitHub')}</span>}
      </details>
      {message && (
        <p role="status" className={copy}>
          {message}
        </p>
      )}
      {uncertain && (
        <div role="alert" className="grid gap-1 rounded-md border border-line-control p-2">
          {t(
            'An earlier action may have reached GitHub. Check the pull request before continuing.',
          )}
          <Button variant="secondary" size="sm" onClick={() => onLink(pr.url)}>
            {t('Open on GitHub')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              writeAccountStorage(`${key}.pending`, '')
              setUncertain(false)
            }}
          >
            {t('I checked the result')}
          </Button>
        </div>
      )}
      {pr.state === 'open' && (
        <>
          {caps.review && (
            <div className="grid gap-2 border-t border-line-control pt-3">
              <label className="grid gap-1">
                <b>{t('Publish on GitHub')}</b>
                {target && (
                  <span className="break-all">
                    {t('Replying to')} {target.path} · {target.line}
                  </span>
                )}
                <Textarea
                  rows={3}
                  maxLength={12000}
                  className="resize-y"
                  value={text}
                  onChange={(e) => change(e.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-1">
                {reply ? (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!review || !target || !text.trim()}
                      onClick={() => prepare({ kind: 'reply', text, commentId: reply })}
                    >
                      {names.reply}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setReply(undefined)}>
                      {t('Cancel reply')}
                    </Button>
                  </>
                ) : (
                  (['comment', 'request_changes', 'approve'] as const).map((kind) => (
                    <Button
                      variant="secondary"
                      key={kind}
                      size="sm"
                      disabled={!review || !text.trim()}
                      onClick={() => prepare({ kind, text })}
                    >
                      {names[kind]}
                    </Button>
                  ))
                )}
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-1">
            {caps.update && (
              <Button
                variant="secondary"
                size="sm"
                disabled={!enabled}
                onClick={() => prepare({ kind: 'update' })}
              >
                {names.update}
              </Button>
            )}
            {caps.merge && !pr.draft && (
              <Button
                variant="secondary"
                size="sm"
                disabled={!enabled}
                onClick={() => prepare({ kind: 'merge' })}
              >
                {names.merge}
              </Button>
            )}
            {caps.review && (
              <Button
                variant="secondary"
                size="sm"
                disabled={!enabled}
                onClick={() => prepare({ kind: 'close' })}
              >
                {names.close}
              </Button>
            )}
          </div>
        </>
      )}
      {confirm && (
        <AppAlertDialog
          open
          title={`${names[confirm.action.kind]} · GitHub`}
          confirmLabel={t('Confirm on GitHub')}
          destructive={['merge', 'close'].includes(confirm.action.kind)}
          onClose={() => setConfirm(undefined)}
          onConfirm={() => submit(confirm)}
          description={
            <span className="grid min-w-0 gap-2 break-all">
              <strong>
                {pr.remote} #{pr.number} · {pr.title}
              </strong>
              <span>
                {pr.branch} @ {confirm.head} → {confirm.base} @ {confirm.baseCommit}
              </span>
              {confirm.action.kind === 'reply' && (
                <span>
                  {target?.path} · {target?.line}
                </span>
              )}
              {confirm.action.kind === 'retry' && (
                <span>
                  {t('Workflow run')} #{confirm.action.runId} · {confirm.action.attempt}
                </span>
              )}
              {'text' in confirm.action && (
                <span className="max-h-52 overflow-auto whitespace-pre-wrap">
                  {confirm.action.text}
                </span>
              )}
            </span>
          }
        />
      )}
    </>
  )
}
