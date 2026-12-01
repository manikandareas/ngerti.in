// Design prototype for the sidebar + titlebar redesign. Dummy data only; not wired to the app.
/* eslint-disable react-refresh/only-export-components, max-lines, @typescript-eslint/no-non-null-assertion -- standalone design prototype entry */
import clsx from 'clsx'
import {
  Archive,
  Bot,
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Columns3,
  Inbox,
  ListTodo,
  Monitor,
  PanelLeft,
  Plus,
  Search,
  SquarePen,
  X,
} from 'lucide-react'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'

import '../index.css'
import { BotAvatarImage } from '../components/agent/BotAvatarImage'
import { AgentProviderIcon } from '../components/agent/panel/icons'

import type { AgentProvider } from '../types/runtime'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

type Status = 'working' | 'idle' | 'question' | 'done'
type Bot = { id: string; name: string; bg: string; status: Status; time: string; pinned?: boolean }
type Task = { id: string; title: string; provider: AgentProvider; status: Status; time: string; note?: string }

const BOTS: Bot[] = [
  { id: 'aria', name: 'Aria', bg: 'peach', status: 'working', time: '1m', pinned: true },
  { id: 'bima', name: 'Bima Ops', bg: 'sky', status: 'idle', time: '12m', pinned: true },
  { id: 'citra', name: 'Citra Review', bg: 'mint', status: 'question', time: '5m', pinned: true },
  { id: 'dewa', name: 'Dewa Infra', bg: 'lilac', status: 'idle', time: '3h' },
]
const TASKS: Task[] = [
  { id: 't1', title: 'Fix scheduler Redis port', provider: 'claude-code', status: 'working', time: '2m' },
  { id: 't2', title: 'Audit k8s cost report', provider: 'codex', status: 'done', time: '6m' },
  { id: 't3', title: 'Release notes v0.131', provider: 'claude-code', status: 'question', time: '25m', note: 'Include desktop changes?' },
]
const PROJECTS = [
  { name: 'ngertiin desktop', color: '#d97757' },
  { name: 'Cluster migration', color: '#5b9cf5' },
  { name: 'Docs refresh', color: '#4cc38a' },
]
const STATUS_LABEL: Record<Status, string> = { working: 'Working…', idle: 'Idle', question: 'Needs your answer', done: 'Done' }

/* ---------- atoms ---------- */

function Face({ bot, size = 22, badge = true }: { bot: Bot; size?: number; badge?: boolean }) {
  return (
    <span className="relative inline-flex shrink-0">
      <span
        className="inline-flex items-center justify-center overflow-hidden rounded-[30%]"
        style={{ width: size, height: size, backgroundColor: `rgb(var(--color-avatar-${bot.bg}))` }}
      >
        <BotAvatarImage file={bot.id} idle={bot.status === 'working'} style={{ width: size * 0.8, height: size * 0.8 }} />
      </span>
      {badge && <StatusBadge status={bot.status} />}
    </span>
  )
}

function TaskIcon({ task, size = 22 }: { task: Task; size?: number }) {
  return (
    <span className="relative inline-flex shrink-0">
      <span
        className="inline-flex items-center justify-center rounded-[30%] bg-state-selected"
        style={{ width: size, height: size }}
      >
        <AgentProviderIcon provider={task.provider} style={{ width: size * 0.6, height: size * 0.6 }} />
      </span>
      <StatusBadge status={task.status} />
    </span>
  )
}

function StatusBadge({ status }: { status: Status }) {
  if (status === 'working')
    return (
      <span className="absolute -bottom-0.5 -right-0.5 flex size-2.5">
        <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/60" />
        <span className="relative size-2.5 rounded-full bg-emerald-400 ring-2 ring-[rgb(var(--color-appBg))]" />
      </span>
    )
  if (status === 'question')
    return (
      <span className="absolute -bottom-1 -right-1 flex size-3.5 items-center justify-center rounded-full bg-fuchsia-500 text-[9px] font-bold text-white ring-2 ring-[rgb(var(--color-appBg))]">
        ?
      </span>
    )

  return null
}

