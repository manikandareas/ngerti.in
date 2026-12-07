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
import { useState } from 'react'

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
  MenuSeparator,
  MenuSubmenuTrigger,
} from '../../components/ui/menu-extras'
import { t } from '../../i18n'

import { BoardForm, FilterSubmenu } from './BoardForm'
import { NO_FILTERS } from './types'

import type { BoardBotOption, BoardFilters, BoardProjectOption, BoardSummary } from './types'

const ICON = 'h-3.5 w-3.5'
const chevron = <ChevronRight className={ICON} />

function BoardRow({ board }: { board: BoardSummary }) {
  return (
    <span className="flex min-w-0 items-center justify-between gap-3">
      <span className="truncate">{board.name}</span>
      <span className="font-mono text-[11px] text-tertiary">#{board.key_prefix}</span>
    </span>
  )
}

/** The titlebar board picker: switch boards, open settings, create one. */
export function BoardSwitcherMenu({
  activeBoard,
  boards,
  onSelect,
  busy,
  projects,
  onCreate,
  onSaveSettings,
}: {
  activeBoard: BoardSummary
  boards: BoardSummary[]
  onSelect: (boardId: string) => void
  busy: boolean
  projects: BoardProjectOption[]
  /** `done` closes the menu once the board exists. */
  onCreate: (payload: Record<string, unknown>, done: () => void) => void
  onSaveSettings: (payload: Record<string, unknown>, done: () => void) => void
}) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)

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
    <Menu open={open} onOpenChange={setOpen}>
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
            <MenuGroupLabel className="!normal-case !tracking-normal">{group.label}</MenuGroupLabel>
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
        <MenuSubmenu highlightItemOnHover={false}>
          <MenuSubmenuTrigger icon={<Settings2 className={ICON} />} chevron={chevron}>
            {t('Board settings')}
          </MenuSubmenuTrigger>
          <MenuContent alignOffset={-4} className="w-72">
            <BoardForm
              key={activeBoard.id}
              board={activeBoard}
              busy={busy}
              projects={projects}
              onSubmit={(payload) => onSaveSettings(payload, close)}
            />
          </MenuContent>
        </MenuSubmenu>
        <MenuSubmenu highlightItemOnHover={false}>
          <MenuSubmenuTrigger icon={<Plus className={ICON} />} chevron={chevron}>
            {t('New board')}
          </MenuSubmenuTrigger>
          <MenuContent alignOffset={-4} className="w-72">
            <BoardForm
              board={null}
              busy={busy}
              projects={projects}
              onSubmit={(payload) => onCreate(payload, close)}
            />
          </MenuContent>
        </MenuSubmenu>
      </MenuContent>
    </Menu>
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
        aria-label={active > 0 ? `${t('Filter')} (${String(active)})` : t('Filter')}
        title={t('Filter')}
        className={clsx(
          'relative inline-flex size-7 items-center justify-center rounded-md outline-none transition-colors data-[popup-open]:bg-state-selected',
          active > 0
            ? 'bg-state-selected text-primary'
            : 'text-secondary hover:bg-state-hover hover:text-primary',
        )}
      >
        <Filter className={ICON} />
        {active > 0 && (
          <span className="absolute right-1 top-1 size-1.5 rounded-full bg-action-primary" aria-hidden />
        )}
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
