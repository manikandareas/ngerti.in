// Standalone visual workbench: real Ngertiin pages, with an isolated sample workspace.
import { QueryClientProvider } from '@tanstack/react-query'
import { Component, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, Moon, RotateCcw, Sun } from 'lucide-react'

import './fixtures'
import '../index.css'
import '../styles/transitions-root.css'
import '../styles/transitions.css'
import '../styles/bot-bubble.css'
import '../styles/bot-composer.css'
import '../styles/task-turn.css'
import '../styles/chat-redesign.css'

import { BOT, BOT_TASK, DM, GROUP, TASK, TEAM, TEAM_INFO, USER, installFixtures } from './fixtures'
import { AgentPanel } from '../components/agent/AgentPanel'
import { AgentProviderIcon } from '../components/agent/panel/icons'
import { ChatSummaryPanel } from '../components/agent/summary/ChatSummaryPanel'
import { ChatSummaryToggle } from '../components/agent/summary/ChatSummaryToggle'
import { useOpenQuestions } from '../components/agent/summary/useOpenQuestions'
import type { JournalChatTarget } from '../lib/journalEvent'
import { useSessionInputRequests } from '../components/agent/summary/useSessionInputRequests'
import { ChannelPane } from '../components/channels/ChannelPane'
import { ToastProvider } from '../components/ui/ToastProvider'
import { Button } from '../components/ui/button'
import { ThemeProvider } from '../hooks/ThemeProvider'
import { useTheme } from '../hooks/useTheme'
import { CurrentUserContext } from '../hooks/useCurrentUser'
import { setBotDetailsOpen } from '../lib/botDetailsPanel'
import {
  PRIMARY_PANE_ID,
  setChatSummaryDocked,
  setChatSummaryOpen,
  useChatSummaryOpen,
} from '../lib/chatSummaryPanel'
import { queryClient } from '../lib/query/client'
import { ComputersSection } from '../views/settings/ComputersSection'
import { SkillsSection, MemoriesSection } from '../views/settings/TeamPageSections'
import { AuditSection } from '../views/settings/personalSections'
import { useTransferDownloads } from '../components/agent/panel/useTransferDownloads'
import type { Tab } from '../components/agent/panel/model'
import { WorkspaceDockPanels } from '../app/workspace/WorkspaceDockPanels'
import { createWorkspaceTab } from '../app/workspaceTabFactory'
import { useGalleryWorkspace } from './workspace'
import { BotSidebar } from './redesign/BotSidebar'
import { GroupSidebar } from './redesign/GroupSidebar'
import { SidebarToggle } from './redesign/Sidebar'
import { TaskSidebar } from './redesign/TaskSidebar'
import './redesign/redesign.css'
import { putFilePreview } from '../lib/filePreviews'
import { toast } from '../components/ui/toast'

installFixtures()
document.documentElement.classList.add('web-shell')
queryClient.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false } })
putFilePreview(
  '~file-gallery-report',
  'Release readiness.md',
  '# Release readiness\n\n**Status: Ready for review**\n\n- Responsive layout verified\n- Design tokens updated\n- Accessibility review in progress\n\n## Next steps\n\nConfirm the mobile layout and publish the release notes.',
)