function Count({ n }: { n: number }) {
  return n > 0 ? <span className="ml-auto text-[12px] tabular-nums text-tertiary">{n}</span> : null
}

function NavRow({
  icon: Icon,
  label,
  active,
  count,
  onClick,
  lead,
  trail,
}: {
  icon?: LucideIcon
  lead?: ReactNode
  label: string
  active?: boolean
  count?: number
  trail?: ReactNode
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13.5px] transition-colors',
        active ? 'bg-state-selected text-main font-medium' : 'text-secondary hover:bg-state-hover hover:text-main',
      )}
    >
      {lead ?? (Icon && <Icon className="size-4 shrink-0" strokeWidth={1.7} />)}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trail}
      {count !== undefined && <Count n={count} />}
    </button>
  )
}

function Heading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="group flex h-7 items-center px-2.5 pt-3 text-[12px] font-medium text-tertiary">
      <span className="flex-1">{children}</span>
      <span className="opacity-0 transition-opacity group-hover:opacity-100">{action}</span>
    </div>
  )
}

function IconBtn({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="flex size-7 items-center justify-center rounded-md text-tertiary hover:bg-state-hover hover:text-secondary"
    >
      <Icon className="size-[15px]" strokeWidth={1.7} />
    </button>
  )
}

function TeamHeader() {
  return (
    <div className="flex items-center gap-2 px-3.5 pb-2 pt-1">
      <span className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-orange-400 to-fuchsia-500 text-[13px] font-bold text-white">
        N
      </span>
      <span className="flex-1 truncate text-[15px] font-semibold text-main">ngertiin</span>
      <IconBtn icon={Search} label="Search ⌘K" />
      <IconBtn icon={SquarePen} label="New Bot ⌘N" />
    </div>
  )
}

function Footer() {
  return (
    <div className="flex items-center gap-2 border-t border-line-control/60 px-2.5 py-2">
      <span className="flex size-7 items-center justify-center rounded-full bg-sky-600 text-[12px] font-semibold text-white">V</span>
      <button
        type="button"
        className="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-full bg-state-hover text-[12.5px] text-secondary hover:text-main"
      >
        Connectors
        <span className="flex -space-x-1">
          {['#4285f4', '#e6edf3', '#a3a3a3'].map((c) => (
            <span key={c} className="size-3.5 rounded ring-1 ring-line-control" style={{ background: c }} />
          ))}
        </span>
      </button>
      <IconBtn icon={CircleHelp} label="Help" />
    </div>
  )
}

/* ---------- titlebar ---------- */

type Tab = { key: string; label: string; icon: ReactNode }

function Titlebar({ tabs, active, onTab, sidebarWidth }: { tabs: Tab[]; active: string; onTab: (k: string) => void; sidebarWidth: number }) {
  return (
    <div className="flex h-11 shrink-0 items-center">
      {/* Within the sidebar's width: traffic lights + toggle on the left, history on the right edge. */}
      <div className="flex shrink-0 items-center gap-2 pl-4 pr-2" style={{ width: sidebarWidth }}>
        {['#ff5f57', '#febc2e', '#28c840'].map((c) => (
          <span key={c} className="size-3 rounded-full" style={{ background: c }} />
        ))}
        <span className="ml-1.5">
          <IconBtn icon={PanelLeft} label="Toggle sidebar" />
        </span>
        <span className="flex-1" />
        <IconBtn icon={ChevronLeft} label="Back" />
        <IconBtn icon={ChevronRight} label="Forward" />
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden pl-1 pr-3">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => onTab(tab.key)}
            className={clsx(
              'group flex h-8 min-w-0 max-w-[200px] flex-1 items-center gap-2 rounded-lg px-2.5 text-[13px]',
              tab.key === active ? 'bg-state-selected text-main' : 'text-tertiary hover:bg-state-hover hover:text-secondary',
            )}
          >
            {tab.icon}
            <span className="min-w-0 flex-1 truncate text-left">{tab.label}</span>
            <X className={clsx('size-3.5 shrink-0', tab.key === active ? 'opacity-70' : 'opacity-0 group-hover:opacity-70')} />
          </button>
        ))}
        <IconBtn icon={Plus} label="New tab" />
      </div>
    </div>
  )
}

