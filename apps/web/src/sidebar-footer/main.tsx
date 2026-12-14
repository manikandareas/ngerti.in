// Flow / Code mode options (plans/flow-and-code.md, FC-01 and FC-07A). Every option keeps
// today's sidebar: the header bar, the Flow list and the badge footer. Only the mode toggle
// varies; the Code list adopts T3 Code's thread sidebar and its interactions. Dummy data.
/* eslint-disable react-refresh/only-export-components, max-lines, @typescript-eslint/no-non-null-assertion, sonarjs/no-duplicate-string, max-lines-per-function -- standalone design prototype entry */
import clsx from 'clsx'
import {
  AlarmClock,
  Archive,
  Check,
  ChevronRight,
  Columns3,
  Copy,
  Folder,
  FolderPlus,
  GitBranch,
  House,
  Inbox,
  Laptop,
  Layers,
  Loader2,
  MailOpen,
  MessagesSquare,
  Monitor,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  SquarePen,
  SquareTerminal,
  Store,
  Sun,
  Trash2,
  Undo2,
} from 'lucide-react'
import { StrictMode, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'

import '../index.css'
import '../components/sidebar/sidebar-pages.css'
import { AgentAvatar } from '../components/agent/AgentAvatar'
import { AgentProviderIcon } from '../components/agent/panel/icons'
import { Avatar } from '../components/Avatar'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { SidebarHeaderBar } from '../components/sidebar/header'
import { SidebarFooter } from '../components/sidebar/SidebarFooter'
import {
  SIDEBAR_GROUP_GAP_CLASS,
  SIDEBAR_GROUP_ITEMS_CLASS,
  SIDEBAR_GROUP_TITLE_CLASS,
  SidebarNavIcon,
  SidebarNavItem,
} from '../components/SidebarNavItem'
import { IconButton } from '../components/ui/icon-button'
import { Kbd } from '../components/ui/kbd'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
} from '../components/ui/menu'
import { StatusDot } from '../components/ui/status-dot'
import { Tooltip } from '../components/ui/tooltip'
import { ThemeProvider } from '../hooks/ThemeProvider'
import { newPixelAvatarId } from '../lib/botAvatars'

import type { AgentProvider } from '../types/runtime'
import type { UserInfo } from '../types'
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react'

/* ---------- dummy data ---------- */

type Mode = 'flow' | 'code'
type Project = { id: string; name: string; path: string }

const PROJECTS: Project[] = [
  { id: 'ngertiin', name: 'ngertiin', path: '~/Development/project/ngertiin' },
  { id: 'openab', name: 'openab', path: '~/Development/openab' },
  { id: 'docs', name: 'docs-site', path: '~/Development/docs-site' },
]

/** T3 Code's thread pills. Working sits on its own shelf; the rest stay in the list. */
type Status = 'working' | 'awaiting' | 'approval' | 'failed' | 'plan' | 'completed'
const STATUS: Record<Status, { label: string; className: string }> = {
  working: { label: 'Working', className: 'text-link' },
  awaiting: { label: 'Awaiting Input', className: 'text-accent-primary' },
  approval: { label: 'Pending Approval', className: 'text-warning' },
  failed: { label: 'Failed', className: 'text-error' },
  plan: { label: 'Plan Ready', className: 'text-link' },
  completed: { label: 'Completed', className: 'text-success' },
}

type Thread = {
  id: string
  title: string
  project: string
  computer: string
  branch: string
  /** Changed files on the branch, T3's ⑂ chip. */
  changes?: number
  provider: AgentProvider
  status?: Status
  /** Elapsed time for Working, last activity otherwise. */
  time: string
  pinned?: boolean
  unread?: boolean
  snoozedUntil?: string
  settled?: boolean
}

const THREADS: Thread[] = [
  { id: 't1', title: 'Flow / Code mode switch', project: 'ngertiin', computer: 'MacBook Pro', branch: 'feat/flow-code', changes: 6, provider: 'claude-code', pinned: true, time: '2m' },
  { id: 't2', title: 'Fix scheduler Redis port', project: 'ngertiin', computer: 'MacBook Pro', branch: 'fix/redis-port', changes: 2, provider: 'codex', status: 'awaiting', unread: true, time: '4m' },
  { id: 't3', title: 'ACP tunnel reconnect', project: 'openab', computer: 'Cloud Linux', branch: 'feat/acp-tunnel', changes: 11, provider: 'claude-code', status: 'plan', unread: true, time: '9m' },
  { id: 't4', title: 'Bump base images', project: 'openab', computer: 'Cloud Linux', branch: 'chore/images', provider: 'codex', status: 'failed', time: '24m' },
  { id: 't5', title: 'Run the migrations on staging', project: 'openab', computer: 'Cloud Linux', branch: 'main', provider: 'claude-code', status: 'approval', time: '31m' },
  { id: 't6', title: 'Terminal drawer split', project: 'ngertiin', computer: 'MacBook Pro', branch: 'feat/terminal', changes: 4, provider: 'claude-code', status: 'working', time: '1m' },
  { id: 't7', title: 'Migrate guides to MDX', project: 'docs', computer: 'MacBook Pro', branch: 'docs/mdx', changes: 23, provider: 'codex', status: 'working', time: '7m' },
  { id: 't8', title: 'Release notes v0.131', project: 'docs', computer: 'MacBook Pro', branch: 'main', provider: 'claude-code', snoozedUntil: 'Tomorrow 09:00', time: '1h' },
  { id: 't9', title: 'Diff launcher shortcuts', project: 'ngertiin', computer: 'MacBook Pro', branch: 'feat/diff-keys', provider: 'claude-code', status: 'completed', settled: true, time: '3h' },
  { id: 't10', title: 'Audit k8s cost report', project: 'openab', computer: 'Cloud Linux', branch: 'main', provider: 'codex', status: 'completed', settled: true, time: '1d' },
  { id: 't11', title: 'Sidebar footer badge', project: 'ngertiin', computer: 'MacBook Pro', branch: 'main', provider: 'claude-code', status: 'completed', settled: true, time: '2d' },
  { id: 't12', title: 'Docs search ranking', project: 'docs', computer: 'MacBook Pro', branch: 'feat/search', provider: 'codex', settled: true, time: '4d' },
]