const pages = [
  {
    id: 'bot',
    label: 'Bot Chat',
    panel: 'Bot details',
    hint: 'Click the Bot name to open or close details.',
  },
  {
    id: 'group',
    label: 'Group Chat',
    panel: 'Group Chat summary',
    hint: 'Click the summary button in the title bar.',
  },
  {
    id: 'task',
    label: 'Task',
    panel: 'Task summary',
    hint: 'Click the summary button in the title bar.',
  },
  {
    id: 'bot-task',
    label: 'Bot Task',
    panel: 'Task summary',
    hint: 'The Task opened from a Bot chat has its own summary.',
  },
  {
    id: 'computers',
    label: 'Computers',
    panel: 'Runtime details',
    hint: 'Select a runtime from the list.',
  },
  {
    id: 'skills',
    label: 'Skills',
    panel: 'Skill details',
    hint: 'Select a skill; try the Team and Personal tabs.',
  },
  {
    id: 'memories',
    label: 'Memories',
    panel: 'Memory details',
    hint: 'Select a memory; try Personal, Team, Active and Removed.',
  },
  {
    id: 'audit',
    label: 'Audit Log',
    panel: 'Audit journal',
    hint: 'Select a task name, or switch to All events and open an event.',
  },
  {
    id: 'dock',
    label: 'Workspace Panel',
    panel: 'Workspace dock',
    hint: 'Open, resize, expand, and switch tabs in the real dock.',
  },
] as const
type Page = (typeof pages)[number]['id']
const views = [
  ['actual', 'Actual'],
  ['redesign', 'Redesign'],
  ['compare', 'Side by side'],
] as const
type View = (typeof views)[number][0]
/** Redesigned panels, keyed by the page whose actual panel they replace. */
const REDESIGN: Partial<
  Record<
    Page,
    (
      openTask: (id: string) => void,
      at: { sessionId: string; navigate: (page: Page) => void },
    ) => ReactNode
  >
> = {
  bot: (openTask) => (
    <div className="ssr-redesign workspace-desk flex min-h-0 min-w-0 flex-1">
      <ChannelPage group={false} onOpenSession={openTask} grip={<SidebarToggle />} />
      <BotSidebar onOpenTask={() => openTask(BOT)} />
    </div>
  ),
  group: (openTask) => (
    <div className="ssr-redesign workspace-desk flex min-h-0 min-w-0 flex-1">
      <ChannelPage
        group
        onOpenSession={openTask}
        grip={
          <>
            <SidebarToggle />
          </>
        }
      />
      <GroupSidebar />
    </div>
  ),
  task: (openTask, { sessionId }) => (
    <TaskRedesign sessionId={sessionId} onOpenSession={openTask} />
  ),
  'bot-task': (openTask, { sessionId, navigate }) => (
    <TaskRedesign
      sessionId={sessionId}
      // The Bot it came from opens as its chat, as Back does.
      onOpenSession={(id) => (id === BOT ? navigate('bot') : openTask(id))}
      back={() => navigate('bot')}
    />
  ),
  // The list pages keep their own panel, drawn as one: see redesign/DetailPanel.tsx.
  computers: () => (
    <ListPanels>
      <ComputersSection team={TEAM_INFO} />
    </ListPanels>
  ),
  skills: () => (
    <ListPanels>
      <SkillsSection teamId={TEAM} currentUserId={USER.id} />
    </ListPanels>
  ),
  memories: () => (
    <ListPanels>
      <MemoriesSection teamId={TEAM} />
    </ListPanels>
  ),
  audit: (openTask) => (
    <ListPanels>
      <AuditSection teamId={TEAM} onOpenConversation={openTask} />
    </ListPanels>
  ),
  // The workspace panel is gone: its Files, Computer, Browser and Terminal are the sidebar's tabs.
  dock: (openTask, { sessionId }) => (
    <TaskRedesign sessionId={sessionId} onOpenSession={openTask} />
  ),
}
function ListPanels({ children }: { children: ReactNode }) { return <>{children}</> }
const notify = (label: string) => toast.success('Gallery only', label)
const openLink = (href: string) => {
  notify(href)
  return true
}