/* ---------- content ---------- */

function ListRow({ lead, title, sub, time, active, bold }: { lead: ReactNode; title: string; sub: string; time: string; active?: boolean; bold?: boolean }) {
  return (
    <div className={clsx('flex items-start gap-3 rounded-xl px-3 py-2.5', active ? 'bg-state-selected' : 'hover:bg-state-hover')}>
      {lead}
      <div className="min-w-0 flex-1">
        <div className={clsx('truncate text-[13.5px]', bold ? 'font-semibold text-main' : 'text-main')}>{title}</div>
        <div className="truncate text-[12.5px] text-tertiary">{sub}</div>
      </div>
      <span className="text-[12px] tabular-nums text-tertiary">{time}</span>
    </div>
  )
}

function Conversation({ bot }: { bot: Bot }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-14 items-center gap-2.5 border-b border-line-control/60 px-5">
        <Face bot={bot} size={26} badge={false} />
        <span className="text-[14px] font-semibold text-main">{bot.name}</span>
        <span className="rounded-md bg-state-hover px-1.5 py-0.5 text-[11.5px] text-tertiary">MacBook</span>
        <span className="text-[12.5px] text-tertiary">{STATUS_LABEL[bot.status]} · 2 connectors</span>
      </div>
      <div className="flex flex-1 flex-col gap-4 overflow-hidden p-6">
        <div className="ml-auto max-w-[70%] rounded-2xl bg-state-selected px-4 py-3 text-[13.5px] text-main">
          Cek kenapa scheduler tidak pakai port Redis yang dikonfigurasi, lalu buat PR.
        </div>
        <div className="max-w-[80%] text-[13.5px] text-secondary">
          Ketemu: <code className="rounded bg-state-hover px-1">REDIS_PORT</code> dibaca sebelum env di-load. Sedang menyiapkan fix…
        </div>
        <div className="flex items-center gap-2 text-[12.5px] text-tertiary">
          <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" /> Working…
        </div>
      </div>
    </div>
  )
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="mb-2 mr-2 flex min-w-0 flex-1 overflow-hidden rounded-xl border border-line-control/60 bg-main">
      {children}
    </div>
  )
}

/* ---------- versions ---------- */

const SIDEBAR_W = 248

function useTabs() {
  const tabs: Tab[] = [
    { key: 'aria', label: 'Aria', icon: <Face bot={BOTS[0]} size={16} badge={false} /> },
    { key: 'bima', label: 'Bima Ops', icon: <Face bot={BOTS[1]} size={16} badge={false} /> },
    { key: 'inbox', label: 'Inbox', icon: <Inbox className="size-4" strokeWidth={1.7} /> },
    { key: 'board', label: 'Board', icon: <Columns3 className="size-4" strokeWidth={1.7} /> },
  ]
  const [tab, setTab] = useState('aria')

  return { tabs, tab, setTab }
}

