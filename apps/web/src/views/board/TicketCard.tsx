import clsx from 'clsx'
import { FileText, FolderGit2, GitBranch, MoreHorizontal, RotateCcw, Square } from 'lucide-react'
import { memo } from 'react'

import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { BotFace, CategoryIcon, PriorityBars } from './icons'
import { formatShortDate, runStatusLabel, runStatusTone } from './types'

import type { CardPickerKind } from './CardMenus'
import type { BoardBotOption, BoardCardItem, BoardProjectOption, ColumnCategory } from './types'

const CHIP =
  'inline-flex h-6 min-w-0 items-center gap-1.5 rounded-full border border-line-control/70 px-2 text-[11.5px] text-secondary'
const CHIP_BUTTON = `${CHIP} transition-colors hover:border-line-control hover:text-primary disabled:cursor-not-allowed disabled:opacity-60`
const ROUND_FOCUS =
  'rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-line-focus disabled:cursor-not-allowed disabled:opacity-60'

function Assignee({
  card,
  assigneeBot,
}: {
  card: BoardCardItem
  assigneeBot: BoardBotOption | null
}) {
  return card.assignee_name ? (
    <BotFace id={card.assignee_agent_id} name={card.assignee_name} bot={assigneeBot} size="md" />
  ) : (
    <span className="block h-6 w-6 rounded-full border border-dashed border-line-control" />
  )
}

function RunStrip({
  card,
  busy,
  interactive,
  onStop,
  onResume,
}: {
  card: BoardCardItem
  busy: boolean
  interactive: boolean
  onStop?: (cardId: string) => void
  onResume?: (cardId: string) => void
}) {
  return (
    <div className="mt-2.5 flex h-7 items-center justify-between gap-2 rounded-lg bg-surface-sunken pl-2.5 pr-1 text-[11.5px]">
      <span className="flex min-w-0 items-center gap-1.5">
        <StatusDot
          tone={runStatusTone(card.run_status)}
          label={runStatusLabel(card)}
          className={card.run_status === 'running' ? 'animate-pulse' : undefined}
        />
        <span className="truncate font-medium text-primary">{runStatusLabel(card)}</span>
      </span>
      {interactive && onStop && card.start_requested && (
        <button
          type="button"
          disabled={busy || card.run_status === 'cancel_requested'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onStop(card.id)
          }}
          className="rounded p-1.5 text-tertiary hover:bg-state-hover hover:text-status-danger disabled:opacity-40"
          title={t('Stop')}
          aria-label={t('Stop')}
        >
          <Square className="h-2.5 w-2.5 fill-current" />
        </button>
      )}
      {interactive && onResume && card.run_status === 'blocked' && (
        <button
          type="button"
          disabled={busy}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onResume(card.id)
          }}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-state-hover"
        >
          <RotateCcw className="h-2.5 w-2.5" />
          {t('Resume')}
        </button>
      )}
    </div>
  )
}

/**
 * A board ticket. Uses lightweight trigger buttons that open a single shared
 * anchored menu in `BoardView`, avoiding 4 Base UI Menu roots per card.
 */
export const TicketCard = memo(function TicketCard({
  card,
  category,
  project,
  assigneeBot,
  busy = false,
  lifted = false,
  onOpenPicker,
  onStop,
  onResume,
}: {
  card: BoardCardItem
  category: ColumnCategory
  project: BoardProjectOption | null
  assigneeBot: BoardBotOption | null
  busy?: boolean
  /** Rendered in the drag overlay: raised, tilted and static. */
  lifted?: boolean
  onOpenPicker?: (cardId: string, kind: CardPickerKind, anchor: HTMLElement) => void
  onStop?: (cardId: string) => void
  onResume?: (cardId: string) => void
}) {
  const interactive = !lifted && Boolean(onOpenPicker)
  const running = card.run_status === 'running' || card.run_status === 'cancel_requested'

  const trigger = (kind: CardPickerKind) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    onOpenPicker?.(card.id, kind, e.currentTarget)
  }

  return (
    <div
      className={clsx(
        'group/card rounded-xl border bg-surface-raised px-3 pb-2.5 pt-2.5 transition-[border-color,box-shadow] duration-150',
        lifted
          ? 'rotate-[1.5deg] cursor-grabbing border-line-control shadow-[0_14px_32px_-12px_rgba(0,0,0,0.42)]'
          : 'cursor-pointer border-line-control/60 hover:border-line-control',
      )}
    >
      <div className="flex h-6 items-center justify-between gap-2">
        <span className="font-mono text-[11.5px] text-tertiary">{card.key}</span>
        <span className="flex items-center gap-1">
          {interactive && (
            <button
              type="button"
              aria-label={t('Ticket actions')}
              title={t('Ticket actions')}
              onPointerDown={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.stopPropagation()}
              onClick={trigger('actions')}
              className="flex h-5 w-5 items-center justify-center rounded text-tertiary opacity-0 outline-none transition-opacity hover:bg-state-hover hover:text-primary focus-visible:opacity-100 group-hover/card:opacity-100"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
          )}
          {interactive ? (
            <button
              type="button"
              disabled={busy || running}
              aria-label={t('Assign to…')}
              title={t('Assign to…')}
              onPointerDown={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.stopPropagation()}
              onClick={trigger('assignee')}
              className={ROUND_FOCUS}
            >
              <Assignee card={card} assigneeBot={assigneeBot} />
            </button>
          ) : (
            <Assignee card={card} assigneeBot={assigneeBot} />
          )}
        </span>
      </div>

      <div className="mt-1 flex items-start gap-2">
        {interactive ? (
          <button
            type="button"
            disabled={busy}
            aria-label={t('Change status')}
            title={t('Change status')}
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.stopPropagation()}
            onClick={trigger('status')}
            className={`mt-[3px] shrink-0 ${ROUND_FOCUS}`}
          >
            <CategoryIcon category={category} />
          </button>
        ) : (
          <span className="mt-[3px] shrink-0">
            <CategoryIcon category={category} />
          </span>
        )}
        <h3 className="min-w-0 flex-1 break-words text-[13.5px] font-medium leading-snug text-primary">
          {card.title}
        </h3>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {interactive ? (
          <button
            type="button"
            disabled={busy}
            aria-label={t('Set priority')}
            title={t('Set priority')}
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.stopPropagation()}
            onClick={trigger('priority')}
            className={`${CHIP_BUTTON} !px-1.5`}
          >
            <PriorityBars priority={card.priority} />
          </button>
        ) : (
          <span className={`${CHIP} !px-1.5`}>
            <PriorityBars priority={card.priority} />
          </span>
        )}
        {project && (
          <span className={CHIP} title={project.root_path}>
            <FolderGit2 className="h-3 w-3 shrink-0" />
            <span className="truncate">{project.name}</span>
          </span>
        )}
        {card.dependency_ids.length > 0 && (
          <span className={CHIP} title={t('Prerequisites')}>
            <GitBranch className="h-3 w-3" />
            {card.dependency_ids.length}
          </span>
        )}
        {card.artifacts.length > 0 && (
          <span className={CHIP} title={t('Deliverables')}>
            <FileText className="h-3 w-3" />
            {card.artifacts.length}
          </span>
        )}
      </div>

      {card.run_status ? (
        <RunStrip
          card={card}
          busy={busy}
          interactive={interactive}
          onStop={onStop}
          onResume={onResume}
        />
      ) : (
        <div className="mt-2 text-[11.5px] text-tertiary">
          {t('Created {when}', { when: formatShortDate(card.created_at) })}
        </div>
      )}
    </div>
  )
})
