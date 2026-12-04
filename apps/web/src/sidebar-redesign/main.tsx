// Sidebar redesign options built from the app's own sidebar components and tokens.
// Dummy data + a fake activity loop; not wired to the app.
/* eslint-disable react-refresh/only-export-components, max-lines, @typescript-eslint/no-non-null-assertion, sonarjs/pseudo-random, sonarjs/no-duplicate-string, max-lines-per-function -- standalone design prototype entry */
import clsx from 'clsx'
import {
  Archive,
  Bot as BotIcon,
  ChartNoAxesColumn,
  ChevronDown,
  Columns3,
  Folder,
  FolderPlus,
  Inbox,
  ListTodo,
  Loader2,
  MessagesSquare,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Plus,
  Search,
  Settings,
  SquarePen,
} from 'lucide-react'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import '../index.css'
import '../styles/transitions-root.css'
import '../styles/transitions.css'
import '../components/sidebar/sidebar-pages.css'
import { AgentAvatar } from '../components/agent/AgentAvatar'
import { AgentProviderIcon } from '../components/agent/panel/icons'
import { BotsModeIcon } from '../components/sidebar/BotsModeIcon'
import {
  SIDEBAR_GROUP_GAP_CLASS,
  SIDEBAR_GROUP_ITEMS_CLASS,
  SIDEBAR_GROUP_TITLE_CLASS,
  SidebarNavIcon,
  SidebarNavItem,
} from '../components/SidebarNavItem'
import { PX_PIN } from '../components/ui/chatGlyphs'
import { CountBadge } from '../components/ui/count-badge'
import { IconButton } from '../components/ui/icon-button'
import { Kbd } from '../components/ui/kbd'
import { PixelIcon } from '../components/ui/PixelIcon'
import { StatusDot } from '../components/ui/status-dot'
import { newPixelAvatarId } from '../lib/botAvatars'

import type { AgentProvider } from '../types/runtime'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/* ---------- fake live data ---------- */

type Status = 'running' | 'idle' | 'waiting' | 'unread'
type Bot = {
  id: string
  name: string
  status: Status
  line: string
  time: string
  unread: number
  /** When the current run started, for the elapsed timer. */
  since?: number
}

const STEPS = [
  'Reading scheduler.ts',
  'Running tests',
  'Editing redis.config.ts',
  'Searching the codebase',
  'Opening a pull request',
  'Checking k8s pods',
  'Writing release notes',
]

const SEED: Bot[] = [
  {
    id: 'bot-aria',
    name: 'Aria',
    status: 'running',
    line: STEPS[0],
    time: 'now',
    unread: 0,
    since: Date.now() - 74_000,
  },
  {
    id: 'bot-citra',
    name: 'Citra Review',
    status: 'waiting',
    line: 'Include desktop changes?',
    time: '5m',
    unread: 1,
  },
  {
    id: 'bot-dewa',
    name: 'Dewa Infra',
    status: 'running',
    line: STEPS[5],
    time: 'now',
    unread: 0,
    since: Date.now() - 212_000,
  },
  {
    id: 'bot-eka',
    name: 'Eka Docs',
    status: 'unread',
    line: 'PR #412 is ready for review',
    time: '12m',
    unread: 2,
  },
  {
    id: 'bot-bima',
    name: 'Bima Ops',
    status: 'idle',
    line: 'Rotated the staging certs',
    time: '3h',
    unread: 0,
  },
  {
    id: 'bot-fajar',
    name: 'Fajar QA',
    status: 'idle',
    line: 'All 214 checks passed',
    time: '1d',
    unread: 0,
  },
]

const PROJECTS = ['ngertiin desktop', 'Cluster migration', 'Docs refresh']
const TASKS = ['Fix scheduler Redis port', 'Audit k8s cost report', 'Release notes v0.131']

const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]

function advance(b: Bot): Bot {
  if (b.status !== 'running') return b
  if (Math.random() < 0.12)
    return {
      ...b,
      status: 'unread',
      unread: 1,
      line: `Done. Opened PR #${String(400 + Math.floor(Math.random() * 99))}`,
    }

  return Math.random() < 0.5 ? { ...b, line: pick(STEPS) } : b
}

const start = (b: Bot): Bot => ({
  ...b,
  status: 'running',
  line: pick(STEPS),
  time: 'now',
  unread: 0,
  since: Date.now(),
})

/** One shared loop: running bots change step and sometimes finish into an unread reply. */
function useLiveBots() {
  const [bots, setBots] = useState(SEED)
  const [live, setLive] = useState(true)

  useEffect(() => {
    if (!live) return
    const id = setInterval(() => {
      setBots((bs) => bs.map(advance))
    }, 1800)

    return () => clearInterval(id)
  }, [live])

  const set = (id: string, patch: (b: Bot) => Partial<Bot>) => {
    setBots((bs) => bs.map((b) => (b.id === id ? { ...b, ...patch(b) } : b)))
  }

  return {
    bots,
    live,
    setLive,
    reset: () => setBots(SEED),
    read: (id: string) => {
      set(id, (b) => (b.status === 'unread' ? { status: 'idle', unread: 0 } : { unread: 0 }))
    },
    toggle: (id: string) => {
      set(id, (b) =>
        b.status === 'running' ? { status: 'idle', line: 'Stopped', time: 'now' } : start(b),
      )
    },
    runAll: () => setBots((bs) => bs.map((b) => (b.status === 'running' ? b : start(b)))),
  }
}

type Live = ReturnType<typeof useLiveBots>

/* ---------- shared pieces (all app components) ---------- */

function Face({ bot, size = 24 }: { bot: Bot; size?: number }) {
  return (
    <AgentAvatar
      agentId={bot.id}
      avatar={newPixelAvatarId(bot.id)}
      avatarBackground="none"
      size={size}
      looping={bot.status === 'running'}
      showBadge={false}
    />
  )
}

/** The row's state at its right edge, the way ChatRowStatus draws it. */
function RowState({ bot }: { bot: Bot }) {
  if (bot.status === 'running')
    return <Loader2 aria-label="Working" className="size-3.5 shrink-0 animate-spin text-tertiary" />
  if (bot.status === 'waiting') return <StatusDot tone="attention" label="Needs your input" />
  if (bot.status === 'unread') return <StatusDot tone="unread" label="Unread reply" />

  return null
}

