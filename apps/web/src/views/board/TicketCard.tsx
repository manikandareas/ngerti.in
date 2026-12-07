import clsx from 'clsx'
import { FileText, FolderGit2, GitBranch, RotateCcw, Square } from 'lucide-react'

import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { CardHoverMenu } from './CardMenus'
import { AvatarCircle, CategoryIcon, PriorityBars } from './icons'
import { botOptions, priorityOptions, statusOptions } from './options'
import { PickerMenu } from './PropertyMenu'
import { formatShortDate, runStatusLabel, runStatusTone } from './types'

import type { CardMenuContext } from './CardMenus'
import type { BoardCardItem, BoardProjectOption, ColumnCategory } from './types'
import type { ReactNode } from 'react'

const CHIP =
  'inline-flex h-6 min-w-0 items-center gap-1.5 rounded-full border border-line-control/70 px-2 text-[11.5px] text-secondary'
const CHIP_BUTTON = `${CHIP} hover:border-line-control hover:text-primary data-[popup-open]:border-line-control data-[popup-open]:bg-state-selected`
const ROUND_FOCUS = 'rounded-full focus-visible:ring-2 focus-visible:ring-line-focus'

function Assignee({ card }: { card: BoardCardItem }) {
  return card.assignee_name ? (
    <AvatarCircle
      name={card.assignee_name}
      seed={card.assignee_agent_id ?? card.assignee_name}
      size="sm"
    />
  ) : (
    <span className="block h-5 w-5 rounded-full border border-dashed border-line-control" />
  )
}

function RunStrip({ card, menu }: { card: BoardCardItem; menu?: CardMenuContext }) {
  const actions = menu?.actions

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
      {actions && card.start_requested && (
        <button
          type="button"
          disabled={menu.busy || card.run_status === 'cancel_requested'}
          onClick={(e) => {
            e.stopPropagation()
            actions.stop()
          }}
          className="rounded p-1.5 text-tertiary hover:bg-state-hover hover:text-status-danger disabled:opacity-40"
          title={t('Stop')}
          aria-label={t('Stop')}
        >
          <Square className="h-2.5 w-2.5 fill-current" />
        </button>
      )}
      {actions && card.run_status === 'blocked' && (
        <button
          type="button"
          disabled={menu.busy}
          onClick={(e) => {
            e.stopPropagation()
            actions.resume()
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
 * A board ticket. With `menu`, its avatar, status icon and priority open
 * pickers in place and "…" offers the rest; without it (the drag overlay) it is static.
 */
export function TicketCard({
  card,
  category,
  project,
  menu,
  lifted,
}: {
  card: BoardCardItem
  category: ColumnCategory
  project: BoardProjectOption | null
  menu?: CardMenuContext
  /** Rendered in the drag overlay: raised and tilted. */
  lifted?: boolean
}) {
  const live = lifted ? undefined : menu
  const running = card.run_status === 'running' || card.run_status === 'cancel_requested'
  const picker = (node: ReactNode, fallback: ReactNode) => (live ? node : fallback)

  return (
    <div
      className={clsx(
        'group/card rounded-xl border bg-surface-raised px-3 pb-2.5 pt-2.5 transition-[border-color,box-shadow] duration-150',
        lifted
          ? 'rotate-[1.5deg] cursor-grabbing border-line-control shadow-[0_16px_40px_-12px_rgba(0,0,0,0.45)]'
          : 'cursor-pointer border-line-control/60 hover:border-line-control',
      )}
    >
      <div className="flex h-5 items-center justify-between gap-2">
        <span className="font-mono text-[11.5px] text-tertiary">{card.key}</span>
        <span className="flex items-center gap-1">
          {live && <CardHoverMenu card={card} {...live} />}
          {picker(
            <PickerMenu
              label={t('Assign to…')}
              heading={t('Assign to…')}
              align="end"
              value={card.assignee_agent_id ?? ''}
              options={botOptions(live?.bots ?? [], t('Unassigned'))}
              disabled={live?.busy || running}
              onSelect={(id) => live?.actions.patch({ assignee_agent_id: id || null })}
              triggerClassName={ROUND_FOCUS}
            >
              <Assignee card={card} />
            </PickerMenu>,
            <Assignee card={card} />,
          )}
        </span>
      </div>

      <div className="mt-1 flex items-start gap-2">
        {picker(
          <PickerMenu
            label={t('Change status')}
            heading={t('Change status')}
            value={card.column_id}
            options={statusOptions(live?.columns ?? [])}
            disabled={live?.busy}
            onSelect={(columnId) => live?.actions.move(columnId)}
            triggerClassName={`mt-[3px] shrink-0 ${ROUND_FOCUS}`}
          >
            <CategoryIcon category={category} />
          </PickerMenu>,
          <span className="mt-[3px] shrink-0">
            <CategoryIcon category={category} />
          </span>,
        )}
        <h3 className="min-w-0 flex-1 break-words text-[13.5px] font-medium leading-snug text-primary">
          {card.title}
        </h3>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {picker(
          <PickerMenu
            label={t('Set priority')}
            heading={t('Set priority')}
            value={card.priority}
            options={priorityOptions()}
            disabled={live?.busy}
            onSelect={(priority) => live?.actions.patch({ priority })}
            triggerClassName={`${CHIP_BUTTON} !px-1.5`}
          >
            <PriorityBars priority={card.priority} />
          </PickerMenu>,
          <span className={`${CHIP} !px-1.5`}>
            <PriorityBars priority={card.priority} />
          </span>,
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
        <RunStrip card={card} menu={live} />
      ) : (
        <div className="mt-2 text-[11.5px] text-tertiary">
          {t('Created {when}', { when: formatShortDate(card.created_at) })}
        </div>
      )}
    </div>
  )
}
