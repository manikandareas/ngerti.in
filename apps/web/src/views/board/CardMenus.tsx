import {
  ChevronRight,
  CircleDot,
  Hash,
  PanelRightOpen,
  Play,
  RotateCcw,
  Signal,
  Square,
  Trash2,
  UserRound,
} from 'lucide-react'
import { useMemo } from 'react'

import { Menu, MenuContent, MenuItem, MenuSubmenu } from '../../components/ui/menu'
import { MenuSeparator, MenuSubmenuTrigger } from '../../components/ui/menu-extras'
import { t } from '../../i18n'

import { copyCardId } from './copyCardId'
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
  const priority = useMemo(() => priorityOptions(), [])
  const botOpts = useMemo(() => botOptions(bots, t('Unassigned')), [bots])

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
        options={priority}
        disabled={busy}
        onSelect={(nextPriority) => actions.patch({ priority: nextPriority })}
      />
      <OptionSubmenu
        icon={<UserRound className={ICON} />}
        label={t('Assignee')}
        value={card.assignee_agent_id ?? ''}
        options={botOpts}
        disabled={busy || running}
        onSelect={(id) => actions.patch({ assignee_agent_id: id || null })}
      />
      <MenuSeparator />
      <MenuItem
        icon={<Hash className={ICON} />}
        onClick={() => void copyCardId(card.key)}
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

const PINNED_DISMISS_REASONS = new Set([
  'item-press',
  'close-press',
  'escape-key',
  'outside-press',
])

export type CardPickerKind = 'actions' | 'assignee' | 'status' | 'priority'

/**
 * Single shared menu mounted lazily when a user clicks a card's "…" button or
 * inline assignee/status/priority trigger — avoids mounting 4 Menu roots per card.
 */
export function AnchoredCardPicker({
  kind,
  anchorEl,
  onClose,
  ...props
}: CardMenuContext & {
  card: BoardCardItem
  kind: CardPickerKind
  anchorEl: HTMLElement
  onClose: () => void
}) {
  const { card, columns, bots, actions } = props
  const status = useMemo(() => statusOptions(columns), [columns])
  const priority = useMemo(() => priorityOptions(), [])
  const botOpts = useMemo(() => botOptions(bots, t('Unassigned')), [bots])

  const align = kind === 'actions' || kind === 'assignee' ? 'end' : 'start'
  const widthClass = kind === 'actions' ? 'w-52' : 'w-60'

  const heading =
    kind === 'assignee'
      ? t('Assign to…')
      : kind === 'status'
        ? t('Change status')
        : kind === 'priority'
          ? t('Set priority')
          : null

  const currentValue =
    kind === 'assignee'
      ? (card.assignee_agent_id ?? '')
      : kind === 'status'
        ? card.column_id
        : card.priority

  const options =
    kind === 'assignee' ? botOpts : kind === 'status' ? status : kind === 'priority' ? priority : []

  function handleSelect(next: string) {
    if (next === currentValue) return
    if (kind === 'assignee') actions.patch({ assignee_agent_id: next || null })
    else if (kind === 'status') actions.move(next)
    else if (kind === 'priority') actions.patch({ priority: next })
  }

  return (
    <Menu
      open
      onOpenChange={(open, details) => {
        if (open) return
        // Pinned open without a MenuTrigger: ignore hover/focus-out transitions into submenus
        // and cancel Base UI's internal close dispatch so open submenus are not torn down.
        if (PINNED_DISMISS_REASONS.has(details.reason)) {
          onClose()
        } else {
          details.cancel()
        }
      }}
    >
      <MenuContent
        anchor={anchorEl}
        align={align}
        sideOffset={4}
        className={`titlebar-no-drag ${widthClass}`}
      >
        {kind === 'actions' ? (
          <CardActionItems {...props} />
        ) : (
          <>
            {heading && (
              <div className="border-b border-line-control/60 px-2.5 pb-2 pt-1.5 text-[12.5px] text-tertiary">
                {heading}
              </div>
            )}
            {options.map((option) => (
              <MenuItem
                key={option.value}
                icon={option.icon}
                selected={option.value === currentValue}
                onClick={() => handleSelect(option.value)}
              >
                <span className="block truncate">{option.label}</span>
              </MenuItem>
            ))}
          </>
        )}
      </MenuContent>
    </Menu>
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
        // Pinned open: close only on a pick, Escape or a press outside, and cancel internal
        // hover/focus-out close dispatches so child submenus remain interactive.
        if (PINNED_DISMISS_REASONS.has(details.reason)) {
          onClose()
        } else {
          details.cancel()
        }
      }}
    >
      <MenuContent anchor={anchor} sideOffset={4} className="titlebar-no-drag w-52 !bg-elevated">
        <CardActionItems {...props} />
      </MenuContent>
    </Menu>
  )
}