/** Run/Stop inside a row: a span button, like the row's More button, since the row itself is a button. */
function RowRunAction({ bot, live }: { bot: Bot; live: Live }) {
  const running = bot.status === 'running'
  const run = (e: { stopPropagation: () => void; preventDefault: () => void }) => {
    e.stopPropagation()
    e.preventDefault()
    live.toggle(bot.id)
  }

  return (
    <span
      role="button"
      tabIndex={0}
      aria-label={running ? `Stop ${bot.name}` : `Run ${bot.name}`}
      title={running ? 'Stop' : 'Run'}
      onClick={run}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') run(e)
      }}
      className="inline-flex size-5 shrink-0 items-center justify-center rounded text-tertiary outline-none hover:bg-[var(--sidebar-overlay-hover)] hover:text-main focus-visible:bg-[var(--sidebar-overlay-hover)] focus-visible:text-main"
    >
      {running ? (
        <Pause className="size-3.5" strokeWidth={1.8} />
      ) : (
        <Play className="size-3.5" strokeWidth={1.8} />
      )}
    </span>
  )
}

function RunAction({ bot, live }: { bot: Bot; live: Live }) {
  const running = bot.status === 'running'

  return (
    <IconButton
      size="sm"
      label={running ? 'Stop' : 'Run'}
      icon={running ? <Pause /> : <Play />}
      onClick={(e) => {
        e.stopPropagation()
        live.toggle(bot.id)
      }}
    />
  )
}

/** The preview line of a two-line row: the current step while running, swapped in place. */
function Preview({ bot }: { bot: Bot }) {
  return (
    <span key={bot.line} className="sidebar-swap-in text-[12px] text-tertiary">
      {bot.line}
    </span>
  )
}

function Group({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(true)

  return (
    <div className={SIDEBAR_GROUP_GAP_CLASS}>
      <div className="group/heading flex items-center pr-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={clsx(
            SIDEBAR_GROUP_TITLE_CLASS,
            'flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-secondary',
          )}
        >
          {title}
          <ChevronDown
            className={clsx(
              'size-3 opacity-0 transition group-hover/heading:opacity-100',
              !open && '-rotate-90',
            )}
          />
        </button>
        <span className="opacity-0 transition-opacity group-hover/heading:opacity-100">
          {action}
        </span>
      </div>
      {open && <div className={SIDEBAR_GROUP_ITEMS_CLASS}>{children}</div>}
    </div>
  )
}

const NAV: { key: string; icon: LucideIcon; label: string; badge?: number }[] = [
  { key: 'inbox', icon: Inbox, label: 'Inbox', badge: 3 },
  { key: 'tasks', icon: ListTodo, label: 'Tasks' },
  { key: 'board', icon: Columns3, label: 'Board' },
  { key: 'stats', icon: ChartNoAxesColumn, label: 'Stats' },
]

function TeamRow({ trailing }: { trailing?: ReactNode }) {
  return (
    <div className="flex h-12 items-center gap-2 pl-3 pr-2">
      <span className="flex size-6 items-center justify-center rounded-md bg-surface-raised text-[12px] font-semibold text-primary">
        N
      </span>
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-1 text-[14px] font-semibold text-primary"
      >
        <span className="truncate">ngertiin</span>
        <ChevronDown className="size-3.5 text-tertiary" />
      </button>
      {trailing}
    </div>
  )
}

function SearchField() {
  return (
    <button
      type="button"
      className="flex h-8 w-full items-center gap-2 rounded-lg bg-state-hover px-2.5 text-[13px] text-tertiary transition-colors hover:text-secondary"
    >
      <Search className="size-3.5" strokeWidth={1.8} />
      <span className="flex-1 text-left">Search</span>
      <Kbd combo="⌘K" />
    </button>
  )
}

function Account() {
  return (
    <div className="flex items-center gap-2.5 px-3 py-2.5">
      <span className="flex size-7 items-center justify-center rounded-full bg-surface-raised text-[12px] font-medium text-primary">
        V
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[13px] text-primary">Vito</span>
        <span className="flex items-center gap-1.5 text-[11.5px] text-tertiary">
          <StatusDot tone="running" label="Online" /> MacBook
        </span>
      </span>
      <IconButton label="Settings" icon={<Settings />} />
    </div>
  )
}

function BotRow({
  bot,
  live,
  active,
  onSelect,
}: {
  bot: Bot
  live: Live
  active: boolean
  onSelect: () => void
}) {
  return (
    <SidebarNavItem
      twoLine
      icon={<Face bot={bot} size={32} />}
      label={bot.name}
      time={bot.time}
      badge={bot.unread}
      preview={<Preview bot={bot} />}
      trailing={<RowState bot={bot} />}
      hoverActions={<RowRunAction bot={bot} live={live} />}
      active={active}
      onClick={() => {
        onSelect()
        live.read(bot.id)
      }}
    />
  )
}

/* ---------- A · Tidy list ---------- */

/** Today's structure, reordered: nav, then Bots as two-line rows with their live step, then Projects. */
function OptionA({ live }: { live: Live }) {
  const [active, setActive] = useState('bot-aria')
  const working = live.bots.filter((b) => b.status === 'running').length

  return (
    <>
      <TeamRow trailing={<IconButton label="New bot" shortcut="⌘N" icon={<SquarePen />} />} />
      <div className="px-2.5 pb-3">
        <SearchField />
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 scrollbar-thin">
        <div className={clsx(SIDEBAR_GROUP_ITEMS_CLASS, SIDEBAR_GROUP_GAP_CLASS)}>
          {NAV.filter((n) => n.key !== 'tasks').map((n) => (
            <SidebarNavItem
              key={n.key}
              compact
              icon={<SidebarNavIcon icon={n.icon} />}
              label={n.label}
              badge={n.badge}
              active={active === n.key}
              onClick={() => setActive(n.key)}
            />
          ))}
        </div>
        <Group
          title={working ? `Bots · ${String(working)} working` : 'Bots'}
          action={<IconButton size="sm" label="New bot" icon={<Plus />} />}
        >
          {live.bots.map((b) => (
            <BotRow
              key={b.id}
              bot={b}
              live={live}
              active={active === b.id}
              onSelect={() => setActive(b.id)}
            />
          ))}
        </Group>
        <Group title="Tasks" action={<IconButton size="sm" label="New task" icon={<Plus />} />}>
          {TASK_ROWS.map((task) => (
            <SidebarNavItem
              key={task.id}
              compact
              icon={
                <AgentProviderIcon provider={task.provider} style={{ width: 16, height: 16 }} />
              }
              label={task.title}
              trailing={<TaskState state={task.state} />}
              active={active === task.id}
              onClick={() => setActive(task.id)}
            />
          ))}
        </Group>
        <Group title="Projects">
          {PROJECTS.map((p) => (
            <SidebarNavItem
              key={p}
              compact
              icon={<SidebarNavIcon icon={Folder} />}
              label={p}
              active={active === p}
              onClick={() => setActive(p)}
            />
          ))}
        </Group>
      </nav>
      <Account />
    </>
  )
}

