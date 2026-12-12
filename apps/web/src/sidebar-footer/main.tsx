// Sidebar footer redesign: the org switcher moves from the top to the bottom, Connectors becomes
// the Marketplace nav row, and the help button goes. Built from the app's own sidebar pieces;
// dummy data, not wired to the app.
/* eslint-disable react-refresh/only-export-components, max-lines, @typescript-eslint/no-non-null-assertion, sonarjs/no-duplicate-string, max-lines-per-function -- standalone design prototype entry */
import clsx from 'clsx'
import {
  Archive,
  Check,
  ChevronsUpDown,
  ChevronUp,
  Columns3,
  House,
  Inbox,
  LogOut,
  Monitor,
  Plus,
  Settings,
  SlidersHorizontal,
  Store,
  UserPlus,
  Users,
} from 'lucide-react'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'

import '../index.css'
import { AgentAvatar } from '../components/agent/AgentAvatar'
import { Avatar } from '../components/Avatar'
import { CloudLogo } from '../components/CloudLogo'
import { SidebarHeaderBar } from '../components/sidebar/header'
import { SidebarFooter } from '../components/sidebar/SidebarFooter'
import {
  SIDEBAR_GROUP_GAP_CLASS,
  SIDEBAR_GROUP_ITEMS_CLASS,
  SIDEBAR_GROUP_TITLE_CLASS,
  SidebarNavIcon,
  SidebarNavItem,
} from '../components/SidebarNavItem'
import { Kbd } from '../components/ui/kbd'
import { ThemeProvider } from '../hooks/ThemeProvider'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '../components/ui/menu'
import { StatusDot } from '../components/ui/status-dot'
import { newPixelAvatarId } from '../lib/botAvatars'

import type { UserInfo } from '../types'
import type { ReactNode } from 'react'

/* ---------- dummy data ---------- */

type Org = { id: string; name: string; role: string; plan: string; seats: number; bots: number }

const ORGS: Org[] = [
  { id: 'o1', name: 'Ngertiin Labs', role: 'Owner', plan: 'Team', seats: 6, bots: 5 },
  { id: 'o2', name: 'Andareas Studio', role: 'Admin', plan: 'Pro', seats: 3, bots: 2 },
  { id: 'o3', name: 'Kopi Senja Co.', role: 'Member', plan: 'Team', seats: 12, bots: 8 },
  { id: 'o4', name: 'Personal', role: 'Owner', plan: 'Free', seats: 1, bots: 1 },
]
const USER = { name: 'Vito Andareas', email: 'vito@ngertiin.dev' }
const MEMBERS = ['Raka Pratama', 'Sinta Dewi', 'Bagus Wira', 'Lala Anggun']
const APPS = ['github', 'google-drive', 'notion', 'slack', 'linear'] as const

type BotRow = { id: string; name: string; state: 'running' | 'attention' | 'unread' | null }
const BOTS: BotRow[] = [
  { id: 'bot-aria', name: 'Aria', state: 'running' },
  { id: 'bot-citra', name: 'Citra Review', state: 'attention' },
  { id: 'bot-dewa', name: 'Dewa Infra', state: 'running' },
  { id: 'bot-eka', name: 'Eka Docs', state: 'unread' },
  { id: 'bot-bima', name: 'Bima Ops', state: null },
]
const TASKS = ['Fix scheduler Redis port', 'Release notes v0.131', 'Audit k8s cost report']

type Ctx = { org: Org; setOrg: (org: Org) => void }

/* ---------- shared pieces ---------- */

function OrgMark({ org, size = 20, className }: { org: Org; size?: number; className?: string }) {
  return <Avatar name={org.name} size={size} className={clsx('!rounded-[6px]', className)} />
}

function UserFace({ size = 24, className }: { size?: number; className?: string }) {
  return <Avatar name={USER.name} size={size} className={clsx('rounded-full', className)} />
}