const SNOOZE_PRESETS = ['In 1 hour', 'This evening', 'Tomorrow 09:00', 'Next week']

const BOTS = [
  { id: 'bot-aria', name: 'Aria', state: 'running' },
  { id: 'bot-citra', name: 'Citra Review', state: 'attention' },
  { id: 'bot-dewa', name: 'Dewa Infra', state: 'running' },
  { id: 'bot-eka', name: 'Eka Docs', state: 'unread' },
  { id: 'bot-bima', name: 'Bima Ops', state: null },
] as const
const FLOW_TASKS = ['Plan the Q1 offsite', 'Summarize churn interviews', 'Draft the hiring post']

const SHARED_NAV = [
  { key: 'inbox', label: 'Inbox', icon: Inbox, badge: 3 },
  { key: 'board', label: 'Board', icon: Columns3 },
  { key: 'archive', label: 'Archive', icon: Archive },
  { key: 'market', label: 'Marketplace', icon: Store },
]

const working = THREADS.filter((t) => t.status === 'working').length
const codeNeedsYou = THREADS.filter((t) => t.status === 'awaiting' || t.status === 'approval').length
const projectName = (id: string) => PROJECTS.find((p) => p.id === id)?.name ?? id

const HOVER =
  'outline-none transition-colors hover:bg-[var(--sidebar-overlay-hover)] focus-visible:bg-[var(--sidebar-overlay-focus)] data-[popup-open]:bg-[var(--sidebar-overlay-active)]'

function ProjectMark({ id, size = 16 }: { id: string; size?: number }) {
  return <Avatar name={projectName(id)} size={size} className="!rounded-[4px] !shadow-none" />
}

/* ---------- Code: T3 Code's thread sidebar ---------- */

type Shelf = 'working' | 'snoozed' | 'settled'
const shelfOf = (t: Thread): Shelf | null =>
  t.settled ? 'settled' : t.snoozedUntil ? 'snoozed' : t.status === 'working' ? 'working' : null

/** The list's state and T3's actions on it; ids act on one thread or the whole selection. */
function useThreads() {
  const [threads, setThreads] = useState(THREADS)
  const [open, setOpen] = useState('t1')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [project, setProject] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)

  const patch = (ids: string[], change: (t: Thread) => Partial<Thread>) =>
    setThreads((all) => all.map((t) => (ids.includes(t.id) ? { ...t, ...change(t) } : t)))
  const visible = threads.filter((t) => !project || t.project === project)
  const list = visible.filter((t) => !shelfOf(t)).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  const shelves = (shelf: Shelf) => visible.filter((t) => shelfOf(t) === shelf)
  const order = [...list, ...shelves('working'), ...shelves('snoozed'), ...shelves('settled')].map((t) => t.id)

  return {
    threads,
    list,
    shelves,
    open,
    selected,
    project,
    setProject,
    renaming,
    setRenaming,
    clearSelection: () => setSelected(new Set()),
    /** Plain click opens; ⌘/Ctrl toggles one into the selection; Shift selects the range from the last pick. */
    click(event: ReactMouseEvent, id: string) {
      if (event.metaKey || event.ctrlKey) {
        setSelected((s) => {
          const next = new Set(s.size ? s : [open])

          if (next.has(id)) next.delete(id)
          else next.add(id)

          return next
        })
        setAnchor(id)

        return
      }
      if (event.shiftKey) {
        const from = order.indexOf(anchor ?? open)
        const to = order.indexOf(id)

        setSelected(new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1)))

        return
      }
      setSelected(new Set())
      setAnchor(id)
      setOpen(id)
      patch([id], () => ({ unread: false }))
    },
    pin: (ids: string[], pinned: boolean) => patch(ids, () => ({ pinned })),
    snooze: (ids: string[], until: string | undefined) => patch(ids, () => ({ snoozedUntil: until, settled: false })),
    settle: (ids: string[], settled: boolean) => patch(ids, () => ({ settled, snoozedUntil: undefined })),
    markUnread: (ids: string[], unread: boolean) => patch(ids, () => ({ unread })),
    rename: (id: string, title: string) => patch([id], () => ({ title })),
    remove: (ids: string[]) => {
      setThreads((all) => all.filter((t) => !ids.includes(t.id)))
      setSelected(new Set())
    },
  }
}