/* ---------- B · Rail + list ---------- */

/** A narrow rail for places and bot faces; the list beside it shows what the chosen bot is doing. */
function OptionB({ live }: { live: Live }) {
  const [sel, setSel] = useState('bot-aria')
  const [task, setTask] = useState(TASKS[0])
  const bot = live.bots.find((b) => b.id === sel)!

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-14 shrink-0 flex-col items-center gap-1 py-3">
        {NAV.slice(0, 3).map((n) => (
          <span key={n.key} className="relative">
            <IconButton size="lg" label={n.label} icon={<n.icon strokeWidth={1.8} />} />
            {n.badge ? (
              <CountBadge size="sm" count={n.badge} className="absolute -right-1 -top-1" />
            ) : null}
          </span>
        ))}
        <span className="my-2 h-px w-5 bg-line-control" />
        <div className="flex min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto">
          {live.bots.map((b) => (
            <button
              key={b.id}
              type="button"
              title={b.name}
              onClick={() => {
                setSel(b.id)
                live.read(b.id)
              }}
              className={clsx(
                'relative flex size-10 items-center justify-center rounded-xl transition-colors',
                sel === b.id ? 'bg-state-selected' : 'hover:bg-state-hover',
              )}
            >
              <Face bot={b} size={28} />
              <span className="absolute bottom-0.5 right-0.5 flex">
                {b.status === 'running' ? (
                  <StatusDot tone="running" label="Working" />
                ) : (
                  <RowState bot={b} />
                )}
              </span>
            </button>
          ))}
          <IconButton size="lg" label="New bot" icon={<Plus />} />
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 items-center gap-2.5 pl-2 pr-2">
          <Face bot={bot} size={28} />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[14px] font-semibold text-primary">
              {bot.name}
            </span>
            <span
              key={bot.line}
              className="sidebar-swap-in block truncate text-[12px] text-tertiary"
            >
              {bot.line}
            </span>
          </span>
          <RunAction bot={bot} live={live} />
        </div>
        <div className="px-2 pb-3">
          <SearchField />
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-2 scrollbar-thin">
          <Group title="Chats" action={<IconButton size="sm" label="New chat" icon={<Plus />} />}>
            {TASKS.map((t, i) => (
              <SidebarNavItem
                key={t}
                compact
                icon={null}
                label={t}
                active={task === t}
                trailing={
                  i === 0 && bot.status === 'running' ? (
                    <Loader2 className="size-3.5 animate-spin text-tertiary" />
                  ) : undefined
                }
                onClick={() => setTask(t)}
              />
            ))}
          </Group>
          <Group title="Projects">
            {PROJECTS.map((p) => (
              <SidebarNavItem
                key={p}
                compact
                icon={<SidebarNavIcon icon={Folder} />}
                label={p}
                active={task === p}
                onClick={() => setTask(p)}
              />
            ))}
          </Group>
        </nav>
        <Account />
      </div>
    </div>
  )
}

/* ---------- C · By state ---------- */

const BUCKETS: { title: string; match: (b: Bot) => boolean }[] = [
  { title: 'Needs you', match: (b) => b.status === 'waiting' || b.status === 'unread' },
  { title: 'Working', match: (b) => b.status === 'running' },
  { title: 'Recent', match: (b) => b.status === 'idle' },
]

/** Bots sorted by what they need from you; rows move between groups as their state changes. */
function OptionC({ live }: { live: Live }) {
  const [active, setActive] = useState('bot-citra')
  const [tab, setTab] = useState('Bots')

  return (
    <>
      <TeamRow
        trailing={
          <>
            <IconButton label="Search" shortcut="⌘K" icon={<Search />} />
            <IconButton label="New bot" shortcut="⌘N" icon={<SquarePen />} />
          </>
        }
      />
      <div className="mx-2.5 mb-3 grid grid-cols-3 gap-0.5 rounded-lg bg-state-hover p-0.5 text-[12.5px]">
        {['Bots', 'Tasks', 'Inbox'].map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={clsx(
              'flex h-7 items-center justify-center gap-1.5 rounded-md transition-colors',
              tab === k
                ? 'bg-surface-raised font-medium text-primary'
                : 'text-tertiary hover:text-secondary',
            )}
          >
            {k}
            {k === 'Inbox' && <CountBadge size="sm" count={3} />}
          </button>
        ))}
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 scrollbar-thin">
        {BUCKETS.map(({ title, match }) => {
          const bots = live.bots.filter(match)

          if (bots.length === 0) return null

          return (
            <Group key={title} title={`${title} · ${String(bots.length)}`}>
              {bots.map((b) => (
                <div key={b.id} className="sidebar-swap-in">
                  <BotRow
                    bot={b}
                    live={live}
                    active={active === b.id}
                    onSelect={() => setActive(b.id)}
                  />
                </div>
              ))}
            </Group>
          )
        })}
      </nav>
      <Account />
    </>
  )
}

/* ---------- D · Console ---------- */

/** Dense and quiet: places as one icon row, bots as single lines, and a working bot's step underneath as a live log line. */
function OptionD({ live }: { live: Live }) {
  const [active, setActive] = useState('bot-aria')
  const working = live.bots.filter((b) => b.status === 'running').length
  const waiting = live.bots.filter((b) => b.status === 'waiting').length

  return (
    <>
      <TeamRow
        trailing={
          <>
            <IconButton label="Search" shortcut="⌘K" icon={<Search />} />
            <IconButton label="New bot" shortcut="⌘N" icon={<SquarePen />} />
          </>
        }
      />
      <div className="flex items-center gap-0.5 px-2 pb-2">
        {NAV.map((n) => (
          <span key={n.key} className="relative">
            <IconButton
              label={n.label}
              icon={<n.icon strokeWidth={1.8} />}
              className={active === n.key ? 'bg-state-selected !text-primary' : undefined}
              onClick={() => setActive(n.key)}
            />
            {n.badge ? (
              <CountBadge size="sm" count={n.badge} className="absolute -right-1 -top-1" />
            ) : null}
          </span>
        ))}
      </div>
      <div className="mx-2.5 mb-3 flex items-center gap-3 rounded-lg bg-state-hover px-2.5 py-2 font-mono text-[11.5px] text-secondary">
        <span className="flex items-center gap-1.5">
          <StatusDot tone="running" label="Working" />
          {working} working
        </span>
        <span className="flex items-center gap-1.5">
          <StatusDot tone="attention" label="Needs you" />
          {waiting} waiting
        </span>
        <span className="ml-auto text-tertiary">{live.bots.length} bots</span>
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 scrollbar-thin">
        <Group title="Bots" action={<IconButton size="sm" label="New bot" icon={<Plus />} />}>
          {live.bots.map((b) => (
            <div key={b.id}>
              <SidebarNavItem
                compact
                icon={<Face bot={b} size={22} />}
                label={b.name}
                badge={b.unread}
                trailing={<RowState bot={b} />}
                hoverActions={<RowRunAction bot={b} live={live} />}
                active={active === b.id}
                onClick={() => {
                  setActive(b.id)
                  live.read(b.id)
                }}
              />
              {b.status === 'running' && (
                <div className="ml-[19px] flex h-6 items-center gap-1.5 border-l border-line-control pl-[17px] font-mono text-[11.5px] text-tertiary">
                  <span key={b.line} className="sidebar-swap-in truncate">
                    {b.line}
                  </span>
                  <span className="h-3 w-[5px] shrink-0 animate-pulse bg-status-success" />
                </div>
              )}
            </div>
          ))}
        </Group>
        <Group title="Projects">
          {PROJECTS.map((p) => (
            <SidebarNavItem
              key={p}
              compact
              icon={<SidebarNavIcon icon={Folder} />}
              label={p}
              active={active === p}
              onClick={() => setActive(p)}
            />
          ))}
        </Group>
      </nav>
      <Account />
    </>
  )
}