function ChannelPage({
  group,
  onOpenSession,
  grip,
}: {
  group: boolean
  onOpenSession: (id: string) => void
  grip?: ReactNode
}) {
  // Bot details reads the same transfer store that a mounted Task transcript publishes.
  useTransferDownloads(
    {
      sessionId: BOT,
      messages: [
        {
          id: 'bot-output',
          role: 'assistant',
          parts: [{ type: 'text', text: 'Report completed.' }],
        },
      ],
    } as Tab,
    TEAM,
    false,
  )
  return (
    <main
      data-workspace-focus-surface="session"
      className="workspace-content-surface relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <ChannelPane
        teamId={TEAM}
        channelId={group ? GROUP : DM}
        user={USER}
        dockOpen={false}
        onOpenSession={onOpenSession}
        onOpenTask={onOpenSession}
        onOpenNgertiinLink={openLink}
        grip={grip}
      />
    </main>
  )
}

function TaskPage({
  sessionId,
  onOpenSession,
  back,
  dockOpen = false,
  expanded = false,
  sidebar,
}: {
  sessionId: string
  onOpenSession: (id: string) => void
  back?: () => void
  dockOpen?: boolean
  expanded?: boolean
  /** The redesign's sidebar, beside the page in place of the Task summary inside it. */
  sidebar?: (openRequest: (id: string, target?: JournalChatTarget) => void) => ReactNode
}) {
  const open = useChatSummaryOpen(PRIMARY_PANE_ID)
  const requests = useSessionInputRequests(sessionId, TEAM)
  const openQuestions = useOpenQuestions(sessionId, requests)
  const [locate, setLocate] = useState<{ sessionId: string; target: JournalChatTarget } | null>(
    null,
  )
  const [title, setTitle] = useState(
    sessionId === TASK ? 'Release readiness review' : 'Review homepage release',
  )
  useEffect(() => setChatSummaryDocked(PRIMARY_PANE_ID, dockOpen), [dockOpen])
  const openRequest = (id: string, target?: JournalChatTarget) => {
    if (id !== sessionId) onOpenSession(id)
    if (target) setLocate({ sessionId: id, target })
  }
  const page = (
    <main
      data-workspace-focus-surface="session"
      inert={expanded}
      className={`workspace-content-surface relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${dockOpen ? 'workspace-content-surface--leading' : ''} ${expanded ? 'workspace-content-surface--collapsed' : ''}`}
    >
      <header className="workspace-agent-titlebar sheet-titlebar-row flex h-[42px] shrink-0 items-center gap-2 px-3">
        {back && (
          <Button variant="ghost" size="sm" onClick={back}>
            <ArrowLeft className="size-4" /> Back to conversation
          </Button>
        )}
        <AgentProviderIcon provider="codex" className="size-4" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-main">{title}</span>
        {sidebar ? (
          <SidebarToggle />
        ) : (
          <ChatSummaryToggle active sessionId={sessionId} pendingCount={requests.requests.length} />
        )}
      </header>
      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1">
          <AgentPanel
            variant="page"
            open
            teamId={TEAM}
            userName={USER.name}
            sessionId={sessionId}
            openQuestions={openQuestions}
            pendingLocate={locate}
            onLocateConsumed={() => setLocate(null)}
            focusComposerOnOpen={false}
            isTeamAdmin
            onTitleChange={setTitle}
            onSessionChange={(id) => {
              if (id && id !== sessionId) onOpenSession(id)
            }}
            onOpenNgertiinLink={openLink}
            onOpenAgentSettings={() => notify('Computers')}
          />
        </div>
        {!sidebar && (
          <ChatSummaryPanel
            key={sessionId}
            open={open}
            sessionId={sessionId}
            teamId={TEAM}
            onOpenLink={openLink}
            onOpenSession={onOpenSession}
            onOpenRequest={openRequest}
            requests={requests.requests}
            requestsLoaded={requests.loaded}
            requestsFailed={requests.failed}
          />
        )}
      </div>
    </main>
  )

  return sidebar ? (
    <>
      {page}
      {sidebar(openRequest)}
    </>
  ) : (
    page
  )
}