/** A — closest to the reference: nav rows in the sidebar, list + conversation in the panel. */
function VersionA() {
  const { tabs, tab, setTab } = useTabs()
  const [nav, setNav] = useState('bots')
  const [filter, setFilter] = useState<'active' | 'archived'>('active')

  return (
    <Shell titlebar={<Titlebar tabs={tabs} active={tab} onTab={setTab} sidebarWidth={SIDEBAR_W} />}>
      <aside className="flex shrink-0 flex-col" style={{ width: SIDEBAR_W }}>
        <TeamHeader />
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2">
          <NavRow icon={Inbox} label="Inbox" count={3} active={nav === 'inbox'} onClick={() => setNav('inbox')} />
          <NavRow icon={ListTodo} label="Tasks" count={1} active={nav === 'tasks'} onClick={() => setNav('tasks')} />
          <NavRow icon={Bot} label="Bots" active={nav === 'bots'} onClick={() => setNav('bots')} />
          <NavRow icon={Columns3} label="Board" active={nav === 'board'} onClick={() => setNav('board')} />
          <NavRow icon={ChartNoAxesColumn} label="Stats" active={nav === 'stats'} onClick={() => setNav('stats')} />
          <NavRow icon={Monitor} label="Computers" active={nav === 'computers'} onClick={() => setNav('computers')} />
          <Heading action={<Plus className="size-3.5" />}>Favorites</Heading>
          {BOTS.filter((b) => b.pinned).map((b) => (
            <NavRow key={b.id} lead={<Face bot={b} size={20} />} label={b.name} />
          ))}
          <Heading action={<Plus className="size-3.5" />}>Projects</Heading>
          {PROJECTS.map((p) => (
            <NavRow key={p.name} lead={<span className="size-2.5 rounded-sm" style={{ background: p.color }} />} label={p.name} />
          ))}
        </nav>
        <Footer />
      </aside>
      <Panel>
        <div className="flex w-[340px] shrink-0 flex-col border-r border-line-control/60">
          <div className="flex h-14 items-center gap-1 border-b border-line-control/60 px-4">
            <span className="mr-2 text-[15px] font-semibold text-main">Bots</span>
            {(['active', 'archived'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={clsx('rounded-lg px-2.5 py-1 text-[13px] capitalize', filter === f ? 'bg-state-selected text-main' : 'text-tertiary hover:text-secondary')}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            <Heading>Bots</Heading>
            {BOTS.map((b, i) => (
              <ListRow key={b.id} lead={<Face bot={b} size={34} />} title={b.name} sub={STATUS_LABEL[b.status]} time={b.time} active={i === 0} />
            ))}
            <Heading>Tasks</Heading>
            {TASKS.map((t) => (
              <ListRow key={t.id} lead={<TaskIcon task={t} size={34} />} title={t.title} sub={t.note ?? STATUS_LABEL[t.status]} time={t.time} bold={t.status === 'question'} />
            ))}
          </div>
        </div>
        <Conversation bot={BOTS[0]} />
      </Panel>
    </Shell>
  )
}

/** B — two columns: bots and tasks live directly in the sidebar, the panel is just the conversation. */
function VersionB() {
  const { tabs, tab, setTab } = useTabs()
  const [sel, setSel] = useState('aria')
  const w = 280

  return (
    <Shell titlebar={<Titlebar tabs={tabs} active={tab} onTab={setTab} sidebarWidth={w} />}>
      <aside className="flex shrink-0 flex-col" style={{ width: w }}>
        <TeamHeader />
        <div className="space-y-0.5 px-2">
          <NavRow icon={Inbox} label="Inbox" count={3} />
          <NavRow icon={Columns3} label="Board" />
          <NavRow icon={ChartNoAxesColumn} label="Stats" />
        </div>
        <div className="mx-2 mt-2 grid grid-cols-3 gap-1 rounded-xl bg-state-hover/60 p-1.5">
          {BOTS.filter((b) => b.pinned).map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setSel(b.id)}
              className={clsx('flex flex-col items-center gap-1 rounded-lg py-2', sel === b.id ? 'bg-state-selected' : 'hover:bg-state-hover')}
            >
              <Face bot={b} size={36} />
              <span className="w-full truncate px-1 text-center text-[11.5px] text-secondary">{b.name}</span>
            </button>
          ))}
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2">
          <Heading action={<Plus className="size-3.5" />}>Bots</Heading>
          {BOTS.map((b) => (
            <NavRow
              key={b.id}
              lead={<Face bot={b} size={20} />}
              label={b.name}
              active={sel === b.id}
              onClick={() => setSel(b.id)}
              trail={<span className="text-[11.5px] text-tertiary">{b.time}</span>}
            />
          ))}
          <Heading action={<Plus className="size-3.5" />}>Tasks</Heading>
          {TASKS.map((t) => (
            <NavRow
              key={t.id}
              lead={<TaskIcon task={t} size={20} />}
              label={t.title}
              active={sel === t.id}
              onClick={() => setSel(t.id)}
              trail={<span className="text-[11.5px] text-tertiary">{t.time}</span>}
            />
          ))}
          <NavRow icon={Archive} label="Archive" />
          <Heading>Projects</Heading>
          {PROJECTS.map((p) => (
            <NavRow key={p.name} lead={<span className="size-2.5 rounded-sm" style={{ background: p.color }} />} label={p.name} />
          ))}
        </nav>
        <Footer />
      </aside>
      <Panel>
        <Conversation bot={BOTS.find((b) => b.id === sel) ?? BOTS[0]} />
      </Panel>
    </Shell>
  )
}

