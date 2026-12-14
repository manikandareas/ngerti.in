// Redesign: a Task's summary and its workspace dock as one sidebar with tabs, as the Bot and
// Group Chat sidebars do. Each block reads the same data the production summary does.
import { clsx } from 'clsx'
import { Archive, GitFork, ListTodo, MessageSquarePlus } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { shellsFromRuntimeState } from '../../components/agent/panel/shells'
import { threadRuntimeName } from '../../components/agent/panel/threadBadges'
import { changesOf, subAgentsOf } from '../../components/agent/summary/chatSummaryModel'
import { summaryTriggerHome } from '../../components/agent/summary/chatSummaryTriggerHome'
import { ProjectForkDialog } from '../../components/agent/summary/ProjectForkDialog'
import { useChatSummary } from '../../components/agent/summary/useChatSummary'
import { useSessionInputRequests } from '../../components/agent/summary/useSessionInputRequests'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/tooltip'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { archiveChat } from '../../lib/archiveChat'
import { announceChatArchived } from '../../lib/chatArchiveEvents'
import { runtimeTurnActive } from '../../lib/runtimeExecution'
import { TEAM } from '../fixtures'

import { ComputerPane } from './ComputerPane'
import { Empty } from './FilePreview'
import { FilesPane } from './FilesPane'
import { BrowserPane } from './panes'
import { GoalsSection, InputSection, RoutineSection } from './sections'
import { chip } from '../../components/secondary-sidebar/rows'
import { Sidebar } from './Sidebar'
import { iconButton } from '../../components/secondary-sidebar/rows'
import { BackgroundSection, LinkedSection, OutputsSection, SubTasksSection } from './taskSections'
import { TerminalPane } from './TerminalPane'
import { WorkspaceDetail, WorkspaceSection } from './WorkspaceSection'

import type { Workspace, WorkspaceView } from './WorkspaceSection'
import type { AgentConversation } from '../../api'
import type { JournalChatTarget } from '../../lib/journalEvent'
import type { DiffSelection } from '../../lib/projectWorkspace'

const TABS = ['Task', 'Files', 'Computer', 'Browser', 'Terminal'] as const

type Tab = (typeof TABS)[number]

type Props = {
  sessionId: string
  onOpenSession: (sessionId: string) => void
  /** Opens the chat at the message asking this question. */
  onOpenRequest: (sessionId: string, target?: JournalChatTarget) => void
  onOpenLink: (url: string) => void
}

/** The project folder the summary offers tools for: the owner's, once it is ready. */
function workspaceOf(conversation: AgentConversation | undefined): Workspace | undefined {
  const workspace = conversation?.workspace

  if (conversation?.isOwner !== true || !workspace?.computer) return undefined
  if (workspace.state && workspace.state !== 'ready') return undefined

  return { ...workspace, computer: workspace.computer }
}

/** Fork, side chat and archive: what the production summary's buttons did, as icons. */
function HeroActions({
  conversation,
  onOpenSession,
}: {
  conversation: AgentConversation
  onOpenSession: (sessionId: string) => void
}) {
  const [fork, setFork] = useState<'fork' | 'side-chat' | null>(null)
  const [archiving, setArchiving] = useState(false)
  const { sessionId, workspace } = conversation
  const projectId = workspace?.projectId
  const canFork =
    projectId && conversation.isOwner && !conversation.avatar && conversation.kind !== 'channel'
  const canArchive =
    (conversation.canArchive ?? (conversation.isOwner !== false || conversation.canManage)) &&
    !conversation.archivedAt

  async function archive() {
    setArchiving(true)
    try {
      await archiveChat(sessionId, TEAM)
      announceChatArchived({ sessionId, teamId: TEAM })
    } catch (error) {
      toast.apiError('Could not archive task', error)
    } finally {
      setArchiving(false)
    }
  }

  return (
    <div className="absolute top-2 right-2 flex items-center gap-0.5">
      {canFork && (
        <>
          <Tooltip side="bottom" content="Fork task">
            <button
              type="button"
              aria-label="Fork task"
              onClick={() => setFork('fork')}
              className={iconButton}
            >
              <GitFork className="size-3.5" />
            </button>
          </Tooltip>
          <Tooltip side="bottom" content="Side chat">
            <button
              type="button"
              aria-label="Side chat"
              onClick={() => setFork('side-chat')}
              className={iconButton}
            >
              <MessageSquarePlus className="size-3.5" />
            </button>
          </Tooltip>
        </>
      )}
      {canArchive && (
        <Tooltip side="bottom" content="Archive">
          <button
            type="button"
            aria-label="Archive"
            disabled={archiving}
            onClick={() => void archive()}
            className={clsx(iconButton, 'disabled:opacity-50')}
          >
            <Archive className="size-3.5" />
          </button>
        </Tooltip>
      )}
      {fork && projectId && (
        <ProjectForkDialog
          teamId={TEAM}
          sessionId={sessionId}
          projectId={projectId}
          path={workspace.path}
          kind={fork}
          onClose={() => setFork(null)}
          onOpen={onOpenSession}
        />
      )}
    </div>
  )
}

