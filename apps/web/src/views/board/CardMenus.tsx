import {
  ChevronRight,
  CircleDot,
  Hash,
  MoreHorizontal,
  PanelRightOpen,
  Play,
  RotateCcw,
  Signal,
  Square,
  Trash2,
  UserRound,
} from 'lucide-react'
import { useMemo } from 'react'

import { Menu, MenuContent, MenuItem, MenuSubmenu, MenuTrigger } from '../../components/ui/menu'
import { MenuSeparator, MenuSubmenuTrigger } from '../../components/ui/menu-extras'
import { t } from '../../i18n'

import { botOptions, priorityOptions, statusOptions } from './options'

import type { PropertyOption } from './PropertyMenu'
import type { BoardBotOption, BoardCardItem, BoardColumnItem } from './types'
import type { ReactNode } from 'react'

const ICON = 'h-3.5 w-3.5'

/** Everything a card's menus can do; the board supplies the mutations. */
export type CardActions = {
  open: () => void
  move: (columnId: string) => void
  patch: (body: Record<string, unknown>) => void
  start: () => void
  stop: () => void
  resume: () => void
  remove: () => void
}

export type CardMenuContext = {
  columns: BoardColumnItem[]
  bots: BoardBotOption[]
  busy?: boolean
  actions: CardActions
}

function OptionSubmenu({
  icon,
  label,
  value,
  options,
  disabled,
  onSelect,
}: {
  icon: ReactNode
  label: string
  value: string
  options: PropertyOption[]
  disabled?: boolean
  onSelect: (value: string) => void
}) {
  return (
    <MenuSubmenu>
      <MenuSubmenuTrigger
        icon={icon}
        chevron={<ChevronRight className={ICON} />}
        disabled={disabled}
      >
        {label}
      </MenuSubmenuTrigger>
      <MenuContent alignOffset={-4} className="w-56">
        {options.map((option) => (
          <MenuItem
            key={option.value}
            icon={option.icon}
            selected={option.value === value}
            onClick={() => {
              if (option.value !== value) onSelect(option.value)
            }}
          >
            <span className="block truncate">{option.label}</span>
          </MenuItem>
        ))}
      </MenuContent>
    </MenuSubmenu>
  )
}

function RunItem({
  card,
  busy,
  actions,
}: {
  card: BoardCardItem
  busy?: boolean
  actions: CardActions
}) {
  if (card.start_requested)
    return (
      <MenuItem
        icon={<Square className="h-3 w-3" />}
        disabled={busy || card.run_status === 'cancel_requested'}
        onClick={actions.stop}
      >
        {t('Stop run')}
      </MenuItem>
    )
  if (card.run_status === 'blocked')
    return (
      <MenuItem icon={<RotateCcw className={ICON} />} disabled={busy} onClick={actions.resume}>
        {t('Resume…')}
      </MenuItem>
    )
  if (card.is_done || !card.assignee_agent_id) return null

  return (
    <MenuItem icon={<Play className="h-3 w-3" />} disabled={busy} onClick={actions.start}>
      {card.run_status === 'unknown' ? t('Start again') : t('Start run')}
    </MenuItem>
  )
}

/** The rows shared by the hover "…" menu and the right-click menu. */
function CardActionItems({
  card,
  columns,
  bots,
  busy,
  actions,
}: CardMenuContext & { card: BoardCardItem }) {
  const running = card.run_status === 'running' || card.run_status === 'cancel_requested'
  const status = useMemo(() => statusOptions(columns), [columns])

  return (
    <>
      <MenuItem icon={<PanelRightOpen className={ICON} />} onClick={actions.open}>
        {t('Open')}
      </MenuItem>
      <RunItem card={card} busy={busy} actions={actions} />
      <MenuSeparator />
      <OptionSubmenu
        icon={<CircleDot className={ICON} />}
        label={t('Status')}
        value={card.column_id}
        options={status}
        disabled={busy}
        onSelect={actions.move}
      />
      <OptionSubmenu
        icon={<Signal className={ICON} />}
        label={t('Priority')}
        value={card.priority}
        options={priorityOptions()}
        disabled={busy}
        onSelect={(priority) => actions.patch({ priority })}
      />
      <OptionSubmenu
        icon={<UserRound className={ICON} />}
        label={t('Assignee')}
        value={card.assignee_agent_id ?? ''}
        options={botOptions(bots, t('Unassigned'))}
        disabled={busy || running}
        onSelect={(id) => actions.patch({ assignee_agent_id: id || null })}
      />
      <MenuSeparator />
      <MenuItem
        icon={<Hash className={ICON} />}
        onClick={() => void navigator.clipboard.writeText(card.key).catch(() => {})}
      >
        {t('Copy ID')}
      </MenuItem>
      <MenuItem
        destructive
        icon={<Trash2 className={ICON} />}
        disabled={busy || running}
        onClick={actions.remove}
      >
        {t('Delete…')}
      </MenuItem>
    </>
  )
}

/** The "…" button a card shows on hover. */
export function CardHoverMenu(props: CardMenuContext & { card: BoardCardItem }) {
  return (
    <span
      className="contents"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Menu>
        <MenuTrigger
          aria-label={t('Ticket actions')}
          title={t('Ticket actions')}
          className="flex h-5 w-5 items-center justify-center rounded text-tertiary opacity-0 outline-none transition-opacity hover:bg-state-hover hover:text-primary focus-visible:opacity-100 group-hover/card:opacity-100 data-[popup-open]:bg-state-selected data-[popup-open]:opacity-100"
        >
          <MoreHorizontal className={ICON} />
        </MenuTrigger>
        <MenuContent align="end" className="w-52">
          <CardActionItems {...props} />
        </MenuContent>
      </Menu>
    </span>
  )
}

/** The right-click menu, anchored at the cursor like the sidebar's row menus. */
export function CardContextMenu({
  x,
  y,
  onClose,
  ...props
}: CardMenuContext & { card: BoardCardItem; x: number; y: number; onClose: () => void }) {
  const anchor = useMemo(
    () => ({
      getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }),
    }),
    [x, y],
  )

  return (
    <Menu
      open
      onOpenChange={(open, details) => {
        if (open) return
        // Pinned open: close only on a pick, Escape or a press outside, as ContextMenu does.
        if (['item-press', 'close-press', 'escape-key', 'outside-press'].includes(details.reason))
          onClose()
      }}
    >
      <MenuContent anchor={anchor} sideOffset={4} className="titlebar-no-drag w-52 !bg-elevated">
        <CardActionItems {...props} />
      </MenuContent>
    </Menu>
  )
}
