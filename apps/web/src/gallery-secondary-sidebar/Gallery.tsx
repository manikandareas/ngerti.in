import { Component, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Moon, RotateCcw, Sun } from 'lucide-react'
import { BOT, BOT_TASK, TASK, TEAM, TEAM_INFO, USER } from './fixtures'
import { Button } from '../components/ui/button'
import { useTheme } from '../hooks/useTheme'
import { setBotDetailsOpen } from '../lib/botDetailsPanel'
import { PRIMARY_PANE_ID, setChatSummaryDocked, setChatSummaryOpen } from '../lib/chatSummaryPanel'
import { ComputersSection } from '../views/settings/ComputersSection'
import { SkillsSection, MemoriesSection } from '../views/settings/TeamPageSections'
import { AuditSection } from '../views/settings/TeamPageSections'
import { BotSidebar } from './redesign/BotSidebar'
import { GroupSidebar } from './redesign/GroupSidebar'
import { SidebarToggle } from './redesign/Sidebar'

import { views, pages } from './pages.ts'
import type { Page, View } from './pages.ts'
import { ChannelPage, TaskRedesign, TaskPage } from './GalleryPages'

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
}

function ListPanels({ children }: { children: ReactNode }) {
  return <>{children}</>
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

export function Gallery() {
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