/** The logos of connected apps, overlapped, as the old Connectors button drew them. */
function AppStack({ count = 3 }: { count?: number }) {
  return (
    <span aria-hidden className="inline-flex -space-x-1">
      {APPS.slice(0, count).map((provider) => (
        <span
          key={provider}
          className="flex size-4 items-center justify-center rounded bg-surface-raised ring-1 ring-line-control"
        >
          <CloudLogo provider={provider} size={10} />
        </span>
      ))}
    </span>
  )
}

/** The org actions today's team switcher offers, minus the switch submenu (orgs are listed inline). */
function OrgActions() {
  return (
    <>
      <MenuItem icon={<Monitor className="size-3.5" />} hint={<Kbd combo="mod+shift+e" />}>
        Computers & runtimes
      </MenuItem>
      <MenuItem icon={<Settings className="size-3.5" />} hint={<Kbd combo="mod+shift+," />}>
        Organization settings
      </MenuItem>
      <MenuItem icon={<UserPlus className="size-3.5" />}>Invite people</MenuItem>
    </>
  )
}

function AccountActions() {
  return (
    <>
      <MenuItem icon={<SlidersHorizontal className="size-3.5" />}>My preferences</MenuItem>
      <MenuItem icon={<Settings className="size-3.5" />} hint={<Kbd combo="mod+," />}>
        Settings
      </MenuItem>
      <MenuItem icon={<LogOut className="size-3.5" />}>Log out</MenuItem>
    </>
  )
}

function OrgList({ org, setOrg }: Ctx) {
  return (
    <MenuGroup>
      <MenuGroupLabel>Organizations</MenuGroupLabel>
      {ORGS.map((o, i) => (
        <MenuItem
          key={o.id}
          icon={<OrgMark org={o} size={16} />}
          selected={o.id === org.id}
          hint={o.id === org.id ? undefined : <Kbd combo={`ctrl+${i + 1}`} />}
          onClick={() => setOrg(o)}
        >
          {o.name}
        </MenuItem>
      ))}
      <MenuItem icon={<Users className="size-3.5" />}>Create or join</MenuItem>
    </MenuGroup>
  )
}

function UserMenu({ children }: { children: ReactNode }) {
  return (
    <Menu>
      {children}
      <MenuContent side="top" align="start" sideOffset={8} className="w-[260px] !rounded-xl !p-1.5">
        <div className="flex items-center gap-2.5 px-2 pb-2.5 pt-1.5">
          <UserFace size={28} />
          <div className="min-w-0">
            <div className="truncate text-[13.5px] font-medium text-main">{USER.name}</div>
            <div className="truncate text-[12px] text-tertiary">{USER.email}</div>
          </div>
        </div>
        <MenuSeparator />
        <AccountActions />
      </MenuContent>
    </Menu>
  )
}

const HOVER =
  'outline-none transition-colors hover:bg-[var(--sidebar-overlay-hover)] focus-visible:bg-[var(--sidebar-overlay-focus)] data-[popup-open]:bg-[var(--sidebar-overlay-active)]'

/* ---------- the sidebar body every variant shares ---------- */

type MarketStyle = 'stack' | 'count' | 'new' | 'plain'

function MarketplaceRow({ style, active, onClick }: { style: MarketStyle; active: boolean; onClick: () => void }) {
  const trailing = {
    stack: <AppStack />,
    count: <span className="text-[12px] tabular-nums text-tertiary">5 connected</span>,
    new: (
      <span className="rounded-full bg-accent-primary/15 px-1.5 py-px text-[10.5px] font-medium text-link">
        New
      </span>
    ),
    plain: null,
  }[style]

  return (
    <SidebarNavItem
      compact
      icon={<SidebarNavIcon icon={Store} />}
      label="Marketplace"
      trailing={trailing}
      active={active}
      onClick={onClick}
    />
  )
}

function BotState({ state }: { state: BotRow['state'] }) {
  if (state === 'running') return <StatusDot tone="running" label="Working" />
  if (state === 'attention') return <StatusDot tone="attention" label="Needs your input" />
  if (state === 'unread') return <StatusDot tone="unread" label="Unread reply" />

  return null
}