/** C — keeps today's Bots / Tasks / Inbox modes, restyled as a segmented control with the reference's look. */
function VersionC() {
  const { tabs, tab, setTab } = useTabs()
  const [mode, setMode] = useState<'bots' | 'tasks' | 'inbox'>('bots')
  const counts = { bots: 1, tasks: 1, inbox: 3 }

  return (
    <Shell titlebar={<Titlebar tabs={tabs} active={tab} onTab={setTab} sidebarWidth={SIDEBAR_W} />}>
      <aside className="flex shrink-0 flex-col" style={{ width: SIDEBAR_W }}>
        <TeamHeader />
        <div className="mx-2 mb-2 flex rounded-lg bg-state-hover p-0.5" role="tablist">
          {(['bots', 'tasks', 'inbox'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={clsx(
                'flex h-7 flex-1 items-center justify-center gap-1 rounded-md text-[12.5px] capitalize',
                mode === m ? 'bg-state-selected text-main shadow-sm' : 'text-tertiary hover:text-secondary',
              )}
            >
              {m}
              {counts[m] > 0 && <span className="rounded-full bg-fuchsia-500/80 px-1.5 text-[10px] text-white">{counts[m]}</span>}
            </button>
          ))}
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2">
          <NavRow icon={SquarePen} label={mode === 'tasks' ? 'New task' : 'New Bot'} trail={<span className="text-[11px] text-tertiary">⌘N</span>} />
          {mode === 'bots' && (
            <>
              <Heading>Pinned</Heading>
              <div className="flex gap-1 px-1 pb-1">
                {BOTS.filter((b) => b.pinned).map((b) => (
                  <button key={b.id} type="button" title={b.name} className="rounded-lg p-1.5 hover:bg-state-hover">
                    <Face bot={b} size={32} />
                  </button>
                ))}
              </div>
              <Heading>Channels</Heading>
              {BOTS.map((b, i) => (
                <NavRow key={b.id} lead={<Face bot={b} size={20} />} label={b.name} active={i === 0} trail={<span className="text-[11.5px] text-tertiary">{b.time}</span>} />
              ))}
            </>
          )}
          {mode === 'tasks' && (
            <>
              <Heading>Tasks</Heading>
              {TASKS.map((t) => (
                <NavRow key={t.id} lead={<TaskIcon task={t} size={20} />} label={t.title} trail={<span className="text-[11.5px] text-tertiary">{t.time}</span>} />
              ))}
              <NavRow icon={Archive} label="Archive" />
            </>
          )}
          {mode === 'inbox' && (
            <>
              <Heading>Needs your answer</Heading>
              <NavRow lead={<Face bot={BOTS[2]} size={20} />} label="Citra: approve deploy?" />
              <NavRow lead={<TaskIcon task={TASKS[2]} size={20} />} label="Release notes v0.131" />
              <Heading>Done</Heading>
              <NavRow lead={<TaskIcon task={TASKS[1]} size={20} />} label="Audit k8s cost report" />
            </>
          )}
          <Heading>Projects</Heading>
          {PROJECTS.map((p) => (
            <NavRow key={p.name} lead={<span className="size-2.5 rounded-sm" style={{ background: p.color }} />} label={p.name} />
          ))}
        </nav>
        <Footer />
      </aside>
      <Panel>
        <Conversation bot={BOTS[0]} />
      </Panel>
    </Shell>
  )
}

const time = (t: string) => <span className="text-[11.5px] tabular-nums text-tertiary">{t}</span>