/** What the Task is, on what, whether it is working now, and where it came from. */
function Hero({
  sessionId,
  conversation,
  onOpenSession,
}: {
  sessionId: string
  conversation: AgentConversation | undefined
  onOpenSession: (sessionId: string) => void
}) {
  const working = runtimeTurnActive(useAgentRuntimeStates().get(sessionId))
  const origin = conversation?.projectFork?.sourceSessionId ?? conversation?.parentSessionId
  const from = useAgentSessions(TEAM).data?.find((row) => row.sessionId === origin)

  return (
    <header className="relative flex shrink-0 flex-col items-center px-5 pt-8 pb-5 text-center">
      {conversation && <HeroActions conversation={conversation} onOpenSession={onOpenSession} />}
      <span className="relative flex size-[72px] items-center justify-center rounded-[22px] bg-[rgba(var(--color-text-base),0.05)]">
        <AgentProviderIcon provider={conversation?.agentRuntime} className="size-9" />
        <span
          className={clsx(
            'absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full ring-[3px] ring-[rgb(var(--color-surface-sheet))]',
            working ? 'bg-success' : 'bg-line-control',
          )}
        />
      </span>
      <h2 className="mt-3 line-clamp-2 w-full text-[17px] font-semibold text-main">
        {conversation?.title ?? 'Task'}
      </h2>
      <p className="text-[12px] text-tertiary">
        {[
          threadRuntimeName(conversation?.agentRuntime, conversation?.runtimeLabel),
          working ? 'Working' : 'Idle',
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {from && (
        <button
          type="button"
          onClick={() => onOpenSession(from.sessionId)}
          className={clsx(chip, 'mt-3 max-w-full pl-1')}
        >
          <AgentAvatar
            agentId={from.sessionId}
            avatar={from.avatar}
            avatarBackground={from.avatarBackground}
            provider={from.agentRuntime}
            size={20}
            showBadge={false}
          />
          <span className="truncate">
            {conversation?.projectFork ? 'Forked from' : 'From'} {from.title}
          </span>
        </button>
      )}
    </header>
  )
}

function TaskTab({
  sessionId,
  onOpenSession,
  onOpenRequest,
  onOpenLink,
  onTab,
}: Props & { onTab: (tab: Tab) => void }) {
  const [detail, setDetail] = useState<{ view: WorkspaceView; selection?: DiffSelection }>()
  const { loaded, conversation, threads, outputs } = useChatSummary(sessionId, TEAM)
  const inputs = useSessionInputRequests(sessionId, TEAM)
  const runtimeStates = useAgentRuntimeStates()
  const workspace = workspaceOf(conversation)

  if (detail && workspace)
    return (
      <WorkspaceDetail
        sessionId={sessionId}
        workspace={workspace}
        view={detail.view}
        selection={detail.selection}
        onBack={() => setDetail(undefined)}
        onReviewCommit={(commit) =>
          setDetail({ view: 'changes', selection: { mode: 'commit', commit } })
        }
        onTerminal={() => onTab('Terminal')}
        onOpenLink={onOpenLink}
      />
    )

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-6">
      <Hero sessionId={sessionId} conversation={conversation} onOpenSession={onOpenSession} />
      <div className="ssr-stack flex shrink-0 flex-col">
        <InputSection
          requests={inputs.requests}
          onOpen={({ sessionId: asker, inputRequest: { id, question, options } }) =>
            onOpenRequest(asker, { toolCallId: id, question, options })
          }
        />
        {workspace && (
          <WorkspaceSection
            sessionId={sessionId}
            workspace={workspace}
            onOpen={(view) => setDetail({ view })}
            onBrowse={() => onTab('Files')}
          />
        )}
        <BackgroundSection shells={shellsFromRuntimeState(runtimeStates.get(sessionId))} />
        <GoalsSection sessionId={sessionId} />
        <RoutineSection sessionId={summaryTriggerHome(sessionId, conversation)} />
        <LinkedSection
          resources={changesOf(conversation?.linkedResources ?? [])}
          onOpenLink={onOpenLink}
        />
        <SubTasksSection subAgents={subAgentsOf(threads, runtimeStates)} onOpen={onOpenSession} />
        <OutputsSection sessionId={sessionId} files={outputs} />
        {loaded && !conversation && (
          <Empty
            icon={<ListTodo />}
            title="Nothing here yet"
            note="Pull requests, sub-tasks and files from this task appear here after its first reply."
          />
        )}
      </div>
    </div>
  )
}

/** Replaces both the Task summary and the workspace dock beside a Task. */
export function TaskSidebar(props: Props) {
  const [tab, setTab] = useState<Tab>('Task')

  return (
    <Sidebar label="Task sidebar" replaces="Task summary" tabs={TABS} tab={tab} onSelect={setTab}>
      {tab === 'Task' && <TaskTab {...props} onTab={setTab} />}
      {tab === 'Files' && <FilesPane sessionId={props.sessionId} />}
      {tab === 'Computer' && <ComputerPane sessionId={props.sessionId} />}
      {tab === 'Browser' && <BrowserPane />}
      {tab === 'Terminal' && <TerminalPane />}
    </Sidebar>
  )
}
