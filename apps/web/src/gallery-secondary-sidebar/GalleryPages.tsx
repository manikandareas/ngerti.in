import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { BOT, DM, GROUP, TASK, TEAM, USER } from './fixtures'
import { AgentPanel } from '../components/agent/AgentPanel'
import { AgentProviderIcon } from '../components/agent/panel/icons'
import { ChatSummaryPanel } from '../components/agent/summary/ChatSummaryPanel'
import { ChatSummaryToggle } from '../components/agent/summary/ChatSummaryToggle'
import { useOpenQuestions } from '../components/agent/summary/useOpenQuestions'
import type { JournalChatTarget } from '../lib/journalEvent'
import { useSessionInputRequests } from '../components/agent/summary/useSessionInputRequests'
import { ChannelPane } from '../components/channels/ChannelPane'
import { Button } from '../components/ui/button'
import { PRIMARY_PANE_ID, setChatSummaryDocked, useChatSummaryOpen } from '../lib/chatSummaryPanel'
import { useTransferDownloads } from '../components/agent/panel/useTransferDownloads'
import type { Tab } from '../components/agent/panel/model'
import { SidebarToggle } from './redesign/Sidebar'
import { TaskSidebar } from './redesign/TaskSidebar'
import { toast } from '../components/ui/toast'

const notify = (label: string) => toast.success('Gallery only', label)
const openLink = (href: string) => {
  notify(href)

  return true
}

export function ChannelPage({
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
        onOpenSession={onOpenSession}
        onOpenTask={onOpenSession}
        onOpenNgertiinLink={openLink}
        grip={grip}
      />
    </main>
  )
}

export function TaskPage({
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

export function TaskRedesign({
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