function Body({ market }: { market: MarketStyle }) {
  const [active, setActive] = useState('home')
  const nav = [
    { key: 'home', label: 'Home', icon: House },
    { key: 'inbox', label: 'Inbox', icon: Inbox, badge: 3 },
    { key: 'board', label: 'Board', icon: Columns3 },
    { key: 'archive', label: 'Archive', icon: Archive },
  ]

  return (
    <nav className="workspace-flat-sidebar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-2 scrollbar-thin scrollbar-overlay">
      <div className={clsx(SIDEBAR_GROUP_ITEMS_CLASS, SIDEBAR_GROUP_GAP_CLASS)}>
        {nav.map((n) => (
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
        <MarketplaceRow style={market} active={active === 'market'} onClick={() => setActive('market')} />
      </div>
      <div className={SIDEBAR_GROUP_GAP_CLASS}>
        <div className={SIDEBAR_GROUP_TITLE_CLASS}>Channels</div>
        <div className={SIDEBAR_GROUP_ITEMS_CLASS}>
          {BOTS.map((b) => (
            <SidebarNavItem
              key={b.id}
              compact
              icon={
                <AgentAvatar
                  agentId={b.id}
                  avatar={newPixelAvatarId(b.id)}
                  avatarBackground="none"
                  size={20}
                  looping={b.state === 'running'}
                  showBadge={false}
                />
              }
              label={b.name}
              trailing={<BotState state={b.state} />}
              active={active === b.id}
              onClick={() => setActive(b.id)}
            />
          ))}
        </div>
      </div>
      <div className={SIDEBAR_GROUP_GAP_CLASS}>
        <div className={SIDEBAR_GROUP_TITLE_CLASS}>Tasks</div>
        <div className={SIDEBAR_GROUP_ITEMS_CLASS}>
          {TASKS.map((task) => (
            <SidebarNavItem
              key={task}
              compact
              icon={null}
              label={task}
              active={active === task}
              onClick={() => setActive(task)}
            />
          ))}
        </div>
      </div>
    </nav>
  )
}

/* ---------- A · Dock ---------- */

/** One rounded dock: the org on the left opens the org menu, your face on the right opens yours. */
function FooterDock({ org, setOrg }: Ctx) {
  return (
    <div className="p-2.5 pt-1.5">
      <div className="flex items-center gap-1 rounded-2xl bg-surface-raised p-1 ring-1 ring-line-control/60">
        <Menu>
          <MenuTrigger className={clsx(HOVER, 'flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 text-left')}>
            <OrgMark org={org} size={24} />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[13.5px] font-medium text-primary">{org.name}</span>
              <span className="block truncate text-[11.5px] text-tertiary">
                {org.plan} · {org.seats} members
              </span>
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 text-tertiary" />
          </MenuTrigger>
          <MenuContent side="top" align="start" sideOffset={8} className="w-[260px] !rounded-xl !p-1.5">
            <OrgList org={org} setOrg={setOrg} />
            <MenuSeparator />
            <OrgActions />
          </MenuContent>
        </Menu>
        <span className="h-6 w-px bg-line-control/70" />
        <UserMenu>
          <MenuTrigger aria-label={USER.name} className={clsx(HOVER, 'flex size-10 shrink-0 items-center justify-center rounded-xl')}>
            <UserFace size={26} />
          </MenuTrigger>
        </UserMenu>
      </div>
    </div>
  )
}

/* ---------- B · Badge (the shipped SidebarFooter) ---------- */

/** The real footer, fed dummy teams: your face with the team mark pinned to its corner. */
function FooterBadge({ org, setOrg }: Ctx) {
  return (
    <SidebarFooter
      teamSegment={{
        label: org.name,
        icon: <OrgMark org={org} size={16} />,
        options: ORGS.map((o) => ({
          key: o.id,
          label: o.name,
          selected: o.id === org.id,
          icon: <OrgMark org={o} size={20} />,
          onPick: () => setOrg(o),
        })),
      }}
      user={{ id: 'u1', name: USER.name, email: USER.email } as UserInfo}
      onLogout={() => {}}
      onOpenComputers={() => {}}
      onOpenSettings={() => {}}
      onOpenMyPreferences={() => {}}
      onCreateTeam={() => {}}
      onOpenUserSettings={() => {}}
      onOpenShortcutsHelp={() => {}}
    />
  )
}

/* ---------- C · Strip ---------- */

/** Every org is a tile along the bottom; the current one stretches to show its name. */
function FooterStrip({ org, setOrg }: Ctx) {
  return (
    <div className="flex items-center gap-1 border-t border-line-control/50 px-2 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-0.5">
        {ORGS.map((o) => {
          const current = o.id === org.id

          return current ? (
            <Menu key={o.id}>
              <MenuTrigger
                className={clsx(
                  HOVER,
                  'flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-[var(--sidebar-overlay-active)] pl-1.5 pr-1.5 text-left',
                )}
              >
                <OrgMark org={o} size={20} />
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-primary">{o.name}</span>
              </MenuTrigger>
              <MenuContent side="top" align="start" sideOffset={8} className="w-[240px] !rounded-xl !p-1.5">
                <OrgActions />
              </MenuContent>
            </Menu>
          ) : (
            <button
              key={o.id}
              type="button"
              title={o.name}
              aria-label={`Switch to ${o.name}`}
              onClick={() => setOrg(o)}
              className={clsx(HOVER, 'flex size-7 shrink-0 items-center justify-center rounded-md opacity-60 grayscale-[40%] hover:opacity-100 hover:grayscale-0')}
            >
              <OrgMark org={o} size={18} />
            </button>
          )
        })}
      </div>
      <UserMenu>
        <MenuTrigger aria-label={USER.name} className={clsx(HOVER, 'flex size-9 shrink-0 items-center justify-center rounded-full')}>
          <UserFace size={26} />
        </MenuTrigger>
      </UserMenu>
    </div>
  )
}

/* ---------- D · Pass ---------- */

/** A member pass: the org on the stub, a perforation, then you. The notches cut into the sidebar. */
function FooterPass({ org, setOrg }: Ctx) {
  const notch = 'absolute top-1/2 size-3 -translate-y-1/2 rounded-full bg-[rgb(var(--color-surface-canvas))]'

  return (
    <div className="p-2.5 pt-1.5">
      <div className="overflow-hidden rounded-xl bg-surface-raised ring-1 ring-line-control/60">
        <Menu>
          <MenuTrigger className={clsx(HOVER, 'flex w-full items-center gap-2.5 px-3 pb-2.5 pt-3 text-left')}>
            <OrgMark org={org} size={28} />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[13.5px] font-semibold text-primary">{org.name}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[11px] uppercase tracking-[0.08em] text-tertiary">
                {org.plan}
                <span className="size-0.5 rounded-full bg-current" />
                {org.bots} bots
              </span>
            </span>
            <span aria-hidden className="flex -space-x-1.5">
              {MEMBERS.slice(0, 3).map((m) => (
                <Avatar key={m} name={m} size={18} className="rounded-full ring-2 ring-[rgb(var(--color-surface-raised))]" />
              ))}
            </span>
          </MenuTrigger>
          <MenuContent side="top" align="start" sideOffset={8} className="w-[260px] !rounded-xl !p-1.5">
            <OrgList org={org} setOrg={setOrg} />
            <MenuSeparator />
            <OrgActions />
          </MenuContent>
        </Menu>
        <div className="relative h-px">
          <span className={clsx(notch, '-left-1.5')} />
          <span className={clsx(notch, '-right-1.5')} />
          <span className="absolute inset-x-3 top-0 border-t border-dashed border-line-control" />
        </div>
        <UserMenu>
          <MenuTrigger className={clsx(HOVER, 'flex w-full items-center gap-2 px-3 py-2 text-left')}>
            <UserFace size={20} />
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-secondary">{USER.name}</span>
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-tertiary">{org.role}</span>
          </MenuTrigger>
        </UserMenu>
      </div>
    </div>
  )
}

/* ---------- E · Drawer ---------- */

/** No popup: the org bar unfolds upward inside the sidebar, pushing the list up. */
function FooterDrawer({ org, setOrg }: Ctx) {
  const [open, setOpen] = useState(false)

  return (
    <div className="px-2 pb-2.5 pt-1">
      <div
        className={clsx(
          'rounded-xl transition-[background-color,box-shadow] duration-300',
          open && 'bg-surface-raised ring-1 ring-line-control/60',
        )}
      >
        <div
          className="grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="px-1 pt-1">
              <div className="px-2 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-tertiary">
                Switch organization
              </div>
              {ORGS.map((o, i) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    setOrg(o)
                    setOpen(false)
                  }}
                  className={clsx(HOVER, 'flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px]')}
                >
                  <OrgMark org={o} size={20} />
                  <span className="min-w-0 flex-1 truncate text-primary">{o.name}</span>
                  {o.id === org.id ? (
                    <Check className="size-3.5 text-primary" strokeWidth={2.4} />
                  ) : (
                    <Kbd combo={`ctrl+${i + 1}`} />
                  )}
                </button>
              ))}
              <button type="button" className={clsx(HOVER, 'flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-[13px] text-secondary')}>
                <span className="flex size-5 items-center justify-center rounded-[6px] border border-dashed border-line-control">
                  <Plus className="size-3" />
                </span>
                Create or join
              </button>
              <div className="mx-2 my-1.5 h-px bg-line-control/60" />
              <div className="grid grid-cols-3 gap-1 pb-1">
                {[
                  { icon: Monitor, label: 'Computers' },
                  { icon: Settings, label: 'Settings' },
                  { icon: UserPlus, label: 'Invite' },
                ].map(({ icon: Icon, label }) => (
                  <button
                    key={label}
                    type="button"
                    className={clsx(HOVER, 'flex h-12 flex-col items-center justify-center gap-1 rounded-lg text-[11.5px] text-secondary')}
                  >
                    <Icon className="size-3.5" strokeWidth={1.8} />
                    {label}
                  </button>
                ))}
              </div>
              <div className="mx-2 mb-1 h-px bg-line-control/60" />
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 p-1">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={clsx(HOVER, 'flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 text-left')}
          >
            <OrgMark org={org} size={26} />
            <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-primary">{org.name}</span>
            <ChevronUp
              className={clsx('size-3.5 shrink-0 text-tertiary transition-transform duration-300', open && 'rotate-180')}
            />
          </button>
          <UserMenu>
            <MenuTrigger aria-label={USER.name} className={clsx(HOVER, 'flex size-10 shrink-0 items-center justify-center rounded-lg')}>
              <UserFace size={26} />
            </MenuTrigger>
          </UserMenu>
        </div>
      </div>
    </div>
  )
}

