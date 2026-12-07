import clsx from 'clsx'
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronRight,
  Filter,
  FolderGit2,
  Lock,
  Plus,
  Settings2,
  Users,
  X,
} from 'lucide-react'

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuSubmenu,
  MenuTrigger,
} from '../../components/ui/menu'
import {
  MenuGroupLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSubmenuTrigger,
} from '../../components/ui/menu-extras'
import { t } from '../../i18n'

import { NO_FILTERS } from './types'

import type { BoardBotOption, BoardFilters, BoardProjectOption, BoardSummary } from './types'
import type { ReactNode } from 'react'

const ICON = 'h-3.5 w-3.5'
const chevron = <ChevronRight className={ICON} />

function BoardRow({ board }: { board: BoardSummary }) {
  return (
    <span className="flex min-w-0 items-center justify-between gap-3">
      <span className="truncate">{board.name}</span>
      <span className="font-mono text-[11px] text-tertiary">{board.key_prefix}</span>
    </span>
  )
}

/** The titlebar board picker: switch boards, open settings, create one. */
export function BoardSwitcherMenu({
  activeBoard,
  boards,
  onSelect,
  onCreate,
  onSettings,
}: {
  activeBoard: BoardSummary
  boards: BoardSummary[]
  onSelect: (boardId: string) => void
  onCreate: () => void
  onSettings: () => void
}) {
  const groups = [
    {
      label: t('Team boards'),
      icon: <Users className={ICON} />,
      items: boards.filter((b) => b.visibility === 'team'),
    },
    {
      label: t('Private boards'),
      icon: <Lock className={ICON} />,
      items: boards.filter((b) => b.visibility === 'private'),
    },
  ].filter((group) => group.items.length > 0)

  return (
    <Menu>
      <MenuTrigger className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-primary outline-none transition-colors hover:bg-state-hover data-[popup-open]:bg-state-selected">
        {activeBoard.visibility === 'private' ? (
          <Lock className={clsx(ICON, 'shrink-0 text-tertiary')} />
        ) : (
          <Users className={clsx(ICON, 'shrink-0 text-tertiary')} />
        )}
        <span className="truncate">{activeBoard.name}</span>
        <ChevronDown className={clsx(ICON, 'shrink-0 text-tertiary')} />
      </MenuTrigger>
      <MenuContent className="w-64">
        {groups.map((group, index) => (
          <MenuGroup key={group.label}>
            {index > 0 && <MenuSeparator />}
            <MenuGroupLabel>{group.label}</MenuGroupLabel>
            {group.items.map((board) => (
              <MenuItem
                key={board.id}
                icon={group.icon}
                selected={board.id === activeBoard.id}
                onClick={() => onSelect(board.id)}
              >
                <BoardRow board={board} />
              </MenuItem>
            ))}
          </MenuGroup>
        ))}
        <MenuSeparator />
        <MenuItem icon={<Settings2 className={ICON} />} onClick={onSettings}>
          {t('Board settings')}
        </MenuItem>
        <MenuItem icon={<Plus className={ICON} />} onClick={onCreate}>
          {t('New board')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

function FilterSubmenu({
  icon,
  label,
  value,
  options,
  onChange,
}: {
  icon: ReactNode
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  const current = options.find((option) => option.value === value)

  return (
    <MenuSubmenu>
      <MenuSubmenuTrigger icon={icon} chevron={chevron}>
        <span className="flex items-center justify-between gap-3">
          <span>{label}</span>
          {value !== 'all' && (
            <span className="max-w-[110px] truncate text-[12px] text-tertiary">
              {current?.label}
            </span>
          )}
        </span>
      </MenuSubmenuTrigger>
      <MenuContent alignOffset={-4} className="w-56">
        <MenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((option) => (
            <MenuRadioItem key={option.value} value={option.value}>
              <span className="block truncate">{option.label}</span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </MenuSubmenu>
  )
}

/** One filter button; each dimension is a submenu of choices. */
export function BoardFilterMenu({
  filters,
  projects,
  bots,
  onChange,
}: {
  filters: BoardFilters
  projects: BoardProjectOption[]
  bots: BoardBotOption[]
  onChange: (next: BoardFilters) => void
}) {
  const active = Object.values(filters).filter((value) => value !== 'all').length

  return (
    <Menu>
      <MenuTrigger
        className={clsx(
          'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium outline-none transition-colors data-[popup-open]:bg-state-selected',
          active > 0
            ? 'bg-state-selected text-primary'
            : 'text-secondary hover:bg-state-hover hover:text-primary',
        )}
      >
        <Filter className={ICON} />
        <span>{t('Filter')}</span>
        {active > 0 && <span className="text-[11.5px] tabular-nums text-tertiary">{active}</span>}
      </MenuTrigger>
      <MenuContent align="end" className="w-60">
        <FilterSubmenu
          icon={<FolderGit2 className={ICON} />}
          label={t('Project')}
          value={filters.project}
          onChange={(project) => onChange({ ...filters, project })}
          options={[
            { value: 'all', label: t('All projects') },
            { value: 'none', label: t('No project') },
            ...projects.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
        <FilterSubmenu
          icon={<Bot className={ICON} />}
          label={t('Assignee')}
          value={filters.bot}
          onChange={(bot) => onChange({ ...filters, bot })}
          options={[
            { value: 'all', label: t('All bots') },
            { value: 'none', label: t('Unassigned') },
            ...bots.map((b) => ({ value: b.id, label: b.name })),
          ]}
        />
        <FilterSubmenu
          icon={<Activity className={ICON} />}
          label={t('Execution')}
          value={filters.exec}
          onChange={(exec) => onChange({ ...filters, exec })}
          options={[
            { value: 'all', label: t('Any state') },
            { value: 'idle', label: t('Idle') },
            { value: 'waiting_deps', label: t('Waiting on prerequisites') },
            { value: 'queued', label: t('Queued') },
            { value: 'running', label: t('Running') },
            { value: 'blocked', label: t('Blocked') },
            { value: 'done', label: t('Done') },
          ]}
        />
        {active > 0 && (
          <>
            <MenuSeparator />
            <MenuItem icon={<X className={ICON} />} onClick={() => onChange(NO_FILTERS)}>
              {t('Clear filters')}
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}