function TaskRedesign({
  sessionId,
  onOpenSession,
  back,
}: {
  sessionId: string
  onOpenSession: (id: string) => void
  back?: () => void
}) {
  return (
    <div className="ssr-redesign workspace-desk flex min-h-0 min-w-0 flex-1">
      <TaskPage
        sessionId={sessionId}
        onOpenSession={onOpenSession}
        back={back}
        sidebar={(openRequest) => (
          <TaskSidebar
            key={sessionId}
            sessionId={sessionId}
            onOpenSession={onOpenSession}
            onOpenRequest={openRequest}
            onOpenLink={openLink}
          />
        )}
      />
    </div>
  )
}

function DockPage() {
  const ws = useGalleryWorkspace(() => [
    createWorkspaceTab(TEAM),
    { ...createWorkspaceTab(TEAM), active: 'team.files', filter: '/workspace/' },
    { ...createWorkspaceTab(TEAM), active: 'team.artifact', filter: '~file-gallery-report' },
    { ...createWorkspaceTab(TEAM), active: 'team.desktop', filter: 'demo-box' },
  ])
  const { dockOpen, workspaceDockExpanded } = ws
  return (
    <div className="workspace-conversation-surface relative flex min-h-0 min-w-0 flex-1 overflow-hidden @container">
      <TaskPage
        sessionId={TASK}
        onOpenSession={() => notify('Task selected')}
        dockOpen={dockOpen}
        expanded={dockOpen && workspaceDockExpanded}
      />
      <WorkspaceDockPanels ws={ws} user={USER} />
    </div>
  )
}

class PreviewBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    return this.state.error ? (
      <div className="m-6 min-w-0 overflow-auto rounded-lg border border-line-control p-4 text-sm">
        <p className="font-medium">Preview failed</p>
        <pre className="mt-3 whitespace-pre-wrap text-xs text-secondary">
          {this.state.error.stack ?? this.state.error.message}
        </pre>
      </div>
    ) : (
      this.props.children
    )
  }
}
function NotRedesigned() {
  return (
    <div className="m-4 flex flex-1 items-center justify-center rounded-lg border border-dashed border-line-control p-6 text-[12px] text-tertiary">
      Not redesigned yet
    </div>
  )
}