/* ---------- F · Split ---------- */

/** Two equal halves, split by a hairline: who you are on the left, where you are on the right. */
function FooterSplit({ org, setOrg }: Ctx) {
  return (
    <div className="grid grid-cols-[auto_1fr] items-stretch border-t border-line-control/50">
      <UserMenu>
        <MenuTrigger aria-label={USER.name} className={clsx(HOVER, 'relative flex w-14 items-center justify-center border-r border-line-control/50')}>
          <UserFace size={28} />
          <StatusDot tone="running" label="Online" className="absolute bottom-[14px] right-[11px] ring-2 ring-[rgb(var(--color-surface-canvas))]" />
        </MenuTrigger>
      </UserMenu>
      <Menu>
        <MenuTrigger className={clsx(HOVER, 'flex h-14 min-w-0 items-center gap-2.5 px-3 text-left')}>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block text-[10.5px] font-medium uppercase tracking-[0.1em] text-tertiary">
              Organization
            </span>
            <span className="block truncate text-[13.5px] font-medium text-primary">{org.name}</span>
          </span>
          <OrgMark org={org} size={22} />
        </MenuTrigger>
        <MenuContent side="top" align="end" sideOffset={8} className="w-[260px] !rounded-xl !p-1.5">
          <OrgList org={org} setOrg={setOrg} />
          <MenuSeparator />
          <OrgActions />
        </MenuContent>
      </Menu>
    </div>
  )
}

