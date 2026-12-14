import { useMemo } from 'react'
import { Menu, MenuContent, MenuItem } from '../../components/ui/menu'
import { t } from '../../i18n'
import { botOptions, priorityOptions, statusOptions } from './options'
import type { BoardBotOption, BoardCardItem, BoardColumnItem } from './types'

import { CardActionItems } from './CardActionItems'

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
