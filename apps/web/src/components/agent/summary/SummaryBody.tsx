import { ListTodo } from 'lucide-react'
import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { AgentAvatar } from '../AgentAvatar'
import { AgentProviderIcon } from '../panel/icons'
import { threadRuntimeName } from '../panel/threadBadges'
import { useAgentSessions } from '../../sidebar/agentSessions'
import { runtimeTurnActive } from '../../../lib/runtimeExecution'
import { Empty, chip } from '../../secondary-sidebar/rows'
import { usePaneId } from '../../../app/workspace/WorkspacePaneContext'
import { t } from '../../../i18n'
import { useAgentRuntimeStates } from '../../../lib/agentRuntimeStates'
import { workspaceBindingKey } from '../../../lib/projectWorkspace'
import { useChatSummaryDocked } from '../../../lib/chatSummaryPanel'
import { shellsFromRuntimeState } from '../panel/shells'
import { BackgroundTasksSection } from './ChatSummaryBackgroundTasks'
import { ChangesSection } from './ChatSummaryChanges'
import { ChatSummaryGoals } from './ChatSummaryGoals'
import { changesOf, subAgentsOf } from './chatSummaryModel'
import { SubAgentsSection } from './ChatSummarySubAgents'
import { ChatSummaryTaskActions } from './ChatSummaryTaskActions'
import { ProjectWorkspaceSection } from './ProjectWorkspaceSection'
import { summaryTriggerHome } from './chatSummaryTriggerHome'
import { ChatSummaryTriggers } from './ChatSummaryTriggers'
import { SessionInputQueue } from './SessionInputQueue'
import {
  closeOnEscape,
  panelClass,
  slotClass,
  useDismissOutside,
  useSummaryPlacement,
} from './summaryPlacement'
import { useChatSummary } from './useChatSummary'
import type { SessionInputRequest } from './sessionInputRequests'

import type { Props } from './ChatSummaryPanel'
import { GroupHero } from './GroupHero'
import { BotInstructionsSection, Skeleton, OutputsSection } from './SummarySections'