function Gallery() {
  const [view, setViewState] = useState<View>(
    () =>
      views.find(([id]) => id === new URLSearchParams(location.search).get('view'))?.[0] ??
      'actual',
  )
  // Kept in the URL so "Reset samples" reloads into the same view.
  const setView = (next: View) => {
    const url = new URL(location.href)
    url.searchParams.set('view', next)
    history.replaceState(null, '', url)
    setViewState(next)
  }
  const [page, setPage] = useState<Page>('bot')
  const [sessionId, setSessionId] = useState(TASK)
  const { resolved: theme, setPreference: setTheme } = useTheme()
  const active = pages.find((entry) => entry.id === page)!
  const navigate = (next: Page) => {
    setPage(next)
    setSessionId(next === 'bot-task' ? BOT_TASK : TASK)
    if (next === 'bot') setBotDetailsOpen(true)
    if (next === 'group' || next === 'task' || next === 'bot-task')
      setChatSummaryOpen(PRIMARY_PANE_ID, true)
    if (next === 'dock') setChatSummaryOpen(PRIMARY_PANE_ID, false)
    setChatSummaryDocked(PRIMARY_PANE_ID, false)
  }
  const task = (id: string) => {
    setSessionId(id)
    setPage(id === BOT || id === BOT_TASK ? 'bot-task' : 'task')
    setChatSummaryOpen(PRIMARY_PANE_ID, true)
  }
  useEffect(() => {
    setBotDetailsOpen(true)
    setChatSummaryOpen(PRIMARY_PANE_ID, true)
  }, [])
  const actual = (
    <PreviewBoundary>
      {(page === 'bot' || page === 'group') && (
        <ChannelPage group={page === 'group'} onOpenSession={task} />
      )}
      {(page === 'task' || page === 'bot-task') && (
        <TaskPage
          sessionId={sessionId}
          onOpenSession={task}
          back={page === 'bot-task' ? () => navigate('bot') : undefined}
        />
      )}
      {page === 'computers' && <ComputersSection team={TEAM_INFO} />}
      {page === 'skills' && <SkillsSection teamId={TEAM} currentUserId={USER.id} />}
      {page === 'memories' && <MemoriesSection teamId={TEAM} />}
      {page === 'audit' && <AuditSection teamId={TEAM} onOpenConversation={task} />}
      {page === 'dock' && <DockPage />}
    </PreviewBoundary>
  )
  const renderRedesign = REDESIGN[page]
  const redesign = renderRedesign ? (
    <PreviewBoundary>{renderRedesign(task, { sessionId, navigate })}</PreviewBoundary>
  ) : (
    <NotRedesigned />
  )
  const redesigned = pages.filter((entry) => REDESIGN[entry.id]).length
  const pane = 'relative flex min-h-0 min-w-0 flex-1 overflow-hidden @container'
  return (
    <div className="flex h-screen min-h-0 flex-col bg-main text-main">
      <header className="shrink-0 border-b border-line-control/60 px-5 pb-3 pt-4">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[17px] font-semibold tracking-tight">
                Secondary sidebar gallery
              </h1>
              <span className="rounded-md bg-state-selected px-2 py-1 text-[10px] font-medium text-tertiary">
                Sample data
              </span>
            </div>
            <p className="mt-1 text-xs text-tertiary">
              Production components · interactive isolated workspace · {redesigned}/{pages.length}{' '}
              redesigned
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <div className="mr-1 flex rounded-lg border border-line-control bg-surface-primary p-0.5 text-[12px]">
              {views.map(([id, label]) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={view === id}
                  onClick={() => setView(id)}
                  className={`rounded-md px-3 py-1 ${view === id ? 'bg-state-selected font-medium text-main' : 'text-tertiary hover:text-secondary'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}{' '}
              {theme === 'dark' ? 'Light' : 'Dark'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => location.reload()}>
              <RotateCcw className="size-3.5" /> Reset samples
            </Button>
          </div>
        </div>
        <nav aria-label="Gallery pages" className="flex flex-wrap gap-1">
          {pages.map((entry) => (
            <button
              type="button"
              key={entry.id}
              aria-current={page === entry.id ? 'page' : undefined}
              onClick={() => navigate(entry.id)}
              className={`rounded-lg px-3 py-2 text-[12px] font-medium transition-colors ${page === entry.id ? 'bg-state-selected text-main' : 'text-secondary hover:bg-state-hover'}`}
            >
              {entry.label}
              {REDESIGN[entry.id] && <span className="ml-1.5 text-tertiary">•</span>}
            </button>
          ))}
        </nav>
      </header>
      <div className="flex shrink-0 items-center gap-2 border-b border-line-control/50 bg-surface-canvas px-5 py-2 text-xs">
        <span className="font-medium text-secondary">{active.panel}</span>
        <span className="text-tertiary">· {active.hint}</span>
      </div>
      {view === 'compare' ? (
        <section className="flex min-h-0 min-w-0 flex-1 divide-x divide-line-control" key={page}>
          {(
            [
              ['Actual', actual],
              ['Redesign', redesign],
            ] as const
          ).map(([label, content]) => (
            <div key={label} className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="shrink-0 border-b border-line-control/50 px-4 py-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-tertiary">
                {label}
              </div>
              <div className={pane}>{content}</div>
            </div>
          ))}
        </section>
      ) : (
        <section className={pane} key={`${view}-${page}`}>
          {view === 'actual' ? actual : redesign}
        </section>
      )}
    </div>
  )
}

const root = createRoot(document.getElementById('root')!)
import.meta.hot?.dispose(() => root.unmount())
root.render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={USER}>
      <ThemeProvider>
        <ToastProvider>
          <Gallery />
        </ToastProvider>
      </ThemeProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