/* ---------- E · Peek rail ---------- */

/** The collapsed sidebar: places, then every bot's face with its state, then you. */
function Rail({ live, top }: { live: Live; top?: ReactNode }) {
  return (
    <div className="flex w-16 shrink-0 flex-col items-center gap-1 py-3">
      {top}
      <span className="mb-2 flex size-7 items-center justify-center rounded-md bg-surface-raised text-[12px] font-semibold text-primary">
        N
      </span>
      {NAV.slice(0, 3).map((n) => (
        <span key={n.key} className="relative">
          <IconButton size="lg" label={n.label} icon={<n.icon strokeWidth={1.8} />} />
          {n.badge ? (
            <CountBadge size="sm" count={n.badge} className="absolute -right-1 -top-1" />
          ) : null}
        </span>
      ))}
      <span className="my-2 h-px w-6 bg-line-control" />
      <div className="flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto">
        {live.bots.map((b) => (
          <span key={b.id} className="relative flex size-10 items-center justify-center">
            <Face bot={b} size={30} />
            <span className="absolute bottom-1 right-1 flex">
              {b.status === 'running' ? (
                <StatusDot tone="running" label="Working" />
              ) : (
                <RowState bot={b} />
              )}
            </span>
          </span>
        ))}
      </div>
      <span className="flex size-8 items-center justify-center rounded-full bg-surface-raised text-[12px] font-medium text-primary">
        V
      </span>
    </div>
  )
}

/** Collapsed by default to a 64px rail of faces; hovering it floats the full list over the content. */
function OptionE({ live }: { live: Live }) {
  const [peek, setPeek] = useState(false)
  const [active, setActive] = useState('bot-aria')

  return (
    <div
      className="relative flex min-h-0 flex-1"
      onMouseEnter={() => setPeek(true)}
      onMouseLeave={() => setPeek(false)}
    >
      <Rail live={live} />

      <div
        className={clsx(
          'sidebar-surface is-floating absolute inset-y-0 left-0 z-10 flex w-[272px] flex-col rounded-r-xl shadow-2xl',
          'transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          peek ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-4 opacity-0',
        )}
      >
        <TeamRow trailing={<IconButton label="New bot" shortcut="⌘N" icon={<SquarePen />} />} />
        <div className="px-2.5 pb-3">
          <SearchField />
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 scrollbar-thin">
          <div className={clsx(SIDEBAR_GROUP_ITEMS_CLASS, SIDEBAR_GROUP_GAP_CLASS)}>
            {NAV.slice(0, 3).map((n) => (
              <SidebarNavItem
                key={n.key}
                compact
                icon={<SidebarNavIcon icon={n.icon} />}
                label={n.label}
                badge={n.badge}
                active={active === n.key}
                onClick={() => setActive(n.key)}
              />
            ))}
          </div>
          <Group title="Bots">
            {live.bots.map((b) => (
              <BotRow
                key={b.id}
                bot={b}
                live={live}
                active={active === b.id}
                onSelect={() => setActive(b.id)}
              />
            ))}
          </Group>
        </nav>
        <Account />
      </div>
    </div>
  )
}

/* ---------- F · Pages ---------- */

const PAGES: { key: string; icon: LucideIcon; label: string }[] = [
  { key: 'bots', icon: BotIcon, label: 'Bots' },
  { key: 'tasks', icon: ListTodo, label: 'Tasks' },
  { key: 'projects', icon: Folder, label: 'Projects' },
  { key: 'inbox', icon: Inbox, label: 'Inbox' },
]

/** Whole pages (Bots, Tasks, Projects, Inbox) that slide sideways, switched by a tab bar under them. */
function PagesBody({ live }: { live: Live }) {
  const [page, setPage] = useState(0)
  const [active, setActive] = useState('bot-aria')
  const list = (items: string[]) =>
    items.map((t) => (
      <SidebarNavItem
        key={t}
        compact
        icon={null}
        label={t}
        active={active === t}
        onClick={() => setActive(t)}
      />
    ))
  const pages = [
    live.bots.map((b) => (
      <BotRow
        key={b.id}
        bot={b}
        live={live}
        active={active === b.id}
        onSelect={() => setActive(b.id)}
      />
    )),
    list(TASKS),
    PROJECTS.map((p) => (
      <SidebarNavItem
        key={p}
        compact
        icon={<SidebarNavIcon icon={Folder} />}
        label={p}
        active={active === p}
        onClick={() => setActive(p)}
      />
    )),
    list(['Citra asked a question', 'Eka finished PR #412', 'Invite from Bima']),
  ]

  return (
    <>
      <div className="px-3 pb-2 text-[20px] font-semibold text-primary">{PAGES[page].label}</div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <div
          className="flex h-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: `${String(PAGES.length * 100)}%`,
            transform: `translateX(-${String((page * 100) / PAGES.length)}%)`,
          }}
        >
          {pages.map((items, i) => (
            <nav
              key={PAGES[i].key}
              className="h-full flex-1 space-y-1 overflow-y-auto px-2.5 scrollbar-thin"
            >
              {items}
            </nav>
          ))}
        </div>
      </div>
      <div className="m-2.5 grid grid-cols-4 gap-1 rounded-xl bg-state-hover p-1">
        {PAGES.map((p, i) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setPage(i)}
            className={clsx(
              'relative flex h-11 flex-col items-center justify-center gap-0.5 rounded-lg text-[10.5px] transition-colors',
              page === i ? 'bg-surface-raised text-primary' : 'text-tertiary hover:text-secondary',
            )}
          >
            <p.icon className="size-4" strokeWidth={1.8} />
            {p.label}
            {p.key === 'inbox' && (
              <CountBadge size="sm" count={3} className="absolute right-2 top-1" />
            )}
          </button>
        ))}
      </div>
    </>
  )
}

