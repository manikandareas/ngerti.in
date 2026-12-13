import { ArrowUpRight, FileDiff, Pause, Play, Square, UserRoundCheck } from '../code/icons'
import { useState } from 'react'
import { t } from '../../i18n'
import { IconButton } from '../ui/icon-button'

const names = {
  queued: t('Queued'),
  preparing: t('Preparing'),
  working: t('Working'),
  needs_input: t('Needs input'),
  stopped: t('Stopped'),
  failed: t('Failed'),
  ready: t('Ready for review'),
  done: t('Done'),
  idle: t('Idle'),
  waiting: t('Waiting'),
}
const reviews = {
  watching: t('Waiting for changes'),
  reviewing: t('Reviewing'),
  paused: t('Review paused'),
  blocked: t('Review needs you'),
  cancelled: t('Review cancelled'),
  taken_over: t('You took over'),
  done: t('Review complete'),
}

export type Work = {
  id: string
  sessionId: string
  sourceId: string
  mode: 'flow' | 'code'
  title: string
  at: string
  status: keyof typeof names
  runId?: string
  canAnswer?: boolean
  questionIds?: string[]
  summary?: string
  review?: {
    criteria: string[]
    state: keyof typeof reviews
    version: number
    outcome?: string
    feedback?: string
  }
}
export function WorkCard({
  work,
  onOpen,
  control,
}: {
  work: Work
  onOpen: (diff: boolean) => void
  control: (action: string) => Promise<void>
}) {
  const [updating, setUpdating] = useState(false)
  const review = work.review
  const change = async (action: string) => {
    if (updating) return
    setUpdating(true)
    try {
      await control(action)
    } finally {
      setUpdating(false)
    }
  }
  const openLabel = work.mode === 'code' ? t('Open in Code') : t('Open task')

  return (
    <article className="flex min-w-0 flex-col gap-1 rounded-xl border border-line-subtle bg-surface px-3 py-2 text-[13px]">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <button
          type="button"
          onClick={() => onOpen(false)}
          className="flex min-w-0 flex-1 items-center gap-1 text-left font-medium text-main hover:underline"
          title={openLabel}
        >
          <span className="truncate">{work.title || t('Untitled task')}</span>
          <ArrowUpRight size={13} className="shrink-0 text-tertiary" />
        </button>
        <span className="text-xs text-secondary" role="status">
          {names[work.status]}
        </span>
      </div>
      {work.summary && (
        <p className="line-clamp-3 whitespace-pre-wrap break-words text-secondary">
          {work.summary}
        </p>
      )}
      {review && (
        <details className="text-xs text-secondary">
          <summary className="cursor-pointer">{reviews[review.state]}</summary>
          <ul className="list-disc space-y-1 py-2 pl-5">
            {review.criteria.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
          {(review.outcome || review.feedback) && (
            <p className="pb-1">{review.outcome || review.feedback}</p>
          )}
          {!['cancelled', 'taken_over', 'done'].includes(review.state) && (
            <div className="flex gap-1">
              {['paused', 'blocked'].includes(review.state) ? (
                <IconButton
                  disabled={updating}
                  label={t('Resume review')}
                  icon={<Play />}
                  onClick={() => void change('resume')}
                />
              ) : (
                <IconButton
                  disabled={updating}
                  label={t('Pause review')}
                  icon={<Pause />}
                  onClick={() => void change('pause')}
                />
              )}
              <IconButton
                disabled={updating}
                label={t('Take over review')}
                icon={<UserRoundCheck />}
                onClick={() => void change('take_over')}
              />
              <IconButton
                disabled={updating}
                label={t('Cancel review')}
                icon={<Square />}
                onClick={() => void change('cancel')}
              />
            </div>
          )}
        </details>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs font-medium text-primary">
        {work.mode === 'code' && work.runId && (
          <button
            type="button"
            className="flex items-center gap-1 hover:underline"
            onClick={() => onOpen(true)}
          >
            <FileDiff size={13} />
            {t('View changes')}
          </button>
        )}
        <button type="button" className="hover:underline" onClick={() => onOpen(false)}>
          {openLabel}
        </button>
      </div>
    </article>
  )
}

export function LinkedTasks({
  rows,
  more,
}: {
  rows: { key: string; node: React.ReactNode }[]
  more: React.ReactNode
}) {
  if (!rows.length && !more) return null

  return (
    <details className="max-h-[35%] overflow-y-auto border-b border-line-subtle pb-1">
      <summary className="cursor-pointer px-4 py-1.5 text-xs text-secondary">
        {t('Linked tasks')} · {rows.length}
      </summary>
      {rows.map((row) => (
        <div key={row.key}>{row.node}</div>
      ))}
      {more}
    </details>
  )
}