/* ---------- page ---------- */

const OPTIONS = [
  {
    key: 'A',
    name: 'Dock',
    note: 'Satu dock membulat di bawah: org (nama, plan, jumlah member) membuka menu org, wajahmu di kanan membuka menu akun. Marketplace di nav dengan tumpukan logo app.',
    Footer: FooterDock,
    market: 'stack',
  },
  {
    key: 'B',
    name: 'Badge',
    note: 'Kamu dan org jadi satu tanda: avatarmu dengan tile org menempel di sudutnya. Satu menu berisi daftar org inline, aksi org, lalu akun. Paling ringkas.',
    Footer: FooterBadge,
    market: 'count',
  },
  {
    key: 'C',
    name: 'Strip',
    note: 'Setiap org adalah tile di sepanjang bawah; yang aktif melebar menampilkan namanya. Pindah org satu klik tanpa membuka menu.',
    Footer: FooterStrip,
    market: 'stack',
  },
  {
    key: 'D',
    name: 'Pass',
    note: 'Kartu member: org di bagian atas dengan plan, jumlah bot dan wajah member; garis perforasi dengan takik; kamu dan role-mu di sobekan bawah.',
    Footer: FooterPass,
    market: 'new',
  },
  {
    key: 'E',
    name: 'Drawer',
    note: 'Tanpa popup: klik bar org dan ia membuka ke atas di dalam sidebar, mendorong daftar naik. Org dengan shortcut ⌃1–4, aksi org sebagai tiga tombol.',
    Footer: FooterDrawer,
    market: 'plain',
  },
  {
    key: 'F',
    name: 'Split',
    note: 'Footer dibelah garis tipis: avatar dengan dot online di kiri, label kecil "Organization" + nama org di kanan. Tenang, struktural, seperti status bar.',
    Footer: FooterSplit,
    market: 'count',
  },
] as const