type Threads = ReturnType<typeof useThreads>

function StatusPill({ status, time }: { status: Status; time: string }) {
  const { label, className } = STATUS[status]

  return (
    <span className={clsx('inline-flex shrink-0 items-center gap-1 text-[11px] font-medium', className)}>
      {status === 'working' && <Loader2 className="size-3 animate-spin" strokeWidth={2} />}
      {label}
      {status === 'working' && <span className="font-normal tabular-nums opacity-70">{time}</span>}
    </span>
  )
}

/** T3's three lines: project and time, the title, then Computer, ⑂ changes and the harness. */
function ThreadRow({ thread, model, onMenu }: { thread: Thread; model: Threads; onMenu: (event: ReactMouseEvent, id: string) => void }) {
  const isOpen = model.open === thread.id && model.selected.size === 0
  const isSelected = model.selected.has(thread.id)
  const [draft, setDraft] = useState(thread.title)

  return (
    <div
      role="button"
      tabIndex={0}
      aria-current={isOpen ? 'page' : undefined}
      aria-selected={isSelected}
      onClick={(event) => model.click(event, thread.id)}
      onDoubleClick={() => {
        setDraft(thread.title)
        model.setRenaming(thread.id)
      }}
      onContextMenu={(event) => onMenu(event, thread.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && model.renaming !== thread.id) model.click(event as unknown as ReactMouseEvent, thread.id)
      }}
      className={clsx(
        HOVER,
        'group/thread relative flex w-full cursor-default select-none flex-col gap-0.5 rounded-lg px-2 py-1.5 text-left',
        isOpen && 'bg-[var(--sidebar-overlay-active)]',
        isSelected && 'bg-state-selected ring-1 ring-inset ring-line-control',
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-tertiary">
        <ProjectMark id={thread.project} size={14} />
        <span className="min-w-0 truncate">{projectName(thread.project)}</span>
        {thread.pinned && <Pin aria-label="Pinned" className="size-3 shrink-0 -rotate-45" strokeWidth={1.8} />}
        <span className="flex-1" />
        {thread.snoozedUntil ? (
          <span className="inline-flex shrink-0 items-center gap-1">
            <AlarmClock className="size-3" strokeWidth={1.8} /> {thread.snoozedUntil}
          </span>
        ) : thread.status ? (
          <StatusPill status={thread.status} time={thread.time} />
        ) : (
          <span className="shrink-0 tabular-nums">{thread.time}</span>
        )}
      </span>

      <span className="flex min-w-0 items-center gap-1.5">
        {model.renaming === thread.id ? (
          <input
            autoFocus
            value={draft}
            aria-label="Thread title"
            onChange={(event) => setDraft(event.target.value)}
            onClick={(event) => event.stopPropagation()}
            onBlur={() => {
              if (draft.trim()) model.rename(thread.id, draft.trim())
              model.setRenaming(null)
            }}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key === 'Enter') event.currentTarget.blur()
              if (event.key === 'Escape') {
                setDraft(thread.title)
                model.setRenaming(null)
              }
            }}
            className="-mx-1 h-6 min-w-0 flex-1 rounded-md bg-surface-raised px-1 text-[13px] text-primary outline-none ring-1 ring-line-control"
          />
        ) : (
          <span className={clsx('min-w-0 flex-1 truncate text-[13px]', thread.unread ? 'font-semibold text-primary' : 'text-primary/90')}>
            {thread.title}
          </span>
        )}
        {thread.unread && <StatusDot tone="unread" label="Unread" />}
      </span>

      <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-tertiary">
        <Laptop className="size-3 shrink-0" strokeWidth={1.8} />
        <span className="min-w-0 truncate">{thread.computer}</span>
        <span className="flex-1" />
        {thread.changes !== undefined && (
          <span title={thread.branch} className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[var(--sidebar-overlay-hover)] px-1 font-mono text-[10.5px] tabular-nums">
            <GitBranch className="size-3" strokeWidth={1.8} />
            {thread.changes}
          </span>
        )}
        <AgentProviderIcon provider={thread.provider} style={{ width: 13, height: 13 }} />
      </span>

      {/* Hover action, as T3: settle (or bring back) without opening the menu. */}
      <span className="absolute right-1.5 top-1 hidden group-hover/thread:block">
        <IconButton
          size="sm"
          label={thread.settled ? 'Un-settle' : 'Settle'}
          icon={thread.settled ? <Undo2 /> : <Check />}
          onClick={(event) => {
            event.stopPropagation()
            model.settle([thread.id], !thread.settled)
          }}
        />
      </span>
    </div>
  )
}