/** One thing at a time: a tab bar at the bottom switches whole pages, which slide sideways. */
function OptionF({ live }: { live: Live }) {
  return (
    <>
      <TeamRow trailing={<IconButton label="Search" shortcut="⌘K" icon={<Search />} />} />
      <PagesBody live={live} />
      <Account />
    </>
  )
}

/* ---------- G · Launcher ---------- */

/** Bots as a grid of tiles, like an app launcher; a working tile shows its step and breathes. */
function OptionG({ live }: { live: Live }) {
  const [active, setActive] = useState('bot-aria')

  return (
    <>
      <TeamRow trailing={<IconButton label="New bot" shortcut="⌘N" icon={<SquarePen />} />} />
      <div className="px-2.5 pb-3">
        <SearchField />
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 scrollbar-thin">
        <div className={clsx(SIDEBAR_GROUP_ITEMS_CLASS, SIDEBAR_GROUP_GAP_CLASS)}>
          {NAV.slice(0, 2).map((n) => (
            <SidebarNavItem
              key={n.key}
              compact
              icon={<SidebarNavIcon icon={n.icon} />}
              label={n.label}
              badge={n.badge}
              active={active === n.key}
              onClick={() => setActive(n.key)}
            />
          ))}
        </div>
        <Group title="Bots" action={<IconButton size="sm" label="New bot" icon={<Plus />} />}>
          <div className="grid grid-cols-3 gap-1.5">
            {live.bots.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  setActive(b.id)
                  live.read(b.id)
                }}
                className={clsx(
                  'relative flex flex-col items-center gap-1 rounded-xl px-1 pb-2 pt-2.5 transition-colors',
                  active === b.id ? 'bg-state-selected' : 'bg-state-hover hover:bg-state-selected',
                )}
              >
                <Face bot={b} size={34} />
                <span className="w-full truncate text-center text-[12px] text-primary">
                  {b.name.split(' ')[0]}
                </span>
                <span
                  key={b.line}
                  className={clsx(
                    'sidebar-swap-in w-full truncate text-center text-[10.5px]',
                    b.status === 'running' ? 'text-status-success' : 'text-tertiary',
                  )}
                >
                  {b.status === 'running' ? b.line : b.time}
                </span>
                {b.unread > 0 && (
                  <CountBadge size="sm" count={b.unread} className="absolute right-1.5 top-1.5" />
                )}
                {b.status === 'waiting' && b.unread === 0 && (
                  <StatusDot
                    tone="attention"
                    label="Needs you"
                    className="absolute right-2 top-2"
                  />
                )}
              </button>
            ))}
          </div>
        </Group>
        <Group title="Projects">
          {PROJECTS.map((p) => (
            <SidebarNavItem
              key={p}
              compact
              icon={<SidebarNavIcon icon={Folder} />}
              label={p}
              active={active === p}
              onClick={() => setActive(p)}
            />
          ))}
        </Group>
      </nav>
      <Account />
    </>
  )
}

/* ---------- H · Timeline ---------- */

/** The sidebar as a feed of what just happened, newest first; working bots sit live at the top. */
function OptionH({ live }: { live: Live }) {
  const [active, setActive] = useState('bot-aria')
  const order: Record<Status, number> = { running: 0, waiting: 1, unread: 2, idle: 3 }
  const bots = [...live.bots].sort((a, b) => order[a.status] - order[b.status])
  const verb: Record<Status, string> = {
    running: 'is working',
    waiting: 'asked you',
    unread: 'replied',
    idle: 'finished',
  }

  return (
    <>
      <TeamRow
        trailing={
          <>
            <IconButton label="Search" shortcut="⌘K" icon={<Search />} />
            <IconButton label="New bot" shortcut="⌘N" icon={<SquarePen />} />
          </>
        }
      />
      <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 scrollbar-thin">
        <div className={SIDEBAR_GROUP_TITLE_CLASS}>Activity</div>
        <ol className="relative">
          <span className="absolute bottom-4 left-[21px] top-4 w-px bg-line-control" />
          {bots.map((b) => (
            <li key={b.id} className="sidebar-swap-in">
              <button
                type="button"
                onClick={() => {
                  setActive(b.id)
                  live.read(b.id)
                }}
                className={clsx(
                  'group relative flex w-full items-start gap-3 rounded-lg px-2 py-2 text-left transition-colors',
                  active === b.id ? 'bg-state-selected' : 'hover:bg-state-hover',
                )}
              >
                <span className="relative z-[1] flex size-7 shrink-0 items-center justify-center rounded-full bg-appBg">
                  <Face bot={b} size={24} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[13px]">
                    <span className="truncate font-medium text-primary">{b.name}</span>
                    <span className="shrink-0 text-tertiary">{verb[b.status]}</span>
                    <span className="ml-auto shrink-0 text-[11px] tabular-nums text-tertiary">
                      {b.time}
                    </span>
                  </span>
                  <span
                    key={b.line}
                    className={clsx(
                      'sidebar-swap-in mt-1 flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px]',
                      b.status === 'waiting' ? 'bg-state-hover text-primary' : 'text-secondary',
                      b.status === 'running' && 'font-mono text-[11.5px]',
                    )}
                  >
                    {b.status === 'running' && (
                      <Loader2 className="size-3 shrink-0 animate-spin text-status-success" />
                    )}
                    <span className="truncate">{b.line}</span>
                    {b.unread > 0 && <CountBadge size="sm" count={b.unread} className="ml-auto" />}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <Account />
    </>
  )
}

/* ---------- I · Inset groups ---------- */

/** Settings-style inset groups: each section is its own raised block, so no headings or dividers fight for attention. */
function OptionI({ live }: { live: Live }) {
  const [active, setActive] = useState('inbox')
  const block = 'rounded-xl bg-surface-sheet p-1 space-y-0.5'

  return (
    <>
      <TeamRow trailing={<IconButton label="Search" shortcut="⌘K" icon={<Search />} />} />
      <nav className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2.5 scrollbar-thin">
        <div className={block}>
          {NAV.map((n) => (
            <SidebarNavItem
              key={n.key}
              compact
              icon={<SidebarNavIcon icon={n.icon} />}
              label={n.label}
              badge={n.badge}
              active={active === n.key}
              onClick={() => setActive(n.key)}
            />
          ))}
        </div>
        <div>
          <div className="flex items-center px-2 pb-1.5 text-[12px] font-medium text-tertiary">
            <span className="flex-1">Bots</span>
            <span className="flex items-center gap-1.5">
              <StatusDot tone="running" label="Working" />
              {live.bots.filter((b) => b.status === 'running').length}
            </span>
          </div>
          <div className={block}>
            {live.bots.map((b) => (
              <SidebarNavItem
                key={b.id}
                compact
                icon={<Face bot={b} size={22} />}
                label={b.name}
                badge={b.unread}
                trailing={b.status === 'running' ? <RowState bot={b} /> : undefined}
                hoverActions={<RowRunAction bot={b} live={live} />}
                active={active === b.id}
                onClick={() => {
                  setActive(b.id)
                  live.read(b.id)
                }}
              />
            ))}
          </div>
        </div>
        <div>
          <div className="px-2 pb-1.5 text-[12px] font-medium text-tertiary">Projects</div>
          <div className={block}>
            {PROJECTS.map((p) => (
              <SidebarNavItem
                key={p}
                compact
                icon={<SidebarNavIcon icon={Folder} />}
                label={p}
                active={active === p}
                onClick={() => setActive(p)}
              />
            ))}
          </div>
        </div>
      </nav>
      <Account />
    </>
  )
}

/* ---------- J · Spotlight ---------- */

function useElapsed(bots: Bot[]) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)

    return () => clearInterval(id)
  }, [])

  return (id: string) => {
    const started = bots.find((b) => b.id === id)?.since ?? now
    const secs = Math.max(0, Math.floor((now - started) / 1000))

    return `${String(Math.floor(secs / 60))}:${String(secs % 60).padStart(2, '0')}`
  }
}