/** D — A's flat sidebar rows, B's conversation-only panel. */
function VersionD() {
  const { tabs, tab, setTab } = useTabs()
  const [sel, setSel] = useState('aria')

  return (
    <Shell titlebar={<Titlebar tabs={tabs} active={tab} onTab={setTab} sidebarWidth={SIDEBAR_W} />}>
      <aside className="flex shrink-0 flex-col" style={{ width: SIDEBAR_W }}>
        <TeamHeader />
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2">
          <NavRow icon={Inbox} label="Inbox" count={3} active={sel === 'inbox'} onClick={() => setSel('inbox')} />
          <NavRow icon={Columns3} label="Board" active={sel === 'board'} onClick={() => setSel('board')} />
          <NavRow icon={ChartNoAxesColumn} label="Stats" active={sel === 'stats'} onClick={() => setSel('stats')} />
          <Heading action={<Plus className="size-3.5" />}>Bots</Heading>
          {BOTS.map((b) => (
            <NavRow key={b.id} lead={<Face bot={b} size={20} />} label={b.name} active={sel === b.id} onClick={() => setSel(b.id)} trail={time(b.time)} />
          ))}
          <Heading action={<Plus className="size-3.5" />}>Tasks</Heading>
          {TASKS.map((t) => (
            <NavRow key={t.id} lead={<TaskIcon task={t} size={20} />} label={t.title} active={sel === t.id} onClick={() => setSel(t.id)} trail={time(t.time)} />
          ))}
          <NavRow icon={Archive} label="Archive" active={sel === 'archive'} onClick={() => setSel('archive')} />
          <Heading action={<Plus className="size-3.5" />}>Projects</Heading>
          {PROJECTS.map((p) => (
            <NavRow key={p.name} lead={<span className="size-2.5 rounded-sm" style={{ background: p.color }} />} label={p.name} active={sel === p.name} onClick={() => setSel(p.name)} />
          ))}
        </nav>
        <Footer />
      </aside>
      <Panel>
        <Conversation bot={BOTS.find((b) => b.id === sel) ?? BOTS[0]} />
      </Panel>
    </Shell>
  )
}

/* ---------- shell + switcher ---------- */

function Shell({ titlebar, children }: { titlebar: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-line-control/60 bg-appBg shadow-2xl">
      {titlebar}
      <div className="flex min-h-0 flex-1">{children}</div>
    </div>
  )
}

const VERSIONS = {
  A: { label: 'A · Reference', note: 'Nav rows + list pane, closest to the reference', View: VersionA },
  B: { label: 'B · Chats in sidebar', note: 'Pinned grid + Bots/Tasks lists right in the sidebar', View: VersionB },
  C: { label: 'C · Current modes', note: "Keeps today's Bots / Tasks / Inbox modes, new look", View: VersionC },
  D: { label: 'D · A + B', note: "A's sidebar rows (Inbox/Board/Stats, Bots, Tasks, Projects) with B's conversation-only panel", View: VersionD },
} as const

type VersionKey = keyof typeof VERSIONS

function Prototype() {
  const initial = location.hash.slice(1) as VersionKey
  const [v, setV] = useState<VersionKey>(initial in VERSIONS ? initial : 'A')
  const [light, setLight] = useState(false)
  const { View, note } = VERSIONS[v]

  return (
    <div className="flex h-screen flex-col gap-3 bg-black/90 p-4">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        {(Object.keys(VERSIONS) as VersionKey[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setV(k)
              location.hash = k
            }}
            className={clsx('rounded-full px-3 py-1', v === k ? 'bg-white text-black' : 'bg-white/10 text-white/70 hover:bg-white/20')}
          >
            {VERSIONS[k].label}
          </button>
        ))}
        <span className="text-white/50">{note}</span>
        <button
          type="button"
          onClick={() => {
            document.documentElement.classList.toggle('light', !light)
            setLight(!light)
          }}
          className="ml-auto rounded-full bg-white/10 px-3 py-1 text-white/70 hover:bg-white/20"
        >
          {light ? 'Dark' : 'Light'}
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <View />
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Prototype />
  </StrictMode>,
)