/** Right-click menu at the cursor: T3's single-thread groups, or its bulk actions for a selection. */
function ThreadMenu({
  at,
  ids,
  model,
  onClose,
  onDelete,
}: {
  at: { x: number; y: number }
  ids: string[]
  model: Threads
  onClose: () => void
  onDelete: (ids: string[]) => void
}) {
  const anchor = useMemo(
    () => ({ getBoundingClientRect: () => DOMRect.fromRect({ x: at.x, y: at.y, width: 0, height: 0 }) }),
    [at.x, at.y],
  )
  const threads = model.threads.filter((t) => ids.includes(t.id))
  const one = threads.length === 1 ? threads[0] : null
  const copy = (text: string) => void navigator.clipboard?.writeText(text)
  const n = threads.length

  return (
    <Menu
      open
      // Like ContextMenu: close only on a pick, Escape or an outside press, not when focus moves into a submenu.
      onOpenChange={(open, { reason }) => {
        if (!open && ['item-press', 'close-press', 'escape-key', 'outside-press'].includes(reason)) onClose()
      }}
    >
      <MenuContent anchor={anchor} side="bottom" align="start" sideOffset={4} className="w-[232px] !bg-elevated">
        {one ? (
          <>
            <MenuItem icon={one.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />} onClick={() => model.pin(ids, !one.pinned)}>
              {one.pinned ? 'Unpin' : 'Pin'}
            </MenuItem>
            {one.snoozedUntil ? (
              <MenuItem icon={<Sun className="size-3.5" />} onClick={() => model.snooze(ids, undefined)}>
                Wake
              </MenuItem>
            ) : (
              <SnoozeSubmenu onPick={(until) => model.snooze(ids, until)} />
            )}
            <MenuItem icon={one.settled ? <Undo2 className="size-3.5" /> : <Check className="size-3.5" />} onClick={() => model.settle(ids, !one.settled)}>
              {one.settled ? 'Un-settle' : 'Settle'}
            </MenuItem>
            <MenuItem icon={<MailOpen className="size-3.5" />} onClick={() => model.markUnread(ids, !one.unread)}>
              {one.unread ? 'Mark read' : 'Mark unread'}
            </MenuItem>
            <MenuSeparator />
            <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => model.setRenaming(one.id)}>
              Rename…
            </MenuItem>
            <MenuSubmenu>
              <MenuSubmenuTrigger icon={<Copy className="size-3.5" />} chevron={<ChevronRight className="size-3" />}>
                Copy
              </MenuSubmenuTrigger>
              <MenuContent align="start" className="w-[180px] !bg-elevated">
                <MenuItem onClick={() => copy(one.id)}>Thread ID</MenuItem>
                <MenuItem onClick={() => copy(`ngertiin://code/${one.id}`)}>Thread link</MenuItem>
                <MenuItem onClick={() => copy(one.branch)}>Branch</MenuItem>
                <MenuItem onClick={() => copy(PROJECTS.find((p) => p.id === one.project)?.path ?? '')}>Path</MenuItem>
              </MenuContent>
            </MenuSubmenu>
            <MenuSeparator />
            <MenuItem
              icon={<Archive className="size-3.5" />}
              disabled={one.status === 'working'}
              title={one.status === 'working' ? 'Stop the run before archiving' : undefined}
              onClick={() => model.remove(ids)}
            >
              Archive
            </MenuItem>
            <MenuItem destructive icon={<Trash2 className="size-3.5" />} onClick={() => onDelete(ids)}>
              Delete…
            </MenuItem>
          </>
        ) : (
          <>
            <MenuGroup>
              <MenuGroupLabel>{n} threads</MenuGroupLabel>
              <SnoozeSubmenu label={`Snooze (${n})`} onPick={(until) => model.snooze(ids, until)} />
              <MenuItem icon={<Check className="size-3.5" />} onClick={() => model.settle(ids, true)}>
                Settle ({n})
              </MenuItem>
              <MenuItem icon={<MailOpen className="size-3.5" />} onClick={() => model.markUnread(ids, true)}>
                Mark unread ({n})
              </MenuItem>
            </MenuGroup>
            <MenuSeparator />
            <MenuItem destructive icon={<Trash2 className="size-3.5" />} onClick={() => onDelete(ids)}>
              Delete ({n})…
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}

function SnoozeSubmenu({ label = 'Snooze', onPick }: { label?: string; onPick: (until: string) => void }) {
  return (
    <MenuSubmenu>
      <MenuSubmenuTrigger icon={<AlarmClock className="size-3.5" />} chevron={<ChevronRight className="size-3" />}>
        {label}
      </MenuSubmenuTrigger>
      <MenuContent align="start" className="w-[200px] !bg-elevated">
        {SNOOZE_PRESETS.map((preset) => (
          <MenuItem key={preset} onClick={() => onPick(preset)}>
            {preset}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem onClick={() => onPick('Fri 14:00')}>Custom…</MenuItem>
      </MenuContent>
    </MenuSubmenu>
  )
}

/** A bottom shelf: label, count and chevron; folding keeps its place. */
function ShelfSection({ label, rows, open, onToggle, children }: { label: string; rows: number; open: boolean; onToggle: () => void; children: ReactNode }) {
  if (rows === 0) return null

  return (
    <div className="border-t border-line-control/50 pt-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={clsx(HOVER, 'flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-[12px] font-medium text-secondary')}
      >
        {label}
        <span className="tabular-nums text-tertiary">{rows}</span>
        <ChevronRight className={clsx('ml-auto size-3 text-tertiary transition-transform', open && 'rotate-90')} />
      </button>
      {open && <div className="space-y-0.5 pb-1">{children}</div>}
    </div>
  )
}

/** Today's project filter as T3's chip menu: All projects or one, plus folders. */
function ProjectFilter({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  return (
    <Menu>
      <Tooltip content="Filter by project">
        <MenuTrigger className={clsx(HOVER, 'flex size-8 shrink-0 items-center justify-center rounded-lg')}>
          {value ? <ProjectMark id={value} /> : <Layers className="size-3.5 text-tertiary" strokeWidth={1.8} />}
        </MenuTrigger>
      </Tooltip>
      <MenuContent side="bottom" align="start" className="w-[232px]">
        <MenuGroup>
          <MenuGroupLabel>Projects</MenuGroupLabel>
          <MenuItem icon={<Layers className="size-3.5" />} selected={value === null} onClick={() => onChange(null)}>
            All projects
          </MenuItem>
          {PROJECTS.map((p) => (
            <MenuItem
              key={p.id}
              icon={<ProjectMark id={p.id} />}
              selected={value === p.id}
              hint={<span className="tabular-nums">{THREADS.filter((t) => t.project === p.id && !t.settled).length}</span>}
              onClick={() => onChange(p.id)}
            >
              {p.name}
            </MenuItem>
          ))}
        </MenuGroup>
        <MenuSeparator />
        <MenuItem icon={<Folder className="size-3.5" />}>Group by Project</MenuItem>
        <MenuItem icon={<FolderPlus className="size-3.5" />}>Open folder or clone…</MenuItem>
      </MenuContent>
    </Menu>
  )
}

/**
 * Code mode, after T3 Code: search, project chip and compose on top; the open list with pinned
 * threads first; Working, Snoozed and Settled shelves pushed to the bottom.
 */
function CodeThreads({ toolbarEnd }: { toolbarEnd?: ReactNode }) {
  const model = useThreads()
  const [menu, setMenu] = useState<{ x: number; y: number; ids: string[] } | null>(null)
  const [deleting, setDeleting] = useState<string[] | null>(null)
  const [folded, setFolded] = useState<Set<Shelf>>(new Set(['settled']))
  const { clearSelection } = model

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && clearSelection()

    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  }, [clearSelection])

  const openMenu = (event: ReactMouseEvent, id: string) => {
    event.preventDefault()
    setMenu({ x: event.clientX, y: event.clientY, ids: model.selected.has(id) ? [...model.selected] : [id] })
  }
  const row = (t: Thread) => <ThreadRow key={t.id} thread={t} model={model} onMenu={openMenu} />
  const shelf = (key: Shelf, label: string) => {
    const rows = model.shelves(key)

    return (
      <ShelfSection
        label={label}
        rows={rows.length}
        open={!folded.has(key)}
        onToggle={() => setFolded((f) => new Set(f.has(key) ? [...f].filter((k) => k !== key) : [...f, key]))}
      >
        {rows.map(row)}
      </ShelfSection>
    )
  }

  return (
    <>
      <div className="flex items-center gap-1 px-2 pb-1.5">
        <button type="button" className={clsx(HOVER, 'flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-[13px] text-tertiary')}>
          <Search className="size-3.5 shrink-0" strokeWidth={1.8} />
          <span className="truncate">Search</span>
          <Kbd combo="mod+k" className="ml-auto" />
        </button>
        <ProjectFilter value={model.project} onChange={model.setProject} />
        <IconButton label="New thread" shortcut="⌘N" icon={<SquarePen />} />
        {toolbarEnd}
      </div>

      {model.selected.size > 1 && (
        <div className="mx-2 mb-1 flex h-7 items-center gap-1 rounded-lg bg-state-selected px-2 text-[12px] text-secondary">
          <span className="tabular-nums">{model.selected.size} selected</span>
          <button type="button" onClick={model.clearSelection} className="ml-auto hover:text-primary">
            Clear <Kbd combo="esc" className="ml-1" />
          </button>
        </div>
      )}

      <nav key="code" className="sidebar-swap-in workspace-flat-sidebar flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-2 pb-2 scrollbar-thin scrollbar-overlay">
        <div className="space-y-0.5 pb-2">{model.list.map(row)}</div>
        <div className="mt-auto">
          {shelf('working', 'Working')}
          {shelf('snoozed', 'Snoozed')}
          {shelf('settled', 'Settled')}
        </div>
      </nav>

      {menu && (
        <ThreadMenu at={menu} ids={menu.ids} model={model} onClose={() => setMenu(null)} onDelete={(ids) => setDeleting(ids)} />
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={deleting && deleting.length > 1 ? `Delete ${deleting.length} threads?` : 'Delete thread?'}
        description="The transcript and its worktree are removed. The branch stays."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleting) model.remove(deleting)
          setDeleting(null)
        }}
        onClose={() => setDeleting(null)}
      />
    </>
  )
}

/* ---------- Flow: today's list, with the project tree gone (plan: Flow) ---------- */

function FlowBody() {
  const [active, setActive] = useState('home')
  const nav = [{ key: 'home', label: 'Home', icon: House }, ...SHARED_NAV]

  return (
    <nav key="flow" className="sidebar-swap-in workspace-flat-sidebar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-2 scrollbar-thin scrollbar-overlay">
      <div className={clsx(SIDEBAR_GROUP_ITEMS_CLASS, SIDEBAR_GROUP_GAP_CLASS)}>
        {nav.map((n) => (
          <SidebarNavItem
            key={n.key}
            compact
            icon={<SidebarNavIcon icon={n.icon} />}
            label={n.label}
            badge={'badge' in n ? n.badge : undefined}
            active={active === n.key}
            onClick={() => setActive(n.key)}
          />
        ))}
      </div>
      <div className={SIDEBAR_GROUP_GAP_CLASS}>
        <div className={SIDEBAR_GROUP_TITLE_CLASS}>Channels</div>
        <div className={SIDEBAR_GROUP_ITEMS_CLASS}>
          {BOTS.map((b) => (
            <SidebarNavItem
              key={b.id}
              compact
              icon={<AgentAvatar agentId={b.id} avatar={newPixelAvatarId(b.id)} avatarBackground="none" size={20} looping={b.state === 'running'} showBadge={false} />}
              label={b.name}
              trailing={
                b.state === 'running' ? <StatusDot tone="running" label="Working" /> : b.state === 'attention' ? <StatusDot tone="attention" label="Needs your input" /> : b.state === 'unread' ? <StatusDot tone="unread" label="Unread reply" /> : null
              }
              active={active === b.id}
              onClick={() => setActive(b.id)}
            />
          ))}
        </div>
      </div>
      <div className={SIDEBAR_GROUP_GAP_CLASS}>
        <div className={SIDEBAR_GROUP_TITLE_CLASS}>Tasks</div>
        <div className={SIDEBAR_GROUP_ITEMS_CLASS}>
          {FLOW_TASKS.map((task) => (
            <SidebarNavItem key={task} compact icon={null} label={task} active={active === task} onClick={() => setActive(task)} />
          ))}
        </div>
      </div>
    </nav>
  )
}

/* ---------- toggles ---------- */

type ToggleProps = { mode: Mode; setMode: (mode: Mode) => void }

const FLOW_ICON = MessagesSquare
const CODE_ICON = SquareTerminal

/** A · A full-width segmented control under the header; the thumb slides. */
function ToggleSegmented({ mode, setMode }: ToggleProps) {
  return (
    <div className="px-2.5 pb-2">
      <div role="tablist" className="relative grid h-8 grid-cols-2 rounded-[10px] bg-[var(--sidebar-overlay-hover)] p-0.5">
        <span
          aria-hidden
          className="absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-lg bg-surface-raised shadow-sm ring-1 ring-line-control/60 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: mode === 'code' ? 'translateX(100%)' : 'none' }}
        />
        {(['flow', 'code'] as const).map((m) => {
          const Icon = m === 'flow' ? FLOW_ICON : CODE_ICON

          return (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={clsx(
                'relative z-10 flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors',
                mode === m ? 'text-primary' : 'text-tertiary hover:text-secondary',
              )}
            >
              <Icon className="size-3.5" strokeWidth={1.8} />
              {m === 'flow' ? 'Flow' : 'Code'}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** B · The mode is the page title: two words, the current one in ink, with a ⌘N action. */
function ToggleTitle({ mode, setMode }: ToggleProps) {
  return (
    <div className="flex items-end gap-3 px-4 pb-2.5 pt-0.5">
      {(['flow', 'code'] as const).map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={() => setMode(m)}
          className={clsx(
            'relative text-[19px] font-semibold tracking-tight transition-colors',
            mode === m ? 'text-primary' : 'text-tertiary/60 hover:text-tertiary',
          )}
        >
          {m === 'flow' ? 'Flow' : 'Code'}
          {m === 'code' && mode === 'flow' && codeNeedsYou > 0 && (
            <StatusDot tone="attention" label="A Code Task needs you" className="absolute -right-2 top-1" />
          )}
        </button>
      ))}
      <span className="ml-auto pb-0.5">
        <IconButton label={mode === 'code' ? 'New Task' : 'New chat'} shortcut="⌘N" icon={<Plus />} />
      </span>
    </div>
  )
}

/** C · Two live cards: each mode shows what waits in it, so the switch also reports. */
function ToggleCards({ mode, setMode }: ToggleProps) {
  const cards = [
    { m: 'flow' as const, icon: FLOW_ICON, label: 'Flow', line: <><StatusDot tone="unread" label="Unread" /> 3 unread</> },
    { m: 'code' as const, icon: CODE_ICON, label: 'Code', line: <><Loader2 className="size-3 animate-spin" /> {working} working</> },
  ]

  return (
    <div className="grid grid-cols-2 gap-1.5 px-2.5 pb-2.5">
      {cards.map(({ m, icon: Icon, label, line }) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={() => setMode(m)}
          className={clsx(
            'flex flex-col items-start gap-1 rounded-xl px-2.5 py-2 text-left transition-[background-color,box-shadow] duration-200',
            mode === m ? 'bg-surface-raised ring-1 ring-line-control/70' : 'hover:bg-[var(--sidebar-overlay-hover)]',
          )}
        >
          <span className={clsx('flex items-center gap-1.5 text-[13px] font-medium', mode === m ? 'text-primary' : 'text-secondary')}>
            <Icon className="size-3.5" strokeWidth={1.8} />
            {label}
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-tertiary">{line}</span>
        </button>
      ))}
    </div>
  )
}

/** D · An icon-only pill that shares a row with the scope (Home in Flow, the project in Code). */
function TogglePill({ mode, setMode, scope }: ToggleProps & { scope: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 px-2 pb-2">
      <div className="min-w-0 flex-1">{scope}</div>
      <PillSwitch mode={mode} setMode={setMode} />
    </div>
  )
}

function PillSwitch({ mode, setMode }: ToggleProps) {
  return (
    <Tooltip content={mode === 'flow' ? 'Switch to Code' : 'Switch to Flow'}>
      <button
        type="button"
        role="switch"
        aria-checked={mode === 'code'}
        aria-label="Code mode"
        onClick={() => setMode(mode === 'flow' ? 'code' : 'flow')}
        className="relative flex h-8 w-[60px] shrink-0 items-center justify-between rounded-full bg-[var(--sidebar-overlay-hover)] px-2 text-tertiary"
      >
        <span
          aria-hidden
          className="absolute left-0.5 top-0.5 size-7 rounded-full bg-surface-raised shadow-sm ring-1 ring-line-control/60 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: mode === 'code' ? 'translateX(28px)' : 'none' }}
        />
        <FLOW_ICON className={clsx('relative size-3.5 transition-colors', mode === 'flow' && 'text-primary')} strokeWidth={1.8} />
        <CODE_ICON className={clsx('relative size-3.5 transition-colors', mode === 'code' && 'text-primary')} strokeWidth={1.8} />
      </button>
    </Tooltip>
  )
}

/* ---------- options: the toggle varies, Code is T3's list in all four ---------- */

type OptionProps = { mode: Mode; setMode: (mode: Mode) => void }

function OptionA({ mode, setMode }: OptionProps) {
  return (
    <>
      <ToggleSegmented mode={mode} setMode={setMode} />
      {mode === 'flow' ? <FlowBody /> : <CodeThreads />}
    </>
  )
}

function OptionB({ mode, setMode }: OptionProps) {
  return (
    <>
      <ToggleTitle mode={mode} setMode={setMode} />
      {mode === 'flow' ? <FlowBody /> : <CodeThreads />}
    </>
  )
}

function OptionC({ mode, setMode }: OptionProps) {
  return (
    <>
      <ToggleCards mode={mode} setMode={setMode} />
      {mode === 'flow' ? <FlowBody /> : <CodeThreads />}
    </>
  )
}

function OptionD({ mode, setMode }: OptionProps) {
  if (mode === 'code') return <CodeThreads toolbarEnd={<PillSwitch mode={mode} setMode={setMode} />} />

  return (
    <>
      <TogglePill
        mode={mode}
        setMode={setMode}
        scope={
          <span className="flex h-8 items-center gap-2 px-2 text-[13px] font-medium text-primary">
            <House className="size-3.5 text-tertiary" strokeWidth={1.8} /> Everyday work
          </span>
        }
      />
      <FlowBody />
    </>
  )
}

const OPTIONS = [
  {
    key: 'A',
    name: 'Segmented',
    note: 'Toggle segmented selebar sidebar dengan thumb yang bergeser.',
    View: OptionA,
  },
  {
    key: 'B',
    name: 'Title',
    note: 'Mode jadi judul halaman: "Flow  Code", yang aktif berwarna tinta; dot attention di "Code" bila ada thread yang menunggu.',
    View: OptionB,
  },
  {
    key: 'C',
    name: 'Live cards',
    note: 'Toggle berupa dua kartu yang juga melapor: jumlah unread di Flow, jumlah yang sedang bekerja di Code.',
    View: OptionC,
  },
  {
    key: 'D',
    name: 'Pill',
    note: 'Switch ikon kecil. Di Flow berbagi baris dengan "Everyday work"; di Code menempel di ujung toolbar T3 (search, project, compose).',
    View: OptionD,
  },
] as const

function Window({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-[720px] overflow-hidden rounded-xl border border-line-control bg-appBg">
      <aside className="sidebar-surface relative z-10 flex w-[272px] shrink-0 flex-col">{children}</aside>
      <div className="m-2 ml-0 flex flex-1 items-center justify-center rounded-lg bg-surface-sheet text-[12.5px] text-tertiary">
        Content
      </div>
    </div>
  )
}

function Variant({ option, mode, setMode }: { option: (typeof OPTIONS)[number]; mode: Mode; setMode: (mode: Mode) => void }) {
  const { View } = option

  return (
    <Window>
      <SidebarHeaderBar collapsed={false} onToggleCollapse={() => {}} canGoBack={false} canGoForward={false} onSearch={() => {}} />
      <View mode={mode} setMode={setMode} />
      <SidebarFooter
        teamSegment={{ label: 'Ngertiin Labs', icon: <Avatar name="Ngertiin Labs" size={16} className="!rounded-[5px] !shadow-none" /> }}
        user={{ id: 'u1', name: 'Vito Andareas', email: 'vito@ngertiin.dev' } as UserInfo}
        onLogout={() => {}}
        onOpenComputers={() => {}}
        onOpenSettings={() => {}}
        onCreateTeam={() => {}}
        onOpenUserSettings={() => {}}
      />
    </Window>
  )
}

function Page() {
  const [light, setLight] = useState(document.documentElement.classList.contains('light'))
  const [focus, setFocus] = useState<string | null>(location.hash.slice(1) || null)
  const [modes, setModes] = useState<Record<string, Mode>>({ A: 'code', B: 'code', C: 'code', D: 'code' })
  const chip = (on: boolean) =>
    clsx('flex h-7 items-center gap-1.5 rounded-lg px-2.5 transition-colors', on ? 'bg-state-selected text-primary' : 'text-secondary hover:bg-state-hover')
  const setAll = (mode: Mode) => setModes({ A: mode, B: mode, C: mode, D: mode })

  return (
    <div className="h-screen overflow-y-auto bg-surface-canvas text-primary">
      <div className="mx-auto max-w-[1440px] px-6 pb-20 pt-8">
        <h1 className="text-[20px] font-semibold">Sidebar · Flow / Code</h1>
        <p className="mt-1 max-w-[780px] text-[13px] text-secondary">
          Dari plans/flow-and-code.md (FC-01, FC-07A). Semua opsi memakai sidebar saat ini: header bar,
          daftar Flow dan footer badge asli. Yang bervariasi hanya toggle mode. Daftar Code di keempat opsi
          mengadopsi sidebar T3 Code: baris tiga baris, shelf Working/Snoozed/Settled di bawah, klik kanan
          (Pin, Snooze, Settle, Mark unread, Rename, Copy, Archive, Delete), ⌘/Shift-klik untuk multi-select
          + aksi massal, Esc untuk batal pilih, double-click untuk rename.
        </p>

        <div className="sticky top-0 z-20 -mx-6 mt-4 flex flex-wrap items-center gap-1 bg-surface-canvas px-6 py-3 text-[13px]">
          {[null, ...OPTIONS.map((o) => o.key)].map((k) => (
            <button
              key={k ?? 'all'}
              type="button"
              onClick={() => {
                setFocus(k)
                location.hash = k ?? ''
              }}
              className={chip(focus === k)}
            >
              {k ? `${k} · ${OPTIONS.find((o) => o.key === k)!.name}` : 'All'}
            </button>
          ))}
          <span className="mx-2 h-4 w-px bg-line-control" />
          <button type="button" onClick={() => setAll('flow')} className={chip(false)}>
            All Flow
          </button>
          <button type="button" onClick={() => setAll('code')} className={chip(false)}>
            All Code
          </button>
          <button
            type="button"
            onClick={() => {
              document.documentElement.classList.toggle('light', !light)
              setLight(!light)
            }}
            className={clsx(chip(false), 'ml-auto')}
          >
            <Monitor className="size-3.5" /> {light ? 'Ink' : 'Paper'}
          </button>
        </div>

        <div
          className="mt-6 grid gap-x-6 gap-y-10"
          style={{ gridTemplateColumns: focus ? 'minmax(0, 760px)' : 'repeat(auto-fit, minmax(420px, 1fr))' }}
        >
          {OPTIONS.filter((o) => !focus || o.key === focus).map((option) => (
            <section key={option.key}>
              <h2 className="text-[14px] font-semibold">
                <span className="text-tertiary">{option.key}</span> · {option.name}
              </h2>
              <p className="mb-3 mt-1 min-h-[54px] text-[12.5px] text-secondary">{option.note}</p>
              <Variant option={option} mode={modes[option.key]} setMode={(mode) => setModes((m) => ({ ...m, [option.key]: mode }))} />
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <Page />
    </ThemeProvider>
  </StrictMode>,
)
