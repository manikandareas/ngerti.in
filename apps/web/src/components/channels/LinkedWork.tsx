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
import { CornerUpLeft, LoaderCircle, CircleCheck, CircleHelp } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { t } from '../../i18n'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'

import { active, needsYou, reviews, statusTone, workNote, workStatusNames } from './linkedWorkModel'

import type { Work } from './linkedWorkModel'

export function WorkCard({
  work,
  onOpen,
  onReply,
  control,
}: {
  work: Work
  onOpen: (diff: boolean) => void
  onReply?: () => void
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

  if (work.mode === 'flow')
    return (
      <FlowCard
        work={work}
        onOpen={() => onOpen(false)}
        onReply={onReply}
        onStop={() => void change('stop')}
        updating={updating}
      />
    )
  const title = work.title || t('Untitled task')
  const canReview = review && !['cancelled', 'taken_over', 'done'].includes(review.state)
  const canResume = review && ['paused', 'blocked'].includes(review.state)
  const openTitle = `${t('Open in Code')} · ${title}`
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
            <Code size={15} className="shrink-0 text-link" />
            <span className="truncate font-medium text-main">{title}</span>
            <ArrowUpRight size={12} className="shrink-0 text-tertiary group-hover/work:text-main" />
          </button>
          <span role="status" className="flex shrink-0 items-center gap-1.5 px-1.5">
            <span
              aria-hidden
              className={`size-1.5 rounded-full bg-current ${review?.state === 'blocked' ? 'text-warning' : statusTone[work.status]}`}
            />
            {review?.state === 'blocked' ? reviews.blocked : workStatusNames[work.status]}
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

function WorkIcon({ work }: { work: Work }) {
  if (active.has(work.status))
    return <LoaderCircle aria-hidden size={17} className="motion-safe:animate-spin" />
  if (work.status === 'done') return <CircleCheck aria-hidden size={17} />

  return needsYou(work) ? <CircleHelp aria-hidden size={17} /> : <ListTree aria-hidden size={17} />
}

// A concise Bot reply may omit details from a revision. Keep the verified
// user-facing report accessible on the same card, even in a narrow chat.
function FlowSummary({ summary }: { summary: string }) {
  const content = useRef<HTMLParagraphElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [clipped, setClipped] = useState(false)

  useLayoutEffect(() => {
    const node = content.current

    if (!node || expanded) return
    const measure = () => setClipped(node.scrollHeight > node.clientHeight)

    measure()
    const observer = new ResizeObserver(measure)

    observer.observe(node)

    return () => observer.disconnect()
  }, [summary, expanded])

  return (
    <div className="mt-2 pl-[27px] leading-5 text-secondary">
      <p
        ref={content}
        className={`whitespace-pre-wrap break-words ${expanded ? '' : 'line-clamp-3'}`}
      >
        {summary}
      </p>
      {(clipped || expanded) && (
        <button
          type="button"
          className="rounded text-xs font-medium text-main hover:underline focus-visible:outline-2 focus-visible:outline-line-focus"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? t('Show less') : t('Show more')}
        </button>
      )}
    </div>
  )
}

function FlowCard({
  work,
  onOpen,
  onReply,
  onStop,
  updating,
}: {
  work: Work
  onOpen: () => void
  onReply?: () => void
  onStop: () => void
  updating: boolean
}) {
  const title = work.title || t('Untitled task')
  const button =
    'inline-flex min-h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-secondary hover:bg-state-hover hover:text-main focus-visible:outline-2 focus-visible:outline-line-focus'
  const note = workNote(work)

  return (
    <article
      className="mx-auto w-full max-w-md rounded-xl border border-line-control/70 bg-main px-3.5 py-3 text-[13px] text-main"
      aria-label={title}
    >
      <button
        type="button"
        className="flex w-full items-start gap-2.5 rounded-md text-left focus-visible:outline-2 focus-visible:outline-line-focus"
        onClick={onOpen}
        aria-label={`${t('Open task')} · ${title}`}
      >
        <span className={`mt-0.5 shrink-0 ${statusTone[work.status]}`}>
          <WorkIcon work={work} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-medium break-words">{title}</span>
          <span
            className={`mt-0.5 flex flex-wrap gap-x-2 text-xs ${statusTone[work.status]}`}
            role="status"
          >
            {updating ? workStatusNames.stopping : workStatusNames[work.status]}
            {note && <span className="text-tertiary">{note}</span>}
          </span>
        </span>
        <ArrowUpRight size={15} className="mt-0.5 shrink-0 text-tertiary" />
      </button>
      {work.summary && !work.revisionPending && (
        <FlowSummary key={work.summary} summary={work.summary} />
      )}
      <div className="mt-2 flex flex-wrap items-center gap-0.5 pl-[19px]">
        <button type="button" onClick={onOpen} className={button}>
          {t('Open')}
        </button>
        {onReply && (
          <button type="button" onClick={onReply} className={button}>
            <CornerUpLeft size={13} />
            {t('Reply')}
          </button>
        )}
        {work.canStop && (
          <button
            type="button"
            className={`${button} ml-auto disabled:opacity-60`}
            onClick={onStop}
            disabled={updating}
          >
            <Square size={11} />
            {t('Stop this run')}
          </button>
        )}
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
        {more ? '+' : ''}
      </summary>
      {rows.map((row) => (
        <div key={row.key}>{row.node}</div>
      ))}
      {more}
    </details>
  )
}
