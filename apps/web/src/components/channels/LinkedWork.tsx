import {
  ArrowUpRight,
  MoreHorizontal,
  Code,
  ListTree,
  FileDiff,
  Pause,
  Play,
  Square,
  UserRoundCheck,
} from '../code/icons'
import { useState } from 'react'
import { t } from '../../i18n'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'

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
const statusTone: Record<keyof typeof names, string> = {
  queued: 'text-tertiary',
  preparing: 'text-link',
  working: 'text-link',
  needs_input: 'text-warning',
  stopped: 'text-tertiary',
  failed: 'text-status-danger',
  ready: 'text-success',
  done: 'text-success',
  idle: 'text-tertiary',
  waiting: 'text-warning',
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

  const title = work.title || t('Untitled task')
  const Icon = work.mode === 'code' ? Code : ListTree
  const canReview = review && !['cancelled', 'taken_over', 'done'].includes(review.state)
  const canResume = review && ['paused', 'blocked'].includes(review.state)
  const openTitle = `${openLabel} · ${title}`
  const actionClass =
    'grid size-7 shrink-0 place-items-center rounded text-secondary transition-colors hover:bg-state-hover hover:text-main focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-line-focus'

  return (
    <article className="min-w-0 text-[12px] text-secondary">
      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-surface-sunken" />
        <div className="cb-px-tile flex min-w-0 max-w-full items-center px-1 sm:max-w-[85%]">
          <button
            type="button"
            onClick={() => onOpen(false)}
            className="group/work flex min-w-0 items-center gap-1.5 rounded px-2 py-1.5 text-left transition-colors hover:bg-state-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-line-focus"
            title={openTitle}
            aria-label={openTitle}
          >
            <Icon size={15} className="shrink-0 text-link" />
            <span className="truncate font-medium text-main">{title}</span>
            <ArrowUpRight size={12} className="shrink-0 text-tertiary group-hover/work:text-main" />
          </button>
          <span role="status" className="flex shrink-0 items-center gap-1.5 px-1.5">
            <span
              aria-hidden
              className={`size-1.5 rounded-full bg-current ${review?.state === 'blocked' ? 'text-warning' : statusTone[work.status]}`}
            />
            {review?.state === 'blocked' ? reviews.blocked : names[work.status]}
          </span>
          {work.mode === 'code' && work.runId && (
            <button
              type="button"
              className={actionClass}
              title={t('View changes')}
              aria-label={t('View changes')}
              onClick={() => onOpen(true)}
            >
              <FileDiff size={14} />
            </button>
          )}
          {canReview && (
            <Menu>
              <MenuTrigger
                className={actionClass}
                disabled={updating}
                aria-label={reviews[review.state]}
                title={reviews[review.state]}
              >
                <MoreHorizontal size={15} />
              </MenuTrigger>
              <MenuContent align="end">
                <MenuItem
                  icon={canResume ? <Play /> : <Pause />}
                  onClick={() => void change(canResume ? 'resume' : 'pause')}
                >
                  {canResume ? t('Resume review') : t('Pause review')}
                </MenuItem>
                <MenuItem icon={<UserRoundCheck />} onClick={() => void change('take_over')}>
                  {t('Take over review')}
                </MenuItem>
                <MenuItem destructive icon={<Square />} onClick={() => void change('cancel')}>
                  {t('Cancel review')}
                </MenuItem>
              </MenuContent>
            </Menu>
          )}
        </div>
        <span className="h-px flex-1 bg-surface-sunken" />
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