function Window({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-[680px] overflow-hidden rounded-xl border border-line-control bg-appBg">
      <aside className="sidebar-surface relative z-10 flex w-[272px] shrink-0 flex-col">{children}</aside>
      <div className="m-2 ml-0 flex flex-1 items-center justify-center rounded-lg bg-surface-sheet text-[12.5px] text-tertiary">
        Content
      </div>
    </div>
  )
}

function Variant({ option }: { option: (typeof OPTIONS)[number] }) {
  const [org, setOrg] = useState(ORGS[0])
  const { Footer } = option

  return (
    <Window>
      <SidebarHeaderBar collapsed={false} onToggleCollapse={() => {}} canGoBack={false} canGoForward={false} onSearch={() => {}} />
      <Body market={option.market} />
      <Footer org={org} setOrg={setOrg} />
    </Window>
  )
}

function Page() {
  const [light, setLight] = useState(document.documentElement.classList.contains('light'))
  const [focus, setFocus] = useState<string | null>(location.hash.slice(1) || null)
  const chip = (on: boolean) =>
    clsx(
      'flex h-7 items-center gap-1.5 rounded-lg px-2.5 transition-colors',
      on ? 'bg-state-selected text-primary' : 'text-secondary hover:bg-state-hover',
    )

  return (
    <div className="h-screen overflow-y-auto bg-surface-canvas text-primary">
      <div className="mx-auto max-w-[1440px] px-6 pb-20 pt-8">
        <h1 className="text-[20px] font-semibold">Sidebar footer redesign</h1>
        <p className="mt-1 max-w-[760px] text-[13px] text-secondary">
          Org switcher pindah dari atas ke bawah, Connectors jadi menu Marketplace di nav, tombol
          help dihapus. Dibangun dari komponen asli (SidebarHeaderBar, SidebarNavItem, Menu,
          Avatar, AgentAvatar, CloudLogo, StatusDot, Kbd) dengan data dummy. Klik footer untuk
          membuka menu dan berpindah org.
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
              <p className="mb-3 mt-1 min-h-[38px] text-[12.5px] text-secondary">{option.note}</p>
              <Variant option={option} />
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