/** The bot you're following gets a spotlight card on top: face, live step, timer, stop. Everything else is a compact list. */
function OptionJ({ live }: { live: Live }) {
  const [sel, setSel] = useState('bot-aria')
  const elapsed = useElapsed(live.bots)
  const bot = live.bots.find((b) => b.id === sel)!
  const running = bot.status === 'running'

  return (
    <>
      <TeamRow
        trailing={
          <>
            <IconButton label="Search" shortcut="⌘K" icon={<Search />} />
            <IconButton label="New bot" shortcut="⌘N" icon={<SquarePen />} />
          </>
        }
      />
      <div className="mx-2.5 mb-3 rounded-xl bg-surface-sheet p-3">
        <div className="flex items-center gap-3">
          <Face bot={bot} size={44} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] font-semibold text-primary">{bot.name}</div>
            <div className="flex items-center gap-1.5 text-[12px] text-tertiary">
              {running ? (
                <>
                  <StatusDot tone="running" label="Working" /> Working ·{' '}
                  <span className="font-mono tabular-nums">{elapsed(bot.id)}</span>
                </>
              ) : (
                <>Last active {bot.time}</>
              )}
            </div>
          </div>
        </div>
        <div
          key={bot.line}
          className="sidebar-swap-in mt-3 truncate rounded-lg bg-state-hover px-2.5 py-2 font-mono text-[11.5px] text-secondary"
        >
          {running ? '› ' : ''}
          {bot.line}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => live.toggle(bot.id)}
            className="flex h-8 items-center justify-center gap-1.5 rounded-lg bg-state-hover text-[12.5px] text-primary transition-colors hover:bg-state-selected"
          >
            {running ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            {running ? 'Stop' : 'Run'}
          </button>
          <button
            type="button"
            className="flex h-8 items-center justify-center rounded-lg bg-state-hover text-[12.5px] text-primary transition-colors hover:bg-state-selected"
          >
            Open chat
          </button>
        </div>
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 scrollbar-thin">
        <Group title="Bots">
          {live.bots.map((b) => (
            <SidebarNavItem
              key={b.id}
              compact
              icon={<Face bot={b} size={22} />}
              label={b.name}
              badge={b.unread}
              trailing={
                b.status === 'running' ? (
                  <span className="font-mono text-[11px] tabular-nums text-tertiary">
                    {elapsed(b.id)}
                  </span>
                ) : (
                  <RowState bot={b} />
                )
              }
              active={sel === b.id}
              onClick={() => {
                setSel(b.id)
                live.read(b.id)
              }}
            />
          ))}
        </Group>
      </nav>
      <Account />
    </>
  )
}

/* ---------- Today's pages (Bots, Tasks, Inbox), as the app draws them ---------- */

const PINNED = new Set(['bot-aria', 'bot-citra', 'bot-dewa'])
const TASK_ROWS: {
  id: string
  title: string
  provider: AgentProvider
  state: 'turn' | 'waiting' | 'unread' | 'none'
}[] = [
  { id: 't1', title: 'Fix scheduler Redis port', provider: 'claude-code', state: 'turn' },
  { id: 't2', title: 'Release notes v0.131', provider: 'claude-code', state: 'waiting' },
  { id: 't3', title: 'Audit k8s cost report', provider: 'codex', state: 'unread' },
  { id: 't4', title: 'Bump base images', provider: 'codex', state: 'none' },
  { id: 't5', title: 'Docs: runtime setup', provider: 'claude-code', state: 'none' },
]
const QUESTIONS = [
  { bot: 'bot-citra', text: 'Include desktop changes in the release notes?' },
  { bot: 'bot-eka', text: 'Merge PR #412 now or wait for review?' },
  { bot: 'bot-bima', text: 'Rotate prod certs tonight?' },
]

function TaskState({ state }: { state: (typeof TASK_ROWS)[number]['state'] }) {
  if (state === 'turn')
    return <Loader2 aria-label="Working" className="size-3.5 animate-spin text-tertiary" />
  if (state === 'waiting') return <StatusDot tone="attention" label="Needs your input" />
  if (state === 'unread') return <StatusDot tone="unread" label="Unread reply" />

  return null
}

function PageHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex h-8 shrink-0 items-center px-2.5 pb-1">
      <h3 className={SIDEBAR_GROUP_TITLE_CLASS}>{title}</h3>
      <div className="ml-auto flex items-center gap-1">{children}</div>
    </div>
  )
}

