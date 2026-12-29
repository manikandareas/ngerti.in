import { clsx } from 'clsx'
import { ArrowLeft } from 'lucide-react'
import { useMemo, useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { useLinkedWork } from '../../components/channels/useLinkedWork'
import { AgentPanel } from '../../components/agent/AgentPanel'
import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { ChatSummaryPanel } from '../../components/agent/summary/ChatSummaryPanel'
import { ChatSummaryToggle } from '../../components/agent/summary/ChatSummaryToggle'
import { useSessionInputRequests } from '../../components/agent/summary/useSessionInputRequests'
import { workStatusNames } from '../../components/channels/linkedWorkModel'
import { SkeletonReveal } from '../../components/SkeletonReveal'
import { HeaderEdge } from '../../components/ui/header-edge'
import { useDetailSidebarTransition } from '../../hooks/useDetailSidebarTransition'
import { t } from '../../i18n'

import { useConversationSidebar } from './ConversationSidebarContext'
import { CORNER_TITLEBAR_CLASS, CornerSidebarToggle } from './CornerSidebarToggle'
import { useOwnPaneSummary } from './usePaneSummary'
import { useWorkspacePane, WorkspacePaneContext } from './WorkspacePaneContext'

import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'
import type { AgentProvider } from '../../types/runtime'
import type { ComponentProps } from 'react'

/** The conversation in outline while the page slides in. */
function TaskSkeleton() {
  const bar = 'h-3 rounded bg-state-selected'

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 px-6 py-6">
      <div className={`${bar} ml-auto w-48`} />
      <div className={`${bar} w-full`} />
      <div className={`${bar} w-5/6`} />
      <div className={`${bar} w-2/3`} />
      <div className="mt-auto h-24 rounded-2xl border border-line-control/60" />
    </div>
  )
}

/** The temporary Task must not take over its underlying chat's summary state. */
export function BotTaskMode(props: ComponentProps<typeof BotTaskBody>) {
  const pane = useWorkspacePane()
  const scoped = useMemo(
    () => (pane ? { ...pane, paneId: `${pane.paneId}:bot-task` } : null),
    [pane],
  )

  return (
    <WorkspacePaneContext value={scoped}>
      <BotTaskBody {...props} />
    </WorkspacePaneContext>
  )
}

function BotTaskBody({
  ws,
  user,
  teamId,
  sessionId,
  onSessionChange,
  onBack,
}: {
  ws: WorkspaceController
  user: UserInfo
  teamId: string
  sessionId: string
  onSessionChange: (sessionId: string) => void
  onBack: () => void
}) {
  const pane = useWorkspacePane()
  const sidebar = useConversationSidebar()
  const { open: summaryOpen } = useOwnPaneSummary(sessionId)
  const inputQueue = useSessionInputRequests(sessionId, teamId)

  const [title, setTitle] = useState('')
  const [provider, setProvider] = useState<AgentProvider | undefined>()
  const corner = useWorkspacePane()?.cornerPane ?? false
  const { work } = useLinkedWork(teamId, ws.selectedSessionId ?? null, true, onSessionChange)
  const linked = work.find((row) => row.sessionId === sessionId)
  const parent = useAgentSessions(teamId).data?.find((row) => row.sessionId === linked?.sourceId)
  const { open, panelRef, requestClose } = useDetailSidebarTransition(onBack, undefined, {
    closeOnEscape: false,
  })
  // Start fetching as the panel opens, in parallel with the slide.
  const [settled, setSettled] = useState(false)

  if (open && !settled) setSettled(true)

  return (
    <section
      ref={panelRef}
      data-workspace-focus-surface="session"
      data-open={open ? 'true' : 'false'}
      className={`t-bot-task-mode workspace-content-surface chat-titlebar-overlay-host absolute inset-0 z-20 flex min-h-0 min-w-0 flex-col overflow-hidden ${(sidebar?.visible ?? ws.dockOpen) ? 'workspace-content-surface--leading' : ''}`}
    >
      <header
        className={clsx(
          'sheet-titlebar-row chat-titlebar-overlay titlebar-drag @container/task-title flex items-center gap-1.5 px-3',
          corner && CORNER_TITLEBAR_CLASS,
        )}
      >
        <CornerSidebarToggle />
        <button
          type="button"
          onClick={requestClose}
          aria-label={t('Back to conversation')}
          title={t('Back to conversation')}
          className="titlebar-no-drag flex h-7 flex-shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-secondary hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          <ArrowLeft className="size-4" strokeWidth={1.7} />
          <span className="hidden @[640px]/task-title:inline">{t('Back to conversation')}</span>
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-2 text-[13px] font-medium text-main">
          {parent ? (
            <span className="flex shrink-0 items-center gap-2" title={parent.title}>
              <AgentAvatar
                agentId={parent.sessionId}
                avatar={parent.avatar}
                avatarBackground={parent.avatarBackground}
                size={20}
              />
              <span className="hidden max-w-32 truncate text-secondary @[520px]/task-title:inline">
                {parent.title} ·
              </span>
            </span>
          ) : (
            <AgentProviderIcon provider={provider} className="size-4 shrink-0" />
          )}
          <span className="flex min-w-0 flex-1 flex-col leading-4 @[520px]/task-title:flex-row @[520px]/task-title:items-center @[520px]/task-title:gap-2">
            <span className="truncate" title={title || linked?.title}>
              {title || linked?.title || t('Task')}
            </span>
            {linked && (
              <span
                className="truncate text-xs text-secondary @[520px]/task-title:max-w-[45%] @[520px]/task-title:shrink-0"
                role="status"
              >
                {workStatusNames[linked.status]}
              </span>
            )}
          </span>
        </div>
        <ChatSummaryToggle
          active={pane?.active !== false}
          sessionId={sessionId}
          pendingCount={inputQueue.requests.length}
        />
      </header>
      <HeaderEdge className="header-edge--overlay relative flex min-h-0 flex-1">
        <SkeletonReveal
          ready={settled}
          skeleton={<TaskSkeleton />}
          className="flex min-h-0 flex-1 flex-col [&>*]:flex [&>*]:min-h-0 [&>*]:flex-1 [&>*]:flex-col"
        >
          <AgentPanel
            variant="page"
            open
            userName={user.name}
            teamId={teamId}
            sessionId={sessionId}
            isTeamAdmin={ws.currentTeam?.role === 'ADMINISTRATOR'}
            autoFocusComposer
            pendingLocate={ws.auditChatLocate}
            onLocateConsumed={() => ws.setAuditChatLocate(null)}
            onSessionChange={(nextId) => (nextId ? onSessionChange(nextId) : requestClose())}
            onOpenNgertiinLink={ws.stableOpenNgertiinLinkFromChat}
            onOpenAgentSettings={() => ws.openSettingsSection('workspace.agent')}
            onTitleChange={(nextTitle, reportedId, agentRuntime) => {
              if (reportedId !== sessionId) return
              setTitle(nextTitle)
              setProvider(agentRuntime)
            }}
          />
        </SkeletonReveal>
        <ChatSummaryPanel
          sidebarOwner={sessionId}
          key={sessionId}
          open={summaryOpen}
          sessionId={sessionId}
          teamId={teamId}
          onOpenLink={ws.stableOpenSessionResource}
          onOpenSession={onSessionChange}
          onOpenRequest={(id, target) => {
            onSessionChange(id)
            ws.setAuditChatLocate(target ? { sessionId: id, target } : null)
          }}
          requests={inputQueue.requests}
          requestsLoaded={inputQueue.loaded}
          requestsFailed={inputQueue.failed}
        />
      </HeaderEdge>
    </section>
  )
}