/** What this chat did and what it runs on. A block appears only when it has something. */
export function SummaryBody({
  sessionId,
  sidebarOwner,
  teamId,
  onOpenLink,
  onOpenSession,
  onOpenSideSession,
  onReferenceWorkspaceFile,
  onOpenRequest,
  requests,
  requestsLoaded,
  requestsFailed,
  lead,
  access,
  label,
  groupAgents,
  groupTitle,
  groupRoutineBots,
  onClose: close,
  onDismiss: dismiss,
  closing,
  inline = false,
}: Props & { onClose: () => void; onDismiss: () => void; closing: boolean; inline?: boolean }) {
  const paneId = usePaneId()
  const rootRef = useRef<HTMLElement>(null)
  const frameRef = useRef<HTMLSpanElement>(null)
  const docked = useChatSummaryDocked(paneId)
  const select = (request: SessionInputRequest) => {
    const { id, question, options } = request.inputRequest

    close()
    onOpenRequest(request.sessionId, { toolCallId: id, question, options })
  }
  const { loaded, conversation, threads, outputs } = useChatSummary(sessionId, teamId)
  // The lists that listed these threads published their states to the shared store.
  const runtimeStates = useAgentRuntimeStates()
  const originId = conversation?.projectFork?.sourceSessionId ?? conversation?.parentSessionId
  const origin = useAgentSessions(teamId).data?.find((row) => row.sessionId === originId)
  const subAgents = subAgentsOf(threads, runtimeStates)
  const triggerHome = summaryTriggerHome(sessionId, conversation)
  const changes = changesOf(conversation?.linkedResources ?? [])
  const background = shellsFromRuntimeState(runtimeStates.get(sessionId))
  const { floating, style } = useSummaryPlacement(frameRef, false, docked)

  useDismissOutside(rootRef, dismiss, !inline && floating && !closing)

  const content = (
    <>
      {groupAgents ? (
        <>
          {inline && (
            <GroupHero
              title={groupTitle || conversation?.title || t('Group Chat')}
              agents={groupAgents}
            />
          )}
          {lead}

          <ChatSummaryGoals teamId={teamId} sessionId={sessionId} groupAgents={groupAgents} />
          <ChatSummaryTriggers
            onOpenSession={onOpenSession}
            key={`${teamId}:${sessionId}`}
            teamId={teamId}
            sessionId={sessionId}
            canCreateHeartbeat={Boolean(groupRoutineBots?.length)}
            groupRoutineBots={groupRoutineBots}
          />
        </>
      ) : (
        <>
          {lead}
          {inline && lead && (
            <BotInstructionsSection
              key={sessionId}
              conversation={conversation}
              teamId={teamId}
              inline={inline}
            />
          )}
          {inline && !lead && (
            <header className="relative flex shrink-0 flex-col items-center px-4 pt-5 pb-2 text-center">
              {conversation && (
                <div className="absolute top-0 right-0">
                  <ChatSummaryTaskActions conversation={conversation} teamId={teamId} compact />
                </div>
              )}
              <span className="relative flex size-[72px] items-center justify-center rounded-[22px] bg-[rgba(var(--color-text-base),0.05)]">
                {conversation ? (
                  <AgentProviderIcon provider={conversation.agentRuntime} className="size-9" />
                ) : (
                  <ListTodo className="size-8 text-tertiary" />
                )}
                {conversation && (
                  <span
                    className={`absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full ring-[3px] ring-[rgb(var(--color-surface-sheet))] ${runtimeTurnActive(runtimeStates.get(sessionId)) ? 'bg-success' : 'bg-line-control'}`}
                  />
                )}
              </span>
              <h2 className="mt-3 line-clamp-2 w-full text-[17px] font-semibold text-main">
                {conversation?.title || t('Task')}
              </h2>
              <p className="text-[12px] text-tertiary">
                {[
                  threadRuntimeName(conversation?.agentRuntime, conversation?.runtimeLabel),
                  conversation &&
                    (runtimeTurnActive(runtimeStates.get(sessionId)) ? t('Working') : t('Idle')),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {origin && (
                <button
                  type="button"
                  onClick={() => onOpenSession(origin.sessionId)}
                  className={`${chip} mt-3 max-w-full pl-1`}
                >
                  <AgentAvatar
                    agentId={origin.sessionId}
                    avatar={origin.avatar}
                    avatarBackground={origin.avatarBackground}
                    provider={origin.agentRuntime}
                    size={20}
                    showBadge={false}
                  />
                  <span className="truncate">
                    {conversation?.projectFork ? t('Forked from') : t('From')} {origin.title}
                  </span>
                </button>
              )}
            </header>
          )}
          <SessionInputQueue
            teamId={teamId}
            requests={requests}
            loaded={requestsLoaded}
            failed={requestsFailed}
            onSelect={select}
          />
          {!inline && conversation && (
            <ChatSummaryTaskActions conversation={conversation} teamId={teamId} />
          )}
          {conversation?.isOwner === true &&
            conversation.workspace?.computer &&
            (!conversation.workspace.state || conversation.workspace.state === 'ready') && (
              <ProjectWorkspaceSection
                key={workspaceBindingKey({
                  path: conversation.workspace.path,
                  workspaceId: conversation.workspace.workspaceId,
                  computer: conversation.workspace.computer,
                })}
                teamId={teamId}
                sessionId={sessionId}
                path={conversation.workspace.path}
                projectId={conversation.workspace.projectId}
                workspaceId={conversation.workspace.workspaceId}
                computer={conversation.workspace.computer}
                scratch={Boolean(conversation.workspace.scratchId)}
                onReference={onReferenceWorkspaceFile}
                projectFork={conversation.projectFork}
                parentSessionId={conversation.parentSessionId}
                canFork={!conversation.avatar && conversation.kind !== 'channel'}
                onOpenSession={onOpenSession}
                onOpenSideSession={onOpenSideSession}
                onOpenLink={(url) => onOpenLink(url, false)}
              />
            )}
          {!inline && (
            <BotInstructionsSection
              key={sessionId}
              conversation={conversation}
              teamId={teamId}
              inline={inline}
            />
          )}
          {!inline && access}
          {background.length > 0 && <BackgroundTasksSection shells={background} />}
          <ChatSummaryGoals teamId={teamId} sessionId={sessionId} />
          <ChatSummaryTriggers
            currentChatId={sidebarOwner ?? sessionId}
            onOpenSession={onOpenSession}
            key={`${teamId}:${triggerHome}`}
            teamId={teamId}
            sessionId={triggerHome}
            canCreateHeartbeat={conversation?.kind !== 'channel' && conversation?.isOwner === true}
            isPersonalLocalComputer={Boolean(
              conversation?.runtimeId?.startsWith('local_') &&
              !conversation.runtimeLabel?.toLowerCase().includes('vps') &&
              !conversation.runtimeLabel?.toLowerCase().includes('box'),
            )}
          />
          {inline && access}
          {!loaded && <Skeleton />}
          {/* A Bot's details leave out a Task's pull requests and issues. */}
          {changes.length > 0 && !lead && (
            <ChangesSection sessionId={sessionId} changes={changes} onOpen={onOpenLink} />
          )}
          {subAgents.length > 0 && (
            <SubAgentsSection subAgents={subAgents} onOpen={onOpenSession} />
          )}
          {outputs.length > 0 && (
            <OutputsSection files={outputs} teamId={teamId} sessionId={sessionId} />
          )}
          {/* A Task's first reply fills it; a Bot's card already stands in. */}
          {loaded && !conversation && !lead && (
            <Empty
              icon={<ListTodo />}
              title={t('Nothing here yet')}
              note={t(
                'Pull requests, sub-tasks and files from this task appear here after its first reply.',
              )}
            />
          )}
        </>
      )}
    </>
  )

  if (inline)
    return (
      <div
        className="secondary-summary ssr-stack flex min-h-0 flex-1 flex-col overflow-y-auto pb-6 pt-3"
        onKeyDown={(event) => closeOnEscape(event, frameRef.current, close)}
      >
        {content}
      </div>
    )

  const panel = (
    <aside
      ref={rootRef}
      aria-label={label ?? t('Task summary')}
      inert={closing}
      onKeyDown={(event) => closeOnEscape(event, frameRef.current, close)}
      style={style}
      data-origin="top-right"
      className={panelClass(floating, closing, false)}
    >
      {content}
    </aside>
  )

  return (
    // Beside the transcript the slot's width grows and shrinks so the transcript
    // reflows with the panel. Floating, the panel is a popover under the
    // titlebar toggle, above the header's fade, so it renders at the root.
    <div className={slotClass(floating, closing, false)}>
      <span ref={frameRef} aria-hidden className="pointer-events-none absolute inset-0" />
      {floating ? createPortal(panel, document.body) : panel}
    </div>
  )
}
