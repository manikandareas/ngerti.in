import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'
import { AgentAvatar } from '../agent/AgentAvatar'
import { MoreHorizontal, FileDiff, Pause, Play, Square, UserRoundCheck } from '../code/icons'
import { PX_REPLY, PX_STOP } from '../ui/chatGlyphs'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'
import { PixelIcon } from '../ui/PixelIcon'

import { active, reviews, statusTone, workNote, workStatusNames } from './linkedWorkModel'

import type { Work } from './linkedWorkModel'
import type { ChannelAgent } from '../../api'
import type { CSSProperties } from 'react'

const taskGlyph = [
  '.#####....',
  '#......###',
  '#.......##',
  '#......#.#',
  '#.....#...',
  '#....#..#.',
  '#.......#.',
  '.##..###..',
  '..#.#.....',
  '..##......',
]
const codeGlyph = [
  '.....#....',
  '..#..#.#..',
  '.#..#...#.',
  '#...#....#',
  '.#..#...#.',
  '..#.#..#..',
  '...#......',
]

export function WorkCard({
  work,
  agent,
  onOpen,
  onReply,
  control,
}: {
  work: Work
  agent?: ChannelAgent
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

  const title = work.title || t('Untitled task')
  const canReview = review && !['cancelled', 'taken_over', 'done'].includes(review.state)
  const canResume = review && ['paused', 'blocked'].includes(review.state)
  const flow = work.mode === 'flow'
  const handoff = work.handoff
  const openTitle = `${flow || handoff ? t('Open task') : t('Open in Code')} · ${title}`
  const status = flow && updating ? 'stopping' : work.status
  const blocked = review?.state === 'blocked'
  const statusLabel = blocked ? reviews.blocked : workStatusNames[status]
  const note = flow ? workNote(work) : null
  const actionClass =
    'grid size-7 shrink-0 place-items-center rounded text-secondary transition-colors hover:bg-state-hover hover:text-main focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-line-focus'

  return (
    <article aria-label={title} className="min-w-0 text-[13px] text-secondary">
      {handoff && <HandoffReply agent={agent} work={work} handoff={handoff} />}
      <div className={handoff ? 'ml-11 flex min-w-0 items-start pt-1' : 'flex items-center gap-3'}>
        {handoff ? (
          <span
            aria-hidden
            className="mr-1 h-4 w-3 shrink-0 rounded-bl-lg border-b-[1.5px] border-l-[1.5px] border-line-control"
          />
        ) : (
          <span className="h-px flex-1 bg-surface-sunken" />
        )}
        <div className={handoff ? 'min-w-0 max-w-full' : 'min-w-0 max-w-full sm:max-w-[85%]'}>
          <div className="flex items-center gap-x-1">
            <button
              type="button"
              onClick={() => onOpen(false)}
              className="inline-flex min-h-7 min-w-0 max-w-full items-center gap-1.5 rounded-md px-1 text-left text-main hover:bg-state-hover hover:text-link focus-visible:outline-2 focus-visible:outline-line-focus"
              title={openTitle}
              aria-label={`${openTitle} · ${statusLabel}`}
            >
              <PixelIcon
                rows={flow ? taskGlyph : codeGlyph}
                size={1.4}
                className="shrink-0 text-link"
              />
              <span className="truncate font-medium">{title}</span>
              <span
                role="status"
                className={`inline-flex min-h-7 shrink-0 items-center gap-1.5 px-1 text-xs ${blocked ? 'text-warning' : statusTone[status]}`}
              >
                {!blocked && active.has(status) ? (
                  <LoaderCircle
                    aria-hidden
                    size={13}
                    className="shrink-0 motion-safe:animate-spin"
                  />
                ) : (
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
                )}
                {statusLabel}
              </span>
            </button>
            <div className="flex shrink-0 items-center gap-x-1">
              {onReply && (
                <button
                  type="button"
                  onClick={onReply}
                  className={actionClass}
                  aria-label={t('Reply')}
                  title={t('Reply')}
                >
                  <PixelIcon rows={PX_REPLY} />
                </button>
              )}
              {work.canStop && (
                <button
                  type="button"
                  onClick={() => void change('stop')}
                  disabled={updating}
                  className={actionClass}
                  aria-label={t('Stop this run')}
                  title={t('Stop this run')}
                >
                  <PixelIcon rows={PX_STOP} />
                </button>
              )}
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
          </div>
          {note && <p className="px-1 text-xs text-secondary">{note}</p>}
        </div>
        {!handoff && <span className="h-px flex-1 bg-surface-sunken" />}
      </div>
    </article>
  )
}

// The accepted work link is the durable chat entry, including after a reconnect.
function HandoffReply({
  agent,
  work,
  handoff,
}: {
  agent?: ChannelAgent
  work: Work
  handoff: NonNullable<Work['handoff']>
}) {
  const tint = agent?.avatarBackground
  const color =
    tint && tint !== 'none'
      ? ({ '--cb-tint': `var(--color-avatar-${tint})` } as CSSProperties)
      : undefined

  return (
    <div className="cb cb-in cb-bot chat-redesign-post flex items-end gap-2" style={color}>
      <AgentAvatar
        agentId={work.sourceId}
        avatar={agent?.avatar}
        avatarBackground={tint}
        provider={agent?.provider}
        size={28}
      />
      <div className="cb-bubble cb-has-tail max-w-[85%] break-words px-3 py-1.5">
        {agent && (
          <div className="cb-name truncate text-[12.5px] font-semibold leading-5">
            {agent.title}
          </div>
        )}
        <div className="cb-text text-[14px] leading-5">
          {handoff.text || t('I’ve created a separate task for this. You can keep chatting here.')}
        </div>
        <time className="cb-clock" dateTime={handoff.at}>
          {new Date(handoff.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
        </time>
      </div>
    </div>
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
