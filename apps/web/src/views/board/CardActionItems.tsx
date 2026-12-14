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
import { MenuContent, MenuItem, MenuSubmenu } from '../../components/ui/menu'
import { MenuSeparator, MenuSubmenuTrigger } from '../../components/ui/menu-extras'
import { t } from '../../i18n'
import { copyCardId } from './copyCardId'
import { botOptions, priorityOptions, statusOptions } from './options'
import type { PropertyOption } from './PropertyMenu'
import type { BoardCardItem } from './types'
import type { ReactNode } from 'react'

import type { CardActions, CardMenuContext } from './CardMenus'

const ICON = 'h-3.5 w-3.5'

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
export function CardActionItems({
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
      <MenuItem icon={<Hash className={ICON} />} onClick={() => void copyCardId(card.key)}>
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