/** Bots, Tasks and Inbox pages with the mode switcher under them, matching today's sidebar. */
function CurrentPagesBody({ live }: { live: Live }) {
  const [page, setPage] = useState(0)
  const [active, setActive] = useState('bot-aria')
  const pinned = live.bots.filter((b) => PINNED.has(b.id))
  const select = (b: Bot) => {
    setActive(b.id)
    live.read(b.id)
  }
  const counts = [live.bots.filter((b) => b.status === 'unread').length, 1, QUESTIONS.length]
  const icons = [
    <BotsModeIcon key="b" />,
    <MessagesSquare key="t" className="size-4" strokeWidth={1.8} />,
    <Inbox key="i" className="size-4" strokeWidth={1.8} />,
  ]
  const pages = [
    <>
      <PageHeading title="Bots">
        <IconButton label="New bot" shortcut="⌘N" icon={<Plus />} />
      </PageHeading>
      <nav className="sidebar-page-list min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-2 scrollbar-thin">
        <div className="grid grid-cols-3 gap-1 pb-3">
          {pinned.map((b) => (
            <button
              key={b.id}
              type="button"
              title={b.name}
              onClick={() => select(b)}
              className={clsx(
                'flex h-[92px] flex-col items-center justify-center gap-1 rounded-xl hover:bg-state-hover',
                active === b.id && 'bg-state-selected',
              )}
            >
              <span className="relative">
                <Face bot={b} size={48} />
                <span className="absolute -right-1 top-0">
                  <RowState bot={b} />
                </span>
                <PixelIcon
                  rows={PX_PIN}
                  size={1.7}
                  className="absolute -bottom-0.5 -left-1 rotate-[30deg] text-[#ff6b6b] [filter:drop-shadow(1px_1px_0_rgba(0,0,0,0.45))]"
                />
              </span>
              <span className="line-clamp-2 w-full break-words px-1 text-center text-[12px] leading-4 text-secondary">
                {b.name}
              </span>
            </button>
          ))}
        </div>
        <div className={SIDEBAR_GROUP_ITEMS_CLASS}>
          {live.bots
            .filter((b) => !PINNED.has(b.id))
            .map((b) => (
              <BotRow
                key={b.id}
                bot={b}
                live={live}
                active={active === b.id}
                onSelect={() => setActive(b.id)}
              />
            ))}
        </div>
      </nav>
    </>,
    <>
      <PageHeading title="Tasks">
        <IconButton label="New project" icon={<FolderPlus />} />
        <IconButton label="New task" icon={<Plus />} />
      </PageHeading>
      <nav className="sidebar-page-list min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-2 scrollbar-thin">
        <div className={SIDEBAR_GROUP_ITEMS_CLASS}>
          {TASK_ROWS.map((task, i) => (
            <div key={task.id}>
              {i === 3 && <div className="mx-2 my-2 h-px bg-line-control/60" />}
              <SidebarNavItem
                compact
                icon={
                  <AgentProviderIcon provider={task.provider} style={{ width: 16, height: 16 }} />
                }
                label={task.title}
                trailing={<TaskState state={task.state} />}
                active={active === task.id}
                onClick={() => setActive(task.id)}
              />
            </div>
          ))}
          {PROJECTS.map((p) => (
            <SidebarNavItem
              key={p}
              compact
              icon={<SidebarNavIcon icon={Folder} />}
              label={p}
              active={active === p}
              onClick={() => setActive(p)}
            />
          ))}
        </div>
      </nav>
    </>,
    <>
      <PageHeading title="Inbox" />
      <nav className="sidebar-page-list min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-2 scrollbar-thin">
        <div className={SIDEBAR_GROUP_ITEMS_CLASS}>
          {QUESTIONS.map((q) => {
            const b = live.bots.find((x) => x.id === q.bot)!

            return (
              <button
                key={q.bot}
                type="button"
                onClick={() => setActive(`${q.bot}:q`)}
                className={clsx(
                  'flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors',
                  active === `${q.bot}:q` ? 'bg-state-selected' : 'hover:bg-state-hover',
                )}
              >
                <Face bot={b} size={24} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[13px] font-medium text-primary">
                    {b.name}
                    <StatusDot tone="attention" label="Needs your input" className="ml-auto" />
                  </span>
                  <span className="line-clamp-2 text-[12.5px] leading-4 text-secondary">
                    {q.text}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      </nav>
    </>,
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="sidebar-swipe-viewport min-h-0 flex-1">
        <div
          className="sidebar-swipe-track transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: `translateX(-${String((page * 100) / 3)}%)` }}
        >
          {pages.map((content, i) => (
            <div key={i} className="sidebar-swipe-page flex flex-col" inert={page !== i}>
              {content}
            </div>
          ))}
        </div>
      </div>
      <div className="sidebar-mode-switcher flex items-center justify-center gap-0.5">
        <IconButton label="Archive" icon={<Archive />} />
        <div className="sidebar-page-indicators flex shrink-0 justify-center" role="tablist">
          <div className="sidebar-page-tabs">
            {['Bots', 'Tasks', 'Inbox'].map((label, i) => (
              <div key={label} className="sidebar-page-tab">
                <button
                  type="button"
                  role="tab"
                  title={label}
                  aria-label={label}
                  aria-selected={page === i}
                  onClick={() => setPage(i)}
                  className={clsx('sidebar-page-indicator', page === i && 'is-active')}
                >
                  {icons[i]}
                  {counts[i] > 0 && (
                    <CountBadge count={counts[i]} size="sm" className="absolute -right-1 -top-1" />
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ---------- K · Combo ---------- */

/**
 * Peek rail when collapsed, Tidy list's header and search, Pages for the content, the shared footer.
 * Expanded it docks at full width; collapsed, hovering the rail floats the same panel over the content.
 */
function OptionK({ live }: { live: Live }) {
  const [collapsed, setCollapsed] = useState(false)
  const [peek, setPeek] = useState(false)
  const panel = (
    <>
      <TeamRow
        trailing={
          <>
            <IconButton
              label={collapsed ? 'Keep sidebar open' : 'Collapse sidebar'}
              shortcut="⌘."
              icon={collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
              onClick={() => {
                setCollapsed(!collapsed)
                setPeek(false)
              }}
            />
            <IconButton label="New bot" shortcut="⌘N" icon={<SquarePen />} />
          </>
        }
      />
      <div className="px-2.5 pb-3">
        <SearchField />
      </div>
      <CurrentPagesBody live={live} />
      <Account />
    </>
  )

  return (
    <div
      className="relative flex h-full flex-col transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{ width: collapsed ? 64 : 272 }}
      onMouseLeave={() => setPeek(false)}
    >
      {collapsed ? (
        <>
          <div className="flex min-h-0 flex-1" onMouseEnter={() => setPeek(true)}>
            <Rail live={live} />
          </div>
          <div
            className={clsx(
              'sidebar-surface is-floating absolute inset-y-0 left-0 z-10 flex w-[272px] flex-col rounded-r-xl shadow-2xl',
              'transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
              peek ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-4 opacity-0',
            )}
          >
            {panel}
          </div>
        </>
      ) : (
        <div className="flex min-h-0 w-[272px] flex-1 flex-col">{panel}</div>
      )}
    </div>
  )
}

/* ---------- page ---------- */

const OPTIONS = [
  {
    key: 'A',
    name: 'Tidy list',
    note: 'Struktur sekarang, dirapikan: nav ringkas di atas, section Bots (baris dua-baris: nama + langkah yang sedang dikerjakan), Tasks, dan Projects; akun di footer.',
    View: OptionA,
  },
  {
    key: 'B',
    name: 'Rail + list',
    note: 'Rail sempit berisi tempat dan wajah bot; panel di sebelahnya menunjukkan bot yang dipilih: langkah saat ini, chats, projects.',
    View: OptionB,
  },
  {
    key: 'C',
    name: 'By state',
    note: 'Bots dikelompokkan menurut apa yang mereka butuhkan: Needs you, Working, Recent. Baris pindah grup sendiri saat statusnya berubah.',
    View: OptionC,
  },
  {
    key: 'D',
    name: 'Console',
    note: 'Padat dan tenang: tempat jadi satu baris ikon, ringkasan status di atas, bot satu baris. Bot yang bekerja menampilkan langkahnya sebagai baris log monospace dengan kursor berkedip.',
    View: OptionD,
  },
  {
    key: 'E',
    name: 'Peek rail',
    note: 'Default terlipat jadi rail 64px berisi wajah bot dan statusnya. Arahkan kursor ke rail untuk memunculkan daftar lengkap yang melayang di atas konten.',
    View: OptionE,
    width: 'rail',
  },
  {
    key: 'F',
    name: 'Pages',
    note: 'Satu hal dalam satu waktu: tab bar di bawah (Bots, Tasks, Projects, Inbox) menggeser seluruh halaman ke samping, dengan judul besar di atas.',
    View: OptionF,
  },
  {
    key: 'G',
    name: 'Launcher',
    note: 'Bot sebagai grid tile ala app launcher. Tile yang bekerja menampilkan langkahnya dengan warna running; badge di pojok untuk yang belum dibaca.',
    View: OptionG,
  },
  {
    key: 'H',
    name: 'Timeline',
    note: 'Sidebar sebagai feed aktivitas dengan garis waktu: yang sedang bekerja di atas, lalu yang bertanya, membalas, dan selesai. Urutannya berubah sendiri.',
    View: OptionH,
  },
  {
    key: 'I',
    name: 'Inset groups',
    note: 'Gaya Settings: tiap bagian jadi blok surface sendiri, tanpa garis pemisah. Bot satu baris; hanya yang bekerja yang punya indikator.',
    View: OptionI,
  },
  {
    key: 'J',
    name: 'Spotlight',
    note: 'Bot yang sedang kamu ikuti tampil sebagai kartu di atas: avatar besar, langkah live, timer berjalan, tombol Stop/Open. Sisanya daftar ringkas dengan timer.',
    View: OptionJ,
  },
  {
    key: 'K',
    name: 'Combo',
    note: 'Gabungan: header + search dari Tidy list, isi sama seperti sidebar ngertiin sekarang (Bots dengan pin, Tasks, Inbox + switcher ikon), footer yang sama. Tombol collapse di header melipatnya jadi Peek rail; hover rail untuk memunculkan panel.',
    View: OptionK,
    width: 'fluid',
  },
] as const

function Window({ width, children }: { width: 'rail' | 'fluid' | 'full'; children: ReactNode }) {
  return (
    <div className="flex h-[640px] overflow-hidden rounded-xl border border-line-control bg-appBg">
      <aside
        className={clsx(
          'sidebar-surface relative z-10 flex shrink-0 flex-col',
          { rail: 'w-16', fluid: '', full: 'w-[272px]' }[width],
        )}
      >
        {children}
      </aside>
      <div className="m-2 ml-0 flex flex-1 items-center justify-center rounded-lg bg-surface-sheet text-[12.5px] text-tertiary">
        Content
      </div>
    </div>
  )
}

function Page() {
  const live = useLiveBots()
  const [light, setLight] = useState(false)
  const [focus, setFocus] = useState<string | null>(location.hash.slice(1) || null)
  const chip = (on: boolean) =>
    clsx(
      'flex h-7 items-center gap-1.5 rounded-lg px-2.5 transition-colors',
      on ? 'bg-state-selected text-primary' : 'text-secondary hover:bg-state-hover',
    )

  return (
    <div className="h-screen overflow-y-auto bg-surface-canvas text-primary">
      <div className="mx-auto max-w-[1440px] px-6 pb-20 pt-8">
        <h1 className="text-[20px] font-semibold">Sidebar redesign</h1>
        <p className="mt-1 max-w-[720px] text-[13px] text-secondary">
          Dibangun dari komponen sidebar aplikasi (SidebarNavItem, AgentAvatar, CountBadge,
          StatusDot, IconButton) dan token warna yang sama. Bot yang bekerja memutar animasi
          avatarnya; arahkan kursor ke baris bot untuk Run/Stop, klik untuk membaca.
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
          <button type="button" onClick={() => live.setLive(!live.live)} className={chip(false)}>
            {live.live ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            {live.live ? 'Pause activity' : 'Resume activity'}
          </button>
          <button type="button" onClick={live.runAll} className={chip(false)}>
            <Play className="size-3.5" /> Run all
          </button>
          <button type="button" onClick={live.reset} className={chip(false)}>
            Reset
          </button>
          <button
            type="button"
            onClick={() => {
              document.documentElement.classList.toggle('light', !light)
              setLight(!light)
            }}
            className={clsx(chip(false), 'ml-auto')}
          >
            <Monitor className="size-3.5" /> {light ? 'Dark' : 'Light'}
          </button>
        </div>

        <div
          className="mt-6 grid gap-x-6 gap-y-10"
          style={{
            gridTemplateColumns: focus
              ? 'minmax(0, 900px)'
              : 'repeat(auto-fit, minmax(440px, 1fr))',
          }}
        >
          {OPTIONS.filter((o) => !focus || o.key === focus).map(
            ({ key, name, note, View, ...o }) => (
              <section key={key}>
                <h2 className="text-[14px] font-semibold">
                  <span className="text-tertiary">{key}</span> · {name}
                </h2>
                <p className="mb-3 mt-1 text-[12.5px] text-secondary">{note}</p>
                <Window width={'width' in o ? o.width : 'full'}>
                  <View live={live} />
                </Window>
              </section>
            ),
          )}
        </div>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
